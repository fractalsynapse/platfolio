import { X509Certificate } from 'node:crypto';
import { request } from 'node:https';
import { join } from 'node:path';
import { docker, execute } from './preflight.ts';
import { atomicFile, secureDirectory } from './config.ts';
import { runnerDocumentDigest, type RunnerSchemas as Model } from '../fleet/server-runner-wire.ts';
import { readFleetPeer } from '../fleet/fleet-peer-trust.ts';

const image = 'quay.io/coreos/etcd@sha256:6ae247c7666ceec554c51ba1f9bc8dd2212f975370dbd65710c9ca0e36ae1fff';
const name = 'platfolio-server-ingress-quorum';
const clientPort = 42379, peerPort = 42380;
const socket = (ip: string, port: number) => (ip.includes(':') ? '[' + ip + ']' : ip) + ':' + port;
const origin = (ip: string, port: number) => 'https://' + socket(ip, port);
const inspected = '{{index .Config.Labels "dev.platfolio.vip"}} {{.State.Running}}';
type Routes = Model['SharedServerFleetRouteConfiguration'];
type Floating = NonNullable<NonNullable<Routes['workspaceIngress']>['floating']>;
export type GatewayIdentity = { certificate: Buffer; key: Buffer; address: string };

async function runningQuorum() {
  const current = await execute(docker, ['inspect', '--format', inspected, name],
    { timeout: 4000 }).then(result => result.stdout.trim(), () => '');
  if (current && !/^[0-9a-f]{64} (true|false)$/.test(current)) throw new Error('A different gateway quorum container already exists.');
  return current;
}

/** Withdraw this host's quorum vote before leaving a reviewed gateway group. */
export async function stopGatewayQuorum() {
  if ((await runningQuorum()).endsWith(' true')) await execute(docker, ['stop', '--time', '2', name], { timeout: 8000 });
}

export function gatewayQuorumRequest(identity: GatewayIdentity, path: string, body: object) {
  return new Promise<unknown>((resolve, reject) => {
    const input = JSON.stringify(body);
    const operation = request({ host: identity.address, port: clientPort, path, method: 'POST',
      ca: identity.certificate, cert: identity.certificate, key: identity.key, agent: false,
      signal: AbortSignal.timeout(1250), headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(input) } }, response => {
      let buffer = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => {
        buffer += chunk;
        if (buffer.length > 16_384) response.destroy(new Error('Gateway quorum response exceeds its limit.'));
      });
      response.on('error', reject);
      response.on('end', () => {
        try {
          if (response.statusCode !== 200) throw new Error('Gateway quorum request failed.');
          resolve(JSON.parse(buffer));
        } catch (error) { reject(error); }
      });
    });
    operation.on('error', reject);
    operation.end(input);
  });
}

export function gatewayQuorumPeers(routes: Routes, floating: Floating) {
  const members = floating.members.flatMap(binding => {
    const peer = routes.approvedPeers?.find(item => item.runnerId === binding.runnerId && item.bindingRevision === binding.bindingRevision);
    const endpoint = peer && readFleetPeer(peer, Date.now());
    return endpoint && endpoint.certificate.checkIP(endpoint.address) ?
      [{ ...binding, address: endpoint.address, pem: endpoint.certificate.toString() }] : [];
  });
  if (members.length !== 3 || new Set(members.map(member => member.runnerId)).size !== 3 ||
      new Set(members.map(member => member.address)).size !== 3) return;
  return members;
}

export async function convergeGatewayQuorum(directory: string, routes: Routes, floating: Floating, identity: GatewayIdentity) {
  const members = gatewayQuorumPeers(routes, floating);
  if (!members || !members.some(member => member.runnerId === routes.runnerId && member.address === identity.address &&
      new X509Certificate(member.pem).raw.equals(new X509Certificate(identity.certificate).raw))) {
    throw new Error('Waiting for all three approved gateway peer identities.');
  }
  const bindings = [...floating.members].sort((left, right) => left.runnerId.localeCompare(right.runnerId));
  const token = runnerDocumentDigest([routes.fleetId, floating.address, bindings]).slice(7);
  const generation = join(directory, 'quorum-' + token);
  const data = join(generation, 'data'), tls = join(generation, 'tls');
  await secureDirectory(data);
  await secureDirectory(tls);
  const fingerprint = runnerDocumentDigest([image, token, members]).slice(7);
  const current = await runningQuorum();
  if (current === fingerprint + ' true') return;
  // Keep membership and the data directory stable when rotating a member's TLS certificate.
  // Reconfiguration after revocation needs a previously fenced membership.
  await Promise.all([
    atomicFile(join(tls, 'member.crt'), identity.certificate),
    atomicFile(join(tls, 'member.key'), identity.key),
    atomicFile(join(tls, 'client-ca.pem'), identity.certificate),
    atomicFile(join(tls, 'peer-ca.pem'), members.map(member => member.pem).join('\n')),
  ]);
  if (current) await execute(docker, ['rm', '--force', name], { timeout: 15_000 });
  await execute(docker, ['run', '--detach', '--name', name, '--restart', 'unless-stopped', '--network', 'host',
    '--label', 'dev.platfolio.vip=' + fingerprint, '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true',
    '--read-only', '--mount', 'type=bind,source=' + data + ',target=/data',
    '--mount', 'type=bind,source=' + tls + ',target=/tls,readonly', '--entrypoint', '/usr/local/bin/etcd', image,
    '--name', routes.runnerId, '--data-dir', '/data', '--initial-cluster-token', token,
    '--initial-cluster', members.map(member => member.runnerId + '=' + origin(member.address, peerPort)).join(','),
    '--initial-advertise-peer-urls', origin(identity.address, peerPort), '--listen-peer-urls', origin(identity.address, peerPort),
    '--advertise-client-urls', origin(identity.address, clientPort), '--listen-client-urls', origin(identity.address, clientPort),
    '--peer-trusted-ca-file', '/tls/peer-ca.pem', '--peer-cert-file', '/tls/member.crt', '--peer-key-file', '/tls/member.key',
    '--peer-client-cert-auth=true', '--trusted-ca-file', '/tls/client-ca.pem', '--cert-file', '/tls/member.crt',
    '--key-file', '/tls/member.key', '--client-cert-auth=true', '--auto-compaction-mode=revision', '--auto-compaction-retention=1000',
    '--snapshot-count=10000'], { timeout: 90_000 });
}
