import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { request } from 'node:https';
import { isAbsolute, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { promisify } from 'node:util';
import { z } from 'zod';

const run = promisify(execFile);
const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const pin = z.strictObject({ releaseId: z.string().min(1), proxy: digest, native: z.record(z.string(), digest) });
const profileShape = z.strictObject({
  driver: z.strictObject({ executable: z.string().refine(isAbsolute), args: z.array(z.string()).max(32) }),
  fixture: z.record(z.string(), z.unknown()),
  nodes: z.array(z.strictObject({ id: z.string().min(1), target: z.string().min(1), settings: z.record(z.string(), z.unknown()) })).length(3),
  baseline: pin,
  candidate: pin,
  probe: z.strictObject({ url: z.url(), caFile: z.string().refine(isAbsolute), expectStatus: z.number().int().min(200).max(499),
    bodyContains: z.string().min(1).max(200), intervalMs: z.number().int().min(100), deadlineMs: z.number().int().positive(),
    timeoutMs: z.number().int().positive(), maxOutageMs: z.number().int().min(0), sustainedMs: z.number().int().positive() }),
  cleanup: z.enum(['always', 'after_success']),
  evidenceDir: z.string().refine(isAbsolute),
});
const statusShape = z.strictObject({
  scope: z.literal('disposable'),
  workspacePin: digest,
  operationId: z.string().min(1),
  activeGateway: z.string().min(1),
  phase: z.enum(['ready', 'applying', 'checking', 'blocked', 'rolled_back', 'queued']),
  runners: z.array(z.strictObject({
    id: z.string(), native: digest, proxy: digest, releaseId: z.string(), ready: z.boolean(),
  })).length(3),
});

const [file] = process.argv.slice(2);
if (!file) throw new Error('Pass the JSON profile for a disposable three-runner environment.');
const profile = profileShape.parse(JSON.parse(await readFile(file, 'utf8')));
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
await mkdir(profile.evidenceDir, { mode: 0o700 });
const log = join(profile.evidenceDir, 'observations.jsonl');
await writeFile(log, '', { mode: 0o600, flag: 'wx' });

async function driver(command: string) {
  // The driver receives only the local profile path and a fixed scenario action.
  // It resolves host parameters and credentials from isolated operator-controlled configuration.
  const result = await run(profile.driver.executable, [...profile.driver.args, command, file!], {
    timeout: profile.probe.deadlineMs, maxBuffer: 64 * 1024,
  }).catch(() => { throw new Error('Local driver could not complete ' + command); });
  return statusShape.parse(JSON.parse(result.stdout));
}

async function record(action: string, evidence: object) {
  await appendFile(log, JSON.stringify({ action, observedAt: new Date().toISOString(), evidence }) + '\n');
}

function probe() {
  return new Promise<{ status: number; leaf: string; matches: boolean }>((resolve, reject) => {
    const req = request(url, { ca, timeout: profile.probe.timeoutMs, agent: false }, response => {
      let body = '';
      const peer = (response.socket as import('node:tls').TLSSocket).getPeerCertificate();
      response.setEncoding('utf8');
      response.on('data', chunk => { if (body.length < 8192) body += String(chunk).slice(0, 8192 - body.length); });
      response.once('end', () => resolve({ status: response.statusCode ?? 0,
        leaf: peer.fingerprint256, matches: body.includes(profile.probe.bodyContains) }));
      response.once('error', reject);
    });
    req.once('timeout', () => req.destroy(new Error('Probe timed out')));
    req.once('error', reject);
    req.end();
  });
}

let successful = false;
let prepared = false;
try {
  const state = await driver('provision');
  prepared = true;
  const workspacePin = state.workspacePin;
  const first = await probe();
  assert.ok(first.status === profile.probe.expectStatus && first.matches && first.leaf, 'The baseline workspace must serve verified TLS and the known response.');
  let action = 'baseline';
  let lastSuccess = Date.now();
  let lastProbePassed = true;
  let failure: unknown;
  let observedOutage = false;
  let measuring = true;
  const traffic = (async () => {
    while (measuring) {
      const phase = action;
      const expected = phase === 'revoke_workload_route' ? 404 : profile.probe.expectStatus;
      const result = await probe().catch(() => undefined);
      if (phase !== action) continue;
      const now = Date.now();
      lastProbePassed = result?.status === expected && (expected === 404 || result.matches);
      if (lastProbePassed) {
        assert.equal(result?.leaf, first.leaf, 'The workspace certificate changed during the rehearsal.');
        if (observedOutage) {
          assert.ok(now - lastSuccess <= profile.probe.maxOutageMs, 'The shared endpoint exceeded the configured outage budget.');
        }
        lastSuccess = now;
        observedOutage = false;
      } else if (expected !== 404) {
        assert.notEqual(result?.status, 404, 'A live workspace route unexpectedly disappeared.');
        observedOutage = true;
        assert.ok(now - lastSuccess <= profile.probe.maxOutageMs, 'The shared endpoint exceeded the configured outage budget.');
      }
      await record(phase, { status: result?.status ?? 0, matched: result?.matches ?? false });
      if (measuring) await wait(profile.probe.intervalMs);
    }
  })().catch(error => { failure = error; });
  function assertTraffic() { if (failure) throw failure; }
  const pins = (value: z.infer<typeof statusShape>, target: z.infer<typeof pin>) => profile.nodes.every(node =>
    value.runners.some(runner => runner.id === node.id && runner.ready && runner.native === target.native[node.target] &&
      runner.proxy === target.proxy && runner.releaseId === target.releaseId));
  async function step(command: string, predicate: (value: z.infer<typeof statusShape>) => boolean) {
    action = command;
    lastProbePassed = false;
    const expires = Date.now() + profile.probe.deadlineMs;
    let value = await driver(command);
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
    assert.ok(pins(state, profile.baseline), 'The baseline did not verify on all three runners.');
    await step('upgrade', value => pins(value, profile.candidate));
    let oldGateway = (await driver('observe')).activeGateway;
    const paused = new Set<string>();
    for (const fault of ['pause_active_proxy', 'pause_successor_proxy']) {
      paused.add(oldGateway);
      const takeover = await step(fault, value => !paused.has(value.activeGateway));
      oldGateway = takeover.activeGateway;
      const until = Date.now() + profile.probe.sustainedMs;
      do {
        assertTraffic();
        assert.equal((await driver('observe')).activeGateway, takeover.activeGateway);
        await wait(profile.probe.intervalMs);
      } while (Date.now() < until);
    }
    await step('restore_proxies', value => pins(value, profile.candidate));
    await step('rollback_without_candidate_source', value => pins(value, profile.baseline));
    await step('fail_next_assignment', value => value.phase === 'blocked' || value.phase === 'rolled_back');
    await step('recover_baseline', value => pins(value, profile.baseline));
    await step('revoke_workload_route', () => true);
    assertTraffic();
    successful = true;
    console.log('Three-runner upgrade, two gateway takeovers, rollback and route revocation verified.');
  } finally {
    measuring = false;
    await traffic;
  }
} finally {
  if (prepared && (successful || profile.cleanup === 'always')) await record('cleanup', await driver('cleanup'));
}
