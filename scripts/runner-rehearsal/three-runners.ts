import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { Resolver } from 'node:dns/promises';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { request } from 'node:https';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { promisify } from 'node:util';
import { threeRunnerProfile, threeRunnerStatus, type RehearsalRelease, type ThreeRunnerStatus } from '../../integrations/server/rehearsal/profile.ts';

const run = promisify(execFile);
const [file, option] = process.argv.slice(2);
if (!file || option && !['--resume-upgrade', '--revocation-only', '--resume-revocation', '--rollout-only'].includes(option)) {
  throw new Error('Pass the JSON profile for a disposable three-runner environment, optionally followed by --resume-upgrade, --revocation-only, --resume-revocation, or --rollout-only.');
}
const resuming = option === '--resume-upgrade';
const rolloutOnly = option === '--rollout-only';
const resumeRevocation = option === '--resume-revocation';
const revocationOnly = option === '--revocation-only' || resumeRevocation;
const profile = threeRunnerProfile.parse(JSON.parse(await readFile(file, 'utf8')));
assert.equal(new Set(profile.nodes.map(node => node.id)).size, 3, 'Each runner requires a distinct ID.');
assert.notEqual(profile.baseline.releaseId, profile.candidate.releaseId, 'Use different immutable release pins.');
for (const node of profile.nodes) {
  const previous = profile.baseline.native[node.target];
  const next = profile.candidate.native[node.target];
  assert.ok(previous && next && previous !== next, 'Supply different exact baseline and candidate bytes for ' + node.target);
}

const url = new URL(profile.probe.url);
assert.equal(url.protocol, 'https:');
assert.ok(!url.username && !url.password && !url.search && !url.hash, 'Use a credential-free workspace probe address.');
const ca = await readFile(profile.probe.caFile);
const log = join(profile.evidenceDir, 'observations.jsonl');
if (resuming || resumeRevocation) {
  const records = (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  if (resuming) {
    assert.ok(records.some(entry => entry.action === 'upgrade' && entry.evidence.status === profile.probe.expectStatus) &&
      !records.some(entry => entry.action === 'upgrade' && entry.evidence.runners), 'Resume only an interrupted, still-active upgrade.');
  } else {
    assert.ok(records.some(entry => entry.action === 'baseline' && entry.evidence.workspacePin) &&
      !records.some(entry => ['revocation_requested', 'revoke_workload_route'].includes(entry.action)),
      'Resume only a provisioned fixture before revocation.');
  }
} else {
  await mkdir(profile.evidenceDir, { mode: 0o700 });
  await writeFile(log, '', { mode: 0o600, flag: 'wx' });
}

async function driver(command: string) {
  // The driver receives only the local profile path and a fixed scenario action.
  // It resolves host parameters and credentials from isolated operator-controlled configuration.
  const result = await run(profile.driver.executable, [...profile.driver.args, command, file!], {
    timeout: profile.probe.deadlineMs, maxBuffer: 64 * 1024,
  }).catch(() => { throw new Error('Local driver could not complete ' + command + '. Check its diagnostics and ' + log); });
  return threeRunnerStatus.parse(JSON.parse(result.stdout));
}

async function record(action: string, evidence: object) {
  await appendFile(log, JSON.stringify({ action, observedAt: new Date().toISOString(), evidence }) + '\n');
}

const resolver = profile.probe.dnsServer ? new Resolver({ timeout: profile.probe.timeoutMs, tries: 1 }) : undefined;
if (profile.probe.dnsPort) assert.ok(resolver, 'A DNS port requires a rehearsal DNS server.');
if (resolver) resolver.setServers([profile.probe.dnsServer + ':' + (profile.probe.dnsPort ?? 53)]);

async function probe() {
  const addresses = await resolver?.resolve4(url.hostname);
  if (addresses) assert.equal(addresses.length, 1, 'The rehearsal name must resolve to a single fleet address.');
  const options = addresses ? { hostname: addresses[0], servername: url.hostname, headers: { host: url.host } } : {};
  return new Promise<{ status: number; leaf: string; matches: boolean }>((resolve, reject) => {
    const req = request(url, { ...options, ca, timeout: profile.probe.timeoutMs, agent: false }, response => {
      let body = '';
      const peer = (response.socket as import('node:tls').TLSSocket).getPeerCertificate();
      response.setEncoding('utf8');
      response.on('data', chunk => { if (body.length < 8192) body += String(chunk).slice(0, 8192 - body.length); });
      response.once('end', () => resolve({ status: response.statusCode ?? 0,
        leaf: peer.fingerprint256, matches: body.includes(profile.probe.bodyContains) }));
      response.once('error', reject);
    });
    req.once('timeout', () => req.destroy(Object.assign(new Error('HTTPS probe timed out'), { code: 'ETIMEDOUT' })));
    req.once('error', reject);
    req.end();
  });
}

await record('profile', {
  targets: profile.nodes.map(({ id, target }) => ({ id, target })),
  baseline: profile.baseline, candidate: profile.candidate,
  probe: { url: url.href, intervalMs: profile.probe.intervalMs, timeoutMs: profile.probe.timeoutMs,
    maxOutageMs: profile.probe.maxOutageMs, sustainedMs: profile.probe.sustainedMs, deadlineMs: profile.probe.deadlineMs },
  cleanup: profile.cleanup,
});
let successful = false;
let prepared = false;
try {
  let state = await driver(resuming || resumeRevocation ? 'observe' : 'provision');
  prepared = true;
  const workspacePin = state.workspacePin;
  const pins = (value: ThreeRunnerStatus, target: RehearsalRelease) => profile.nodes.every(node =>
    value.runners.some(runner => runner.id === node.id && runner.ready && runner.native === target.native[node.target] &&
      runner.proxy === target.proxy && runner.releaseId === target.releaseId));
  if (!resuming) {
    const deadline = Date.now() + profile.probe.deadlineMs;
    while (!pins(state, profile.baseline) || !state.activeGateway) {
      assert.ok(Date.now() < deadline, 'The baseline did not verify on all three runners.');
      await wait(profile.probe.intervalMs);
      state = await driver('observe');
      assert.equal(state.workspacePin, workspacePin, 'Keep the same persisted baseline workload pin.');
    }
  }
  const first = await probe();
  assert.ok(first.status === profile.probe.expectStatus && first.matches && first.leaf, 'The baseline workspace must serve verified TLS and the known response.');
  await record(resuming ? 'resumed_after_probe_gap' : 'baseline', { ...state, probe: first });
  let action = 'baseline';
  let lastSuccess = Date.now();
  let lastProbePassed = true;
  let failure: unknown;
  let plannedInterruption: Error | undefined;
  let observedOutage = false;
  let revokedRouteVerified = false;
  let measuring = true;
  const traffic = (async () => {
    while (measuring) {
      const phase = action;
      const expected = phase === 'revoke_workload_route' ? 404 : profile.probe.expectStatus;
      let probeError: string | undefined;
      const result = await probe().catch((error: NodeJS.ErrnoException) => {
        probeError = error.code ?? error.name;
        return undefined;
      });
      if (phase !== action) continue;
      const now = Date.now();
      lastProbePassed = result?.status === expected && (expected === 404 || result.matches);
      const awaitingWithdrawal = expected === 404 && !revokedRouteVerified &&
        result?.status === profile.probe.expectStatus && result.matches;
      if (rolloutOnly && !lastProbePassed) {
        plannedInterruption ??= new Error('A planned release change interrupted workspace HTTPS during ' + phase);
        await record(phase, { status: result?.status ?? 0, matched: result?.matches ?? false, ...(probeError ? { error: probeError } : {}) });
        assert.ok(now - lastSuccess <= profile.probe.maxOutageMs, 'The shared endpoint exceeded the configured outage budget.');
        if (measuring) await wait(profile.probe.intervalMs);
        continue;
      }
      if (lastProbePassed || awaitingWithdrawal) {
        assert.equal(result?.leaf, first.leaf, 'The workspace certificate changed during the rehearsal.');
        if (observedOutage) {
          assert.ok(now - lastSuccess <= profile.probe.maxOutageMs, 'The shared endpoint exceeded the configured outage budget.');
        }
        if (expected === 404 && lastProbePassed) revokedRouteVerified = true;
        lastSuccess = now;
        observedOutage = false;
      } else {
        if (expected !== 404) assert.notEqual(result?.status, 404, 'A live workspace route unexpectedly disappeared.');
        if (revokedRouteVerified && result) assert.equal(result.status, 404, 'The revoked route unexpectedly reappeared.');
        observedOutage = true;
        assert.ok(now - lastSuccess <= profile.probe.maxOutageMs, 'The shared endpoint exceeded the configured outage budget.');
      }
      await record(phase, { status: result?.status ?? 0, matched: result?.matches ?? false });
      if (measuring) await wait(profile.probe.intervalMs);
    }
  })().catch(error => { failure = error; });
  function assertTraffic() { if (failure) throw failure; }
  async function step(command: string, predicate: (value: ThreeRunnerStatus) => boolean, alreadyStarted = false) {
    action = command;
    lastProbePassed = false;
    const expires = Date.now() + profile.probe.deadlineMs;
    let value = await driver(alreadyStarted ? 'observe' : command);
    for (;;) {
      assertTraffic();
      assert.equal(value.workspacePin, workspacePin, 'Keep the same persisted workload pin through runner changes.');
      if (lastProbePassed && predicate(value)) {
        await record(command, value);
        return value;
      }
      assert.ok(Date.now() < expires, 'Scenario did not converge: ' + command);
      await wait(profile.probe.intervalMs);
      value = await driver('observe');
    }
  }
  try {
    if (rolloutOnly) {
      await step('upgrade', value => pins(value, profile.candidate));
      const rolledBack = await step('rollback_without_candidate_source', value => pins(value, profile.baseline));
      // Restore the baseline and capture both directions even if the first
      // transition missed a probe. Do not start the repeat cycle after a failure.
      if (plannedInterruption) throw plannedInterruption;
      const repeated = await step('repeat_upgrade', value => pins(value, profile.candidate));
      if (rolledBack.privatePackageReads !== undefined) assert.ok(repeated.privatePackageReads !== undefined &&
        repeated.privatePackageReads - rolledBack.privatePackageReads >= profile.nodes.length,
      'The rolled-back fleet must fetch the signed candidate again without another bootstrap.');
      await step('rollback_without_candidate_source', value => pins(value, profile.baseline));
      assertTraffic();
      if (plannedInterruption) throw plannedInterruption;
      successful = true;
      console.log('Three-runner upgrade, rollback, repeat upgrade and final rollback preserved workspace HTTPS.');
    } else {
      if (!revocationOnly) {
        await step('upgrade', value => pins(value, profile.candidate), resuming);
        let oldGateway = (await driver('observe')).activeGateway;
        const paused = new Set<string>();
        for (const fault of ['pause_active_proxy', 'pause_successor_proxy']) {
          assert.ok(oldGateway, 'The fleet needs a verified gateway before pausing its proxy.');
          paused.add(oldGateway);
          const takeover = await step(fault, value => value.activeGateway !== null && !paused.has(value.activeGateway));
          oldGateway = takeover.activeGateway;
          const until = Date.now() + profile.probe.sustainedMs;
          do {
            assertTraffic();
            assert.equal((await driver('observe')).activeGateway, takeover.activeGateway);
            await wait(profile.probe.intervalMs);
          } while (Date.now() < until);
          await record('sustained_takeover', { gateway: takeover.activeGateway, durationMs: profile.probe.sustainedMs });
        }
        await step('restore_proxies', value => pins(value, profile.candidate));
        await step('rollback_without_candidate_source', value => pins(value, profile.baseline));
        await step('fail_next_assignment', value => value.phase === 'blocked' || value.phase === 'rolled_back');
        await step('recover_baseline', value => pins(value, profile.baseline));
      }
      const survivorsOwnGateway = (value: ThreeRunnerStatus) =>
        value.runners.filter(runner => runner.ready).length === 2 &&
        value.runners.some(runner => runner.ready && runner.id === value.activeGateway);
      await record('revocation_requested', {});
      await step('revoke_workload_route', survivorsOwnGateway);
      const sustainedUntil = Date.now() + profile.probe.sustainedMs;
      do {
        assertTraffic();
        assert.ok(survivorsOwnGateway(await driver('observe')), 'The two remaining runners must retain a verified gateway.');
        await wait(profile.probe.intervalMs);
      } while (Date.now() < sustainedUntil);
      assert.ok(lastProbePassed, 'The shared endpoint must return verified HTTPS 404 after revocation.');
      await record('sustained_revocation', { durationMs: profile.probe.sustainedMs, leaf: first.leaf });
      assertTraffic();
      successful = true;
      console.log(revocationOnly ? 'Three-runner quorum and sustained route revocation verified.' :
        'Three-runner upgrade, two gateway takeovers, rollback and sustained route revocation verified.');
    }
  } finally {
    measuring = false;
    await traffic;
  }
} finally {
  if (prepared && (successful || profile.cleanup === 'always')) await record('cleanup', await driver('cleanup'));
}
