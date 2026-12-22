import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer, createConnection } from 'node:net';
import { open, readFile, realpath, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { libvirtFixture, libvirtNode, localGuests } from './libvirt.ts';
import { localHub, type Inventory } from './local-hub.ts';
import { threeRunnerProfile, type ThreeRunnerStatus } from './profile.ts';

const [action, input] = process.argv.slice(2);
assert.ok(action && input, 'Pass a driver action and disposable profile.');
const file = input;
const profile = threeRunnerProfile.parse(JSON.parse(await readFile(file, 'utf8')));
const fixture = libvirtFixture.parse(profile.fixture);
const nodes = profile.nodes.map(node => libvirtNode.parse(node.settings));
const directory = await realpath(fixture.directory);
assert.equal(directory, fixture.directory);
assert.equal(basename(directory), fixture.network);
assert.equal(fixture.inventory, join(directory, 'inventory.json'));
assert.equal(new Set(nodes.map(node => node.domain)).size, 3);
assert.ok(nodes.some(node => node.hostname === fixture.workspaceRunner), 'The reviewed workload host must be in the disposable fleet.');
const guests = localGuests(fixture, nodes);
const socketPath = join(directory, 'data', 'driver.sock');

async function invoke(action: string): Promise<string> {
  const connection = createConnection(socketPath);
  return new Promise((resolve, reject) => {
    let value = '';
    connection.setEncoding('utf8');
    connection.once('connect', () => connection.write(action + '\n'));
    connection.on('data', chunk => { value += chunk; });
    connection.once('error', reject);
    connection.once('end', () => {
      const result = JSON.parse(value);
      if (result.error) reject(new Error(result.error));
      else resolve(JSON.stringify(result));
    });
  });
}

if (action === 'provision') {
  const log = await open(join(directory, 'driver.log'), 'a', 0o600);
  const child = spawn(process.execPath, ['--import', 'tsx', process.argv[1]!, 'serve', file], {
    detached: true, stdio: ['ignore', log.fd, log.fd],
    env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_EXTRA_CA_CERTS: profile.probe.caFile },
  });
  child.unref();
  await log.close();
  for (let index = 0; ; index++) {
    try { console.log(await invoke(action)); break; }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (index >= 30 || (code !== 'ENOENT' && code !== 'ECONNREFUSED')) throw error;
      await wait(1000);
    }
  }
} else if (action !== 'serve') {
  console.log(await invoke(action));
} else {
  await Promise.all(nodes.map(guests.check));
  const inventory = JSON.parse(await readFile(fixture.inventory, 'utf8')) as Inventory;
  const hub = await localHub(fixture, inventory);
  const data = join(directory, 'data');
  const baseline = profile.baseline;
  const candidate = profile.candidate;
  const paused = new Map<typeof nodes[number], string>();
  const artifactProxyUnit = 'platfolio-server-rehearsal-proxy';
  let operationId = '';
  let gateway: string | null = null;
  let phase: ThreeRunnerStatus['phase'] = 'checking';
  let desired = baseline.releaseId;

  async function until<T>(read: () => Promise<T>, condition: (result: T) => unknown, label: string) {
    const deadline = Date.now() + profile.probe.deadlineMs;
    let reportAt = 0;
    for (;;) {
      const result = await read();
      if (condition(result)) return result;
      if (Date.now() >= reportAt) {
        console.log('Waiting for ' + label);
        reportAt = Date.now() + 30_000;
      }
      assert.ok(Date.now() < deadline, 'Timed out waiting for ' + label);
      await wait(3000);
    }
  }

  async function install(node: typeof nodes[number], installer: string) {
    const certDir = '/etc/platfolio-server-runner/tls/';
    await guests.requireCommand(node, '/usr/bin/hostnamectl', ['set-hostname', node.hostname]);
    await guests.requireCommand(node, '/usr/bin/install', ['-d', '-m', '0755', '/etc/platfolio-server-runner']);
    await guests.copy(node, join(data, 'fleet.crt'), certDir + 'server-cert', '0600');
    await guests.copy(node, join(data, 'fleet.key'), certDir + 'server-key', '0600');
    const ca = '/usr/local/share/ca-certificates/platfolio-rehearsal.crt';
    await guests.copy(node, join(data, 'ca.crt'), ca, '0644');
    await guests.requireCommand(node, '/usr/sbin/update-ca-certificates', []);
    const host = new URL(inventory.api).hostname;
    const folder = '/etc/systemd/system/';
    await guests.requireCommand(node, '/bin/sh', ['-eu', '-c',
      'grep -Fqx "127.0.0.2 $1" /etc/hosts || printf "127.0.0.2 %s\\n" "$1" >> /etc/hosts', 'fixture-api', host]);
    if (fixture.privateCandidateBase) {
      const storageHost = new URL(fixture.privateCandidateBase).hostname;
      await guests.requireCommand(node, '/bin/sh', ['-eu', '-c',
        'grep -Fqx "127.0.0.2 $1" /etc/hosts || printf "127.0.0.2 %s\\n" "$1" >> /etc/hosts', 'fixture-artifacts', storageHost]);
    }
    for (const extension of ['socket', 'service']) {
      const name = artifactProxyUnit + '.' + extension;
      await guests.copy(node, join(data, name), folder + name, '0644');
    }
    await guests.requireCommand(node, '/usr/bin/systemctl', ['daemon-reload']);
    await guests.requireCommand(node, '/usr/bin/systemctl', ['start', artifactProxyUnit + '.socket']);
    await guests.copy(node, installer, '/run/platfolio-rehearsal/installer.sh', '0600');
    const install = await guests.command(node, '/bin/sh', ['/run/platfolio-rehearsal/installer.sh'], 300_000);
    // The installer's diagnostics may contain registration material. Record only the exit status.
    assert.equal(install.code, 0, 'Reusable installer failed on ' + node.hostname);
    if (!fixture.privateCandidateBase) {
      await guests.copy(node, join(data, 'native/candidate/server-native-publisher.txt'), '/etc/platfolio-server-runner/native-publisher.pub', '0600');
    }
    await guests.requireCommand(node, '/usr/bin/systemctl', ['start', '--no-block', 'platfolio-server-runner-discovery.service']);
  }

  async function observe(): Promise<ThreeRunnerStatus> {
    const fleet = await hub.fleet();
    const activeId = fleet.workspaceIngress?.failover?.activeRunnerId;
    const active = fleet.servers.find(server => server.id === activeId);
    gateway = active?.hostname ?? null;
    const servers = fleet.servers;
    if (servers.some(server => server.state === 'blocked')) phase = 'blocked';
    else if (servers.some(server => server.state === 'rolled_back')) phase = 'rolled_back';
    else if (servers.every(server => server.state === 'ready' && server.observedRelease?.integrationReleaseId === desired)) phase = 'ready';
    else phase = 'checking';
    return { scope: 'disposable', activeGateway: gateway, phase, operationId,
      workspacePin: inventory.workspace.pin.digest, runners: servers.map(server => {
        const id = server.hostname;
        const native = server.observedArtifactDigest;
        const proxy = server.proxy?.imageDigest;
        const releaseId = server.observedRelease?.integrationReleaseId;
        if (server.state === 'ready' && native && proxy && releaseId) return { id, ready: true, native, proxy, releaseId };
        return { id, ready: false, ...(native ? { native } : {}), ...(proxy ? { proxy } : {}), ...(releaseId ? { releaseId } : {}) };
      }), ...(fixture.privateCandidateBase ? { privatePackageReads: hub.candidateReads() } : {}) };
  }

  async function moveCachedCandidate() {
    for (const node of nodes) {
      const platform = profile.nodes.find(entry => entry.id === node.hostname)!.target;
      const digest = candidate.native[platform]!.slice('sha256:'.length);
      assert.match(digest, /^[0-9a-f]{64}$/);
      await guests.requireCommand(node, '/bin/sh', ['-eu', '-c',
        'for ext in deb rpm; do file="/var/lib/platfolio-server-updater/$1.$ext"; if [ -f "$file" ]; then mv -- "$file" "$(mktemp /run/platfolio-rehearsal/candidate.XXXXXX)"; fi; done',
        'fixture-candidate-cache', digest]);
    }
  }

  async function operate(action: string) {
    switch (action) {
      case 'provision': {
        await hub.activate(baseline.releaseId, 'enable');
        await hub.tlsPolicy();
        await hub.admit();
        const installer = join(data, 'installer.sh');
        const fleet = await hub.fleet();
        await writeFile(installer, await hub.installer(fleet.revision), { mode: 0o600 });
        await Promise.all([
          writeFile(join(data, artifactProxyUnit + '.socket'), '[Socket]\nListenStream=127.0.0.2:443\n', { mode: 0o600 }),
          writeFile(join(data, artifactProxyUnit + '.service'), '[Service]\nExecStart=/usr/lib/systemd/systemd-socket-proxyd ' +
            fixture.address + ':' + fixture.apiPort + '\n', { mode: 0o600 }),
        ]);
        await Promise.all(nodes.map(node => install(node, installer)));
        console.log('All native installers completed. Waiting for approved baseline observations.');
        let fingerprint = '';
        const retriedReadiness = new Set<string>();
        const ready = await until(async () => {
          for (const node of nodes) {
            if (await hub.approve(node.hostname)) await guests.requireCommand(node, '/usr/bin/systemctl',
              ['start', '--no-block', 'platfolio-server-runner-discovery.service']);
          }
          const state = await hub.fleet();
          await Promise.all(nodes.map(async node => {
            const runner = state.servers.find(server => server.hostname === node.hostname);
            if (runner?.state !== 'checking' || runner.proxy?.state !== 'verified' || retriedReadiness.has(node.hostname)) return;
            // The first readiness report can precede the proxy's cold start.
            // Prompt one fresh sample before measurement instead of waiting on the timer.
            retriedReadiness.add(node.hostname);
            await guests.requireCommand(node, '/usr/bin/systemctl', ['restart', 'platfolio-server-runner-enrollment.service']);
          }));
          const next = JSON.stringify(state.servers.map(runner => [runner.hostname, runner.state, runner.firstBlocker?.code]));
          if (next !== fingerprint) { console.log('Baseline runner states', next); fingerprint = next; }
          return state;
        }, state => state.servers.length === nodes.length && state.servers.every(runner => runner.state === 'ready'), 'three verified native runners');
        if (fixture.privateCandidateBase) {
          const artifactBase = fixture.privateCandidateBase;
          await Promise.all(nodes.map(async node => {
            await guests.copy(node, join(data, 'artifact-grant.json'), '/etc/platfolio-server-runner/staging-artifact-reader.json', '0600');
            await guests.requireCommand(node, '/usr/bin/platfolio-server-runner',
              ['prepare-staging-candidate-reader', inventory.api, artifactBase, inventory.candidate.publisher]);
          }));
        }
        console.log('All baseline runner observations verified. Applying shared ingress.');
        await hub.configureIngress(ready.revision);
        const receiving = await until(hub.fleet, state => state.servers.some(runner =>
          runner.id === state.workspaceIngress?.failover?.members[0]?.runnerId &&
          runner.proxy?.workspaceIngress?.revision === state.workspaceIngress?.revision), 'signed ingress policy');
        const issuer = receiving.servers.find(runner => runner.id === receiving.workspaceIngress!.failover!.members[0]!.runnerId);
        const gatewayNode = nodes.find(node => node.hostname === issuer?.hostname);
        assert.ok(gatewayNode);
        // Restarting discovery's worker before the measured scenario skips a prior certificate polling delay.
        await guests.requireCommand(gatewayNode, '/usr/bin/systemctl', ['restart', 'platfolio-server-runner-enrollment.service']);
        await until(hub.fleet, state => state.workspaceIngress?.failover?.state === 'protected', 'VRRP, wildcard DNS and TLS');
        console.log('Shared ingress verified. Deploying the attested spoke.');
        operationId = await hub.launch();
        await until(() => hub.placement(operationId), placement => placement?.verified, 'pinned spoke on the reviewed private fleet');
        break;
      }
      case 'upgrade':
        desired = candidate.releaseId;
        await hub.activate(desired, 'update');
        break;
      case 'pause_active_proxy':
      case 'pause_successor_proxy': {
        const node = nodes.find(node => node.hostname === gateway);
        assert.ok(node && !paused.has(node), 'There is no unpaused gateway owner to exercise.');
        paused.set(node, await guests.pauseProxy(node));
        break;
      }
      case 'restore_proxies':
        await restore();
        break;
      case 'rollback_without_candidate_source':
        hub.blockCandidate(true);
        desired = baseline.releaseId;
        await hub.activate(desired, 'rollback');
        break;
      case 'repeat_upgrade':
        await moveCachedCandidate();
        hub.blockCandidate(false);
        desired = candidate.releaseId;
        await hub.activate(desired, 'update');
        break;
      case 'fail_next_assignment':
        await moveCachedCandidate();
        desired = candidate.releaseId;
        await hub.activate(desired, 'update');
        break;
      case 'recover_baseline':
        desired = baseline.releaseId;
        await hub.activate(desired, 'rollback');
        break;
      case 'revoke_workload_route': {
        const assignment = (await hub.placement(operationId))?.attempt?.assignment;
        assert.ok(assignment);
        await hub.revoke(assignment.runnerId);
        break;
      }
      case 'observe':
        break;
      case 'cleanup':
        await restore();
        break;
      default:
        throw new Error('Unknown disposable action.');
    }
    return observe();
  }

  async function restore() {
    for (const [node, id] of paused) {
      await guests.requireCommand(node, '/usr/bin/docker', ['unpause', id]);
      paused.delete(node);
    }
  }

  let busy = false;
  const listener = createServer(connection => {
    connection.setEncoding('utf8');
    connection.once('data', value => {
      const action = String(value).trim();
      if (busy) { connection.end(JSON.stringify({ error: 'A fixture action is already in progress.' })); return; }
      busy = true;
      console.log(new Date().toISOString(), action);
      void operate(action).then(result => {
        connection.end(JSON.stringify(result));
        if (action === 'cleanup') {
          listener.close();
          void hub.close();
        }
      }).catch(error => {
        console.error(error);
        connection.end(JSON.stringify({ error: 'Check the disposable driver log for ' + action + '.' }));
      }).finally(() => { busy = false; });
    });
  });
  listener.listen(socketPath);
}
