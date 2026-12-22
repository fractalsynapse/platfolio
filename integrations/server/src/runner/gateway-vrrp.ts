import { spawn, type ChildProcess } from 'node:child_process';
import { access, readFile, rm } from 'node:fs/promises';
import { isIP } from 'node:net';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { atomicFile, secureDirectory } from './config.ts';
import { execute } from './preflight.ts';
import { sameIngressSubnet } from '../fleet/workspace-ingress.ts';

type Network = { name: string; address: string; prefixLength: number };
type Election = { directory: string; network: Network; peers: string[]; router: number; priority: number; address: string };
type Grant = { deadline: number; epoch: number };

const maximumAddressLifetime = 7;
async function executable(name: string) {
  for (const directory of ['/usr/sbin', '/usr/bin', '/sbin', '/bin']) {
    const path = join(directory, name);
    if (await access(path).then(() => true, () => false)) return path;
  }
}

export async function gatewayTools(address: string) {
  const [ip, keepalived, neighbor, nft] = await Promise.all(['ip', 'keepalived', isIP(address) === 4 ? 'arping' : 'ndsend', 'nft'].map(executable));
  return ip && keepalived && neighbor && nft ? { ip, keepalived, neighbor } : undefined;
}

export function renderGatewayVrrp({ directory, network, peers, router, priority, address }: Election) {
  if (!/^\/[A-Za-z0-9/_-]+$/.test(directory) || !/^[A-Za-z0-9_.-]{1,15}$/.test(network.name) ||
      !sameIngressSubnet(network.address, address, network.prefixLength) || (peers.length < 1 || peers.length > 2) ||
      new Set([network.address, address, ...peers]).size !== peers.length + 2 ||
      peers.some(peer => !sameIngressSubnet(network.address, peer, network.prefixLength)) ||
      !Number.isInteger(router) || router < 1 || router > 255 || !Number.isInteger(priority) || priority < 1 || priority > 254) {
    throw new Error('Review three distinct gateway peers and the reserved shared-network address.');
  }
  // All participants use Keepalived's election-only configuration. The kernel
  // installs the real VIP with an expiry only after the quorum grants ownership.
  return [
    'global_defs {', '  enable_script_security', '  script_user root', '}',
    'vrrp_script platfolio_gateway_health {',
    '  script ' + directory + '/healthy', '  interval 1', '  timeout 1', '  init_fail', '}',
    'vrrp_instance platfolio_gateway {', '  state BACKUP', '  interface ' + network.name,
    '  virtual_router_id ' + router, '  priority ' + priority, '  version ' + (isIP(address) === 6 ? 3 : 2),
    '  advert_int 1', '  nopreempt', '  unicast_src_ip ' + network.address, '  check_unicast_src',
    '  unicast_peer {', ...peers.map(peer => '    ' + peer), '  }',
    '  no_virtual_ipaddress', '  track_script {', '    platfolio_gateway_health', '  }',
    '  notify ' + directory + '/notify', '}',
  ].join('\n') + '\n';
}

function remainingAddressLifetime(grant: Grant, now = performance.now()) {
  return Math.min(maximumAddressLifetime, Math.floor((grant.deadline - now - 1000) / 1000));
}

export async function verifyGatewayAddressAbsent(network: Network, address: string) {
  return await gatewayAddressPresent(network, address) === false;
}

export async function gatewayAddressPresent(network: Network, address: string) {
  const ip = await executable('ip');
  if (!ip) return;
  const result = await execute(ip, ['-j', 'address', 'show', 'dev', network.name], { timeout: 800 });
  const entries: unknown = JSON.parse(result.stdout);
  if (!Array.isArray(entries) || entries.length !== 1 || !Array.isArray(entries[0]?.addr_info)) return;
  return entries[0].addr_info.some((record: { local?: string }) => record.local === address);
}

export async function openGatewayVrrp(settings: Election) {
  const { directory, network, address } = settings;
  const addr = address + '/' + network.prefixLength;
  const roleFile = join(directory, 'role');
  const heartbeat = join(directory, 'heartbeat');
  const config = join(directory, 'keepalived.conf');
  await secureDirectory(directory);
  let rendered = renderGatewayVrrp(settings);
  const tools = await gatewayTools(address);
  if (!tools) throw new Error('The local Keepalived and address announcement tools are unavailable.');
  const { ip, keepalived, neighbor } = tools;
  const help = await execute(keepalived, ['--help'], { timeout: 4000 });
  // Keepalived's --vrrp still opens a BFD PID file under /run on BFD-enabled builds.
  const bfdOptions = /(?:^|[\s,])--no_bfd\b/.test(help.stdout + help.stderr) ? ['--no_bfd'] : [];
  await rm(roleFile, { force: true });
  await rm(heartbeat, { force: true });
  await Promise.all([
    atomicFile(config, rendered),
    atomicFile(join(directory, 'healthy'), [
      '#!/bin/sh',
      'read -r stamp < "' + heartbeat + '" || exit 1',
      'case "$stamp" in ""|*[!0-9]*) exit 1 ;; esac',
      'now=$(/usr/bin/date +%s)',
      '[ "$now" -ge "$stamp" ] && [ "$((now-stamp))" -le 3 ]',
    ].join('\n') + '\n', 0o700),
    atomicFile(join(directory, 'notify'), [
      '#!/bin/sh', 'case "$3" in MASTER|BACKUP|FAULT|STOP|DELETED) ;; *) exit 1 ;; esac',
      'umask 077', 'temporary=$(/usr/bin/mktemp "' + directory + '/role.XXXXXX") || exit 1',
      'printf "%s\\n" "$3" > "$temporary" && /usr/bin/mv "$temporary" "' + roleFile + '"',
    ].join('\n') + '\n', 0o700),
  ]);
  await execute(keepalived, ['--config-test', '--use-file', config], { timeout: 4000 });
  let child: ChildProcess | undefined;
  let closed = false;
  let installed = false;
  let addressExpires = 0;

  async function start() {
    if (child || closed) return;
    await rm(roleFile, { force: true });
    if (closed) return;
    const daemon = spawn(keepalived, ['--dont-fork', '--log-console', '--vrrp', ...bfdOptions, '--use-file', config,
      '--pid', join(directory, 'keepalived.pid'), '--vrrp_pid', join(directory, 'vrrp.pid')], { stdio: 'ignore' });
    child = daemon;
    const exited = () => { if (child === daemon) child = undefined; };
    daemon.once('error', exited);
    daemon.once('exit', exited);
  }

  async function remove() {
    if (!installed) return;
    installed = false;
    addressExpires = 0;
    await execute(ip, ['address', 'del', addr, 'dev', network.name], { timeout: 800 }).catch(() => {});
  }

  return {
    async reconfigure(next: Election) {
      const candidate = renderGatewayVrrp(next);
      if (closed || candidate === rendered) return;
      const preview = join(directory, 'keepalived.next.conf');
      try {
        await atomicFile(preview, candidate);
        await execute(keepalived, ['--config-test', '--use-file', preview], { timeout: 4000 });
        if (closed) return;
        await atomicFile(config, candidate);
        rendered = candidate;
        child?.kill('SIGHUP');
      } finally {
        await rm(preview, { force: true });
      }
    },
    async eligible(ready: boolean) {
      if (closed) return;
      if (!ready) {
        await rm(heartbeat, { force: true });
        await remove();
        return;
      }
      await start();
      await atomicFile(heartbeat, String(Math.floor(Date.now() / 1000)) + '\n');
      const role = (await readFile(roleFile, 'utf8').catch(() => '')).trim();
      if (child && (role === 'MASTER' || role === 'BACKUP')) return role;
    },
    async claim(grant: Grant, transfer = false) {
      if (closed || !child) return false;
      if (installed && performance.now() >= addressExpires) await remove();
      if (!installed && !transfer && (await readFile(roleFile, 'utf8').catch(() => '')).trim() !== 'MASTER') return false;
      if (!installed && !transfer && isIP(address) === 4) {
        // Duplicate address detection must succeed before taking the initially reserved IP.
        await execute(neighbor, ['-D', '-w', '1', '-c', '1', '-I', network.name, address], { timeout: 1500 });
      }
      const lifetime = remainingAddressLifetime(grant);
      if (closed || !child || lifetime < 1) return false;
      const issuedAt = performance.now();
      await execute(ip, ['address', 'replace', addr, 'dev', network.name, 'noprefixroute',
        'valid_lft', String(lifetime), 'preferred_lft', String(lifetime)], { timeout: 800 });
      if (closed) {
        installed = true;
        await remove();
        return false;
      }
      addressExpires = issuedAt + lifetime * 1000;
      if (!installed) {
        installed = true;
        const args = isIP(address) === 4 ? ['-U', '-c', '1', '-I', network.name, address] : [address, network.name];
        await execute(neighbor, args, { timeout: 2000 });
      }
      return true;
    },
    holdsAddress: () => installed && performance.now() < addressExpires,
    verifyAddressAbsent: () => verifyGatewayAddressAbsent(network, address),
    remove,
    async close() {
      closed = true;
      await rm(heartbeat, { force: true });
      child?.kill();
      await remove();
    },
  };
}
