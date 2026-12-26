import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID, X509Certificate } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { loadSpec } from '../../packages/api-contract/src/index.ts';
import { fleetPeerName, fleetPeerPort } from '../../integrations/server/src/fleet/fleet-peer-trust.ts';
import { renderProxyConfiguration, serverProxyImage } from '../../integrations/server/src/runner/compose-proxy.ts';
import { fleetDomain, origins, rehearsalFleet, runnerDomain } from './fleet.ts';

const proxyPort = 8443;
const workspaceCertificate = 'a'.repeat(64);
const peerCertificate = 'b'.repeat(64);
const proxyDirectory = '/source';
const appPort = 8080;
const registryHost = new URL(origins.registry).hostname;

function docker(...args: string[]) {
  return execFileSync('docker', ['--host', 'unix:///var/run/docker.sock', ...args], { encoding: 'utf8', timeout: 60_000 }).trim();
}

async function certificate(directory: string, filename: string, hostname: string, address?: string) {
  const name = join(directory, filename);
  execFileSync('openssl', ['req', '-new', '-newkey', 'ed25519', '-nodes', '-x509', '-days', '1',
    '-subj', '/CN=' + hostname, '-addext', 'subjectAltName=DNS:' + hostname + (address ? ',IP:' + address : ''),
    '-addext', 'basicConstraints=critical,CA:FALSE', '-addext', 'extendedKeyUsage=serverAuth,clientAuth',
    '-keyout', name + '.key', '-out', name + '.pem'], { stdio: 'ignore', timeout: 10_000 });
  return new X509Certificate(await readFile(name + '.pem'));
}

function probe(host: string, port: number, ca: string): Promise<number> {
  return new Promise((resolve, reject) => {
    // Each probe verifies the listener after reload with a fresh TLS handshake.
    const connection = request({ host: '127.0.0.1', port, servername: host, ca, headers: { host },
      agent: false, timeout: 2500, path: '/status' }, response => {
      response.resume();
      resolve(response.statusCode ?? 0);
    });
    connection.once('timeout', () => connection.destroy(new Error('HTTPS probe timed out')));
    connection.once('error', reject);
    connection.end();
  });
}

function networkAddress(subnet: string, offset: number) {
  const [address, length] = subnet.split('/');
  const octets = address?.split('.').map(Number) ?? [];
  const prefix = Number(length);
  assert.ok(octets.length === 4 && Number.isInteger(prefix) && prefix <= 26, 'The fixture needs an IPv4 Docker subnet with at least 64 addresses');
  const numeric = octets.reduce((value, octet) => value * 256 + octet, 0) + offset;
  return [24, 16, 8, 0].map(shift => (numeric >>> shift) & 255).join('.');
}

const scratch = await mkdtemp(join(tmpdir(), 'platfolio-runner-routing-'));
const network = 'platfolio-runner-test-' + randomUUID();
const created: string[] = [];
let networkCreated = false;
const checks: { phase: string; gateways: number[][]; backend: number[] }[] = [];
let currentPhase = 'establish initial TLS';
try {
  docker('network', 'create', network);
  networkCreated = true;
  const subnet = docker('network', 'inspect', '--format', '{{(index .IPAM.Config 0).Subnet}}', network);
  const [cp1, cp2, cp3] = await Promise.all([
    prepareRunner('gateway', networkAddress(subnet, 20), join(scratch, 'gateway')),
    prepareRunner('standby', networkAddress(subnet, 21), join(scratch, 'standby')),
    prepareRunner('backend', networkAddress(subnet, 22), join(scratch, 'backend')),
  ]);
  const runners = [cp1, cp2, cp3] as const;
  const [gateway, standby, backend] = runners;
  const gateways = [gateway, standby];
  const publicCertificate = await certificate(gateway.directory, workspaceCertificate, '*.' + fleetDomain);
  for (const recipient of [standby, backend]) {
    for (const ext of ['pem', 'key']) {
      const filename = workspaceCertificate + '.' + ext;
      await copyFile(join(gateway.directory, filename), join(recipient.directory, filename));
    }
  }
  const ca = publicCertificate.toString();
  const spec = loadSpec(await readFile(new URL('../../design/openapi.yaml', import.meta.url), 'utf8'));
  const project = rehearsalFleet(spec, runners, networkAddress(subnet, 40), Number(subnet.split('/')[1]), serverProxyImage.split('@')[1]!);
  const clients = runners.map(runner => runner.certificate.raw.toString('base64'));
  const hosts = Object.values(origins).map(origin => new URL(origin).hostname);
  const expected = hosts.map(host => host === registryHost ? 401 : 200);
  const target = { domain: fleetDomain, role: 'gateway', certificateId: workspaceCertificate } as const;
  const peer = (address: string, remote: ReturnType<typeof project>[number]) =>
    ({ address, port: fleetPeerPort, certificateId: peerCertificate, clients, remote });
  const uid = process.getuid!();
  const gid = process.getgid!();
  const mounts = ['/run/caddy', '/data', '/config'].flatMap(path => ['--tmpfs', path + ':mode=0700,uid=' + uid + ',gid=' + gid]);
  const proxy = (name: string, address: string, directory: string) => {
    const container = network + '-' + name;
    docker('run', '-d', '--name', container, '--network', network, '--ip', address, '--read-only',
      '--user', uid + ':' + gid, '--cap-drop=ALL', '--security-opt=no-new-privileges',
      ...mounts,
      '--publish', '127.0.0.1::' + proxyPort, '--volume', directory + ':' + proxyDirectory + ':ro',
      '--entrypoint', '/usr/bin/caddy', serverProxyImage, 'run', '--config', proxyDirectory + '/active.json');
    created.push(container);
    const port = docker('port', container, proxyPort + '/tcp').split(':').at(-1);
    assert.ok(port && /^[0-9]+$/.test(port), 'Docker must bind a local HTTPS port');
    return { container, port: Number(port) };
  };

  const local = renderProxyConfiguration(backend.address, proxyPort, runnerDomain(backend.name),
    hosts.map(host => ({ host, port: appPort })), workspaceCertificate, peer(backend.address, []), target);
  // The HTTP workload is a local fixture. Both gateway hops and all TLS checks use real Caddy listeners.
  const backendConfig = { ...local, apps: { ...local.apps, http: { servers: { ...local.apps.http.servers,
    workload: { listen: ['127.0.0.1:' + appPort], automatic_https: { disable: true }, routes: [
      { match: [{ host: [registryHost] }], handle: [{ handler: 'static_response', status_code: 401 }], terminal: true },
      { handle: [{ handler: 'static_response', status_code: 200, body: 'workspace ready' }] },
    ] },
  } } } };
  await writeFile(join(backend.directory, 'active.json'), JSON.stringify(backendConfig));
  const direct = proxy('backend', backend.address, backend.directory);
  function gatewayConfig(recipient: typeof gateway, routes: ReturnType<typeof project>[number]) {
    return renderProxyConfiguration(recipient.address, proxyPort, runnerDomain(recipient.name), [],
      workspaceCertificate, peer(recipient.address, routes), target);
  }
  const initial = project('ready');
  const listeners = await Promise.all(gateways.map(async (recipient, index) => {
    await writeFile(join(recipient.directory, 'active.json'), JSON.stringify(gatewayConfig(recipient, initial[index]!)));
    return proxy(recipient.name, recipient.address, recipient.directory);
  }));
  const responses = (port: number) => Promise.all(hosts.map(host => probe(host, port, ca)));
  for (let attempt = 0; ; attempt++) {
    try {
      for (const { port } of listeners) assert.deepEqual(await responses(port), expected);
      break;
    } catch (error) {
      if (attempt === 25) throw error;
      await delay(200);
    }
  }
  async function check(phase: string, state: Parameters<typeof project>[0], reload = true) {
    currentPhase = phase;
    if (reload) {
      const routes = project(state);
      for (const [index, { container }] of listeners.entries()) {
        const recipient = gateways[index]!;
        await writeFile(join(recipient.directory, 'candidate.json'), JSON.stringify(gatewayConfig(recipient, routes[index]!)));
        docker('exec', container, 'caddy', 'reload', '--address', 'unix//run/caddy/admin.sock', '--config', '/source/candidate.json');
      }
    }
    const result = { phase, gateways: await Promise.all(listeners.map(({ port }) => responses(port))), backend: await responses(direct.port) };
    checks.push(result);
    console.log(JSON.stringify(result));
  }

  console.log('HTTPS status order: site, API, identity, registry');
  await check('before upgrade', 'ready', false);
  await check('native update applying', 'applying');
  await check('backend checking after restart', 'checking');
  await check('three signed candidate assignments verified', 'updated');
  docker('pause', listeners[0]!.container);
  try {
    assert.deepEqual(await responses(listeners[1]!.port), expected, 'The standby must keep verified TLS while the active proxy is unavailable');
  } finally {
    docker('unpause', listeners[0]!.container);
  }
  await check('three signed rollback assignments verified', 'rolled_back');
  await check('backend access revoked', 'revoked');
  const revocation = checks.at(-1)!;
  for (const phase of checks) {
    assert.deepEqual(phase.backend, expected, 'Backend HTTPS must remain healthy during ' + phase.phase);
  }
  for (const results of revocation.gateways) assert.deepEqual(results, hosts.map(() => 404), 'Revoking the binding must remove its routes');
  for (const phase of checks.slice(0, -1)) {
    for (const results of phase.gateways) assert.deepEqual(results, expected, 'The workspace must stay reachable during ' + phase.phase);
  }
  console.log('PASS: Workspace HTTPS stayed reachable throughout the rollout. Revoked routes disappeared.');
} catch (error) {
  if (process.env.GITHUB_ACTIONS === 'true' && error instanceof Error) {
    // This fixture uses generated keys and local containers. Keep a bounded,
    // structured failure visible without retrieving Actions job logs.
    const message = (currentPhase + ': ' + error.message).slice(0, 1500).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
    console.error('::error title=Server gateway rehearsal::' + message);
  }
  if (checks.length < 5) {
    for (const container of created) dockerDiagnostic('logs', '--tail', '16', container);
  }
  throw error;
} finally {
  for (const container of created) dockerDiagnostic('container', 'rm', '--force', container);
  if (networkCreated) dockerDiagnostic('network', 'rm', network);
  await rm(scratch, { recursive: true, force: true });
}

function dockerDiagnostic(...args: string[]) {
  try {
    const result = docker(...args);
    if (args[0] === 'logs') console.error(result);
  } catch {
    console.error('Docker could not complete ' + args.join(' '));
    process.exitCode = 1;
  }
}

async function prepareRunner(name: string, address: string, directory: string) {
  const id = randomUUID();
  await mkdir(directory);
  return { name, id, address, directory, certificate: await certificate(directory, peerCertificate, fleetPeerName(id), address) };
}
