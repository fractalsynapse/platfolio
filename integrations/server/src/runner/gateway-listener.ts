import { isIP } from 'node:net';
import { join } from 'node:path';
import { atomicFile, paths } from './config.ts';
import { execute } from './preflight.ts';

const nft = '/usr/sbin/nft';
const table = 'platfolio_workspace_ingress';

export function gatewayListenerRules(network: { name: string; address: string }, vip: string) {
  const family = isIP(vip);
  if (!family || isIP(network.address) !== family || network.address === vip || network.address.includes('%') || vip.includes('%') ||
      !/^[A-Za-z0-9_.-]{1,15}$/.test(network.name)) throw new Error('Invalid private gateway listener');
  const ip = family === 4 ? 'ip' : 'ip6';
  // Only the machine to which the fenced address is currently assigned is
  // eligible. A standby cannot acquire traffic even if it sees the packet.
  const destination = `${ip} daddr ${vip} fib daddr type local tcp dport 443 dnat ${ip} to ${network.address}`;
  return [
    'add table inet ' + table,
    'flush table inet ' + table,
    'add chain inet ' + table + ' incoming { type nat hook prerouting priority -110; policy accept; }',
    'add rule inet ' + table + ' incoming iifname "' + network.name + '" ' + destination,
    'add chain inet ' + table + ' local_checks { type nat hook output priority -110; policy accept; }',
    'add rule inet ' + table + ' local_checks ' + destination,
    '',
  ].join('\n');
}

export async function prepareGatewayListener(network: { name: string; address: string }, vip: string) {
  const file = join(paths.engine, 'workspace-listener.nft');
  await atomicFile(file, gatewayListenerRules(network, vip));
  await execute(nft, ['-f', file], { timeout: 3000 });
}

export async function removeGatewayListener() {
  const exists = await execute(nft, ['list', 'table', 'inet', table], { timeout: 2000 }).then(() => true, () => false);
  if (exists) await execute(nft, ['delete', 'table', 'inet', table], { timeout: 2000 });
}
