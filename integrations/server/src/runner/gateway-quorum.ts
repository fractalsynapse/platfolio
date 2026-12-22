import { X509Certificate } from 'node:crypto';
import { access, readFile } from 'node:fs/promises';
import { request } from 'node:https';
import { join } from 'node:path';
import { docker, execute } from './preflight.ts';
import { atomicFile, secureDirectory } from './config.ts';
import { runnerDocumentDigest, type RunnerSchemas as Model } from '../fleet/server-runner-wire.ts';
import { readFleetPeer } from '../fleet/fleet-peer-trust.ts';
import { sameIngressSubnet } from '../fleet/workspace-ingress.ts';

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

function approvedGatewayPeers(routes: Routes, floating: Floating) {
  return floating.members.flatMap(binding => {
    const peer = routes.approvedPeers?.find(item => item.runnerId === binding.runnerId && item.bindingRevision === binding.bindingRevision);
    const endpoint = peer && readFleetPeer(peer, Date.now());
    return endpoint && endpoint.certificate.checkIP(endpoint.address) ?
      [{ ...binding, address: endpoint.address, pem: endpoint.certificate.toString() }] : [];
  });
}

export function gatewayQuorumMembership(floating: Floating, cluster: string) {
  const addresses = cluster.split(',').map(entry => {
    const [id, url] = entry.split('=');
    try {
      const hostname = url && new URL(url).hostname.replace(/^\[|\]$/g, '');
      return [id, hostname && url === origin(hostname, peerPort) ? hostname : undefined] as const;
    } catch { return [id, undefined] as const; }
  });
  const byId = new Map(addresses);
  const members = floating.members.flatMap(binding => {
    const address = byId.get(binding.runnerId);
    return address && address !== floating.address && sameIngressSubnet(address, floating.address, floating.prefixLength)
      ? [{ ...binding, address }] : [];
  });
  if (members.length === 3 && addresses.length === 3 && byId.size === 3 &&
      new Set(members.map(member => member.runnerId)).size === 3 &&
      new Set(members.map(member => member.address)).size === 3) return members;
}

const clusterArgument = (members: { runnerId: string; address: string }[]) =>
  members.map(member => member.runnerId + '=' + origin(member.address, peerPort)).join(',');

async function retainedCluster(generation: string, token: string) {
  if (!await access(join(generation, 'data', 'member', 'snap', 'db')).then(() => true, () => false)) return;
  try { return await readFile(join(generation, 'members'), 'utf8'); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  // Upgrades can recover the original URLs from the managed container. The
  // retained URLs carry no authority to authenticate a peer.
  if (!await runningQuorum()) return;
  const args = await execute(docker, ['inspect', '--format', '{{json .Config.Cmd}}', name], { timeout: 4000 });
  const command = JSON.parse(args.stdout) as string[];
  const tokenIndex = command.indexOf('--initial-cluster-token');
  const clusterIndex = command.indexOf('--initial-cluster');
  if (tokenIndex >= 0 && clusterIndex >= 0 && command[tokenIndex + 1] === token) return command[clusterIndex + 1];
}

export async function gatewayQuorumPlan(directory: string, routes: Routes, floating: Floating, identity: GatewayIdentity) {
  const bindings = [...floating.members].sort((left, right) => left.runnerId.localeCompare(right.runnerId));
  const token = runnerDocumentDigest([routes.fleetId, floating.address, bindings]).slice(7);
  const generation = join(directory, 'quorum-' + token);
  const approved = approvedGatewayPeers(routes, floating);
  const retained = await retainedCluster(generation, token);
  const initialCluster = retained ?? clusterArgument(approved);
  const members = gatewayQuorumMembership(floating, initialCluster);
  if (!members) return;
  const trusted = approved.filter(peer => members.some(member => member.runnerId === peer.runnerId && member.address === peer.address));
  const self = trusted.find(member => member.runnerId === routes.runnerId && member.address === identity.address);
  if (trusted.length < 2 || !self ||
      !new X509Certificate(self.pem).raw.equals(new X509Certificate(identity.certificate).raw)) return;
  // The preceding runner hashes this same full membership and TLS set. Keep
  // the container on both upgrade and rollback when those inputs are unchanged.
  const fingerprint = runnerDocumentDigest(trusted.length === members.length && initialCluster === clusterArgument(trusted)
    ? [image, token, trusted] : [image, token, members, trusted]).slice(7);
  return { members, trusted, initialCluster, token, generation, fingerprint };
}

export async function convergeGatewayQuorum(plan: NonNullable<Awaited<ReturnType<typeof gatewayQuorumPlan>>>,
    runnerId: string, identity: GatewayIdentity) {
  const { generation, token, trusted, initialCluster, fingerprint } = plan;
  const data = join(generation, 'data'), tls = join(generation, 'tls');
  await secureDirectory(data);
  await secureDirectory(tls);
  const current = await runningQuorum();
  if (current === fingerprint + ' true') return;
  // Restart closes existing peer streams before changing trust. Keep the same
  // three Raft voters and data, with no new cluster or reduced majority.
  if (current) await execute(docker, ['rm', '--force', name], { timeout: 15_000 });
  await Promise.all([
    atomicFile(join(tls, 'member.crt'), identity.certificate),
    atomicFile(join(tls, 'member.key'), identity.key),
    atomicFile(join(tls, 'client-ca.pem'), identity.certificate),
    atomicFile(join(tls, 'peer-ca.pem'), trusted.map(member => member.pem).join('\n')),
    atomicFile(join(generation, 'members'), initialCluster),
  ]);
  await execute(docker, ['run', '--detach', '--name', name, '--restart', 'unless-stopped', '--network', 'host',
    '--label', 'dev.platfolio.vip=' + fingerprint, '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true',
    '--read-only', '--mount', 'type=bind,source=' + data + ',target=/data',
    '--mount', 'type=bind,source=' + tls + ',target=/tls,readonly', '--entrypoint', '/usr/local/bin/etcd', image,
    '--name', runnerId, '--data-dir', '/data', '--initial-cluster-token', token,
    '--initial-cluster', initialCluster,
    '--initial-advertise-peer-urls', origin(identity.address, peerPort), '--listen-peer-urls', origin(identity.address, peerPort),
    '--advertise-client-urls', origin(identity.address, clientPort), '--listen-client-urls', origin(identity.address, clientPort),
    '--peer-trusted-ca-file', '/tls/peer-ca.pem', '--peer-cert-file', '/tls/member.crt', '--peer-key-file', '/tls/member.key',
    '--peer-client-cert-auth=true', '--trusted-ca-file', '/tls/client-ca.pem', '--cert-file', '/tls/member.crt',
    '--key-file', '/tls/member.key', '--client-cert-auth=true', '--auto-compaction-mode=revision', '--auto-compaction-retention=1000',
    '--snapshot-count=10000'], { timeout: 90_000 });
}
