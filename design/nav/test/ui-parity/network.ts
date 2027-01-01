import { spawnSync } from 'node:child_process';
import { requireInventory } from './report.ts';

const namespace = ['--user', '--map-root-user', '--net', '--', 'sh', '-ec'];
export function execute(args: string[], loopback = false) {
  const [cmd, ...argv] = loopback
    ? [
        'unshare',
        ...namespace,
        'ip link set lo up; exec "$@"',
        'ui-loopback',
        'pnpm',
        ...args,
      ]
    : ['pnpm', ...args];
  const status = spawnSync(cmd!, argv, { stdio: 'inherit' });
  if (status.error) throw status.error;
  if (status.status !== 0)
    throw Error('Failed · ' + (loopback ? 'isolated ' : '') + 'pnpm ' + args.slice(0, 4).join(' '));
}
export function supportsIsolation() {
  return process.platform === 'linux' &&
    spawnSync('unshare', [...namespace, 'ip link set lo up'], { stdio: 'ignore' }).status === 0;
}

export function isolatedCapture(args:string[],selection:string[],issuer:Set<string>) {
  // Keycloak is published on Docker's host loopback. Run those cases
  // separately. All other lanes, both sites and Chromium share only lo.
  const local = selection.filter((id) => !issuer.has(id));
  const identity = selection.filter((id) => issuer.has(id));
  requireInventory('Browser network groups', selection, [...local, ...identity]);
  console.log(
    'Network isolation · ' +
      local.length +
      ' loopback targets · ' +
      identity.length +
      ' Keycloak targets before phase selection',
  );
  if (identity.length) execute([...args, ...identity]);
  if (local.length) execute([...args, ...local], true);
}
