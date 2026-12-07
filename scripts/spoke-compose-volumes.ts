import { execFile, spawn } from 'node:child_process';
import { lstat, realpath } from 'node:fs/promises';
import { promisify } from 'node:util';
import type { SpokeRecoveryPart, SpokeRecoverySource } from '../packages/workspaces/src/recovery-bundle.ts';

const exec = promisify(execFile);
const directories = {
  database: { service: 'main', path: '/var/lib/postgresql/data' },
  identity: { service: 'identity', path: '/opt/keycloak/data' },
  vault: { service: 'openbao', path: '/openbao/file' },
  registry: { service: 'registry', path: '/var/lib/registry' },
  worker: { service: 'worker', path: '/launch-state' },
} as const;
type Mount = { Type: string; Name?: string; Source: string; Destination: string; RW: boolean };
type Placement = { id: string; image: string; state: string; started: string; ended: string; service: string; mounts: Mount[] };
type Volume = { type: 'volume' | 'bind'; name: string };
const mountName = /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/;
const formatter = '{{.Id}}\t{{.Image}}\t{{.State.Status}}\t{{.State.StartedAt}}\t{{.State.FinishedAt}}\t' +
  '{{index .Config.Labels "com.docker.compose.service"}}\t{{json .Mounts}}';

async function docker(args: string[]) {
  return (await exec('docker', args, { timeout: 25_000, maxBuffer: 512_000 }).catch(() => {
    throw new Error('Docker could not inspect recovery target metadata. Check the selected Compose project.');
  })).stdout.trim();
}

export function composeRecoveryVolumes(config: string, project: string, workerDirectory?: string) {
  if (!/^[a-z0-9][a-z0-9_-]{0,99}$/.test(project)) throw new Error('Select an explicit Compose project name');
  const compose = ['compose', '-f', config, '-p', project];
  let storage: Record<SpokeRecoveryPart, Volume>;
  let image: string;

  async function inspect(state: 'source' | 'target') {
    const ids = (await docker([...compose, 'ps', '-a', '-q'])).split(/\s+/).filter(Boolean);
    if (!ids.length) throw new Error('Create the selected Compose project before using recovery');
    const placements = (await docker(['inspect', '--type', 'container', '--format', formatter, ...ids])).split('\n').map((row): Placement => {
      const [id, image, state, started, ended, service, mounts] = row.split('\t');
      if (!id || !image || !state || !started || !ended || !service || !mounts) throw new Error('Docker returned incomplete recovery placement');
      return { id, image, state, started, ended, service, mounts: JSON.parse(mounts) as Mount[] };
    });
    if (placements.some((entry) => state === 'source' ? !['exited', 'created'].includes(entry.state) : entry.state !== 'created')) {
      throw new Error(state === 'source' ? 'Stop the source Compose project and its writers before capture' :
        'Restore requires a fresh Compose project with services created and never started');
    }
    const parts = await Promise.all(Object.entries(directories).map(async ([key, rule]) => {
      if (key === 'worker' && workerDirectory) {
        if (placements.some(({ service }) => service === rule.service)) throw new Error('Use either the worker volume or an external worker directory');
        const path = await realpath(workerDirectory);
        if (!(await lstat(path)).isDirectory() || !/^\/[^,\r\n:=]+$/.test(path)) throw new Error('Use a dedicated local worker-state directory');
        return { key, volume: { type: 'bind', name: path } as const };
      }
      const matches = placements.filter(({ service }) => service === rule.service);
      const entry = matches[0];
      const mounted = entry?.mounts.find(({ Destination }) => Destination === rule.path);
      if (matches.length !== 1 || !entry || !mounted || mounted.Type !== 'volume' || !mounted.RW ||
          !mounted.Name || !mountName.test(mounted.Name)) throw new Error('Missing a dedicated Compose volume for ' + key);
      if (state === 'source' && entry.state !== 'exited') throw new Error('Start and stop ' + key + ' cleanly before capturing its storage');
      const [driver, owner, name] = (await docker(['volume', 'inspect', '--format',
        '{{.Driver}}\t{{index .Labels "com.docker.compose.project"}}\t{{index .Labels "com.docker.compose.volume"}}', mounted.Name])).split('\t');
      if (driver !== 'local' || owner !== project || mounted.Name !== project + '_' + name) {
        throw new Error('Recovery requires project-owned local storage for ' + key);
      }
      const users = (await docker(['ps', '-a', '--filter', 'volume=' + mounted.Name, '--format', '{{.ID}}']))
        .split(/\s+/).filter(Boolean);
      if (users.length !== 1 || !entry.id.startsWith(users[0]!)) throw new Error('Recovery requires an exclusively attached volume for ' + key);
      return { key, image: entry.image, volume: { type: 'volume', name: mounted.Name } as const };
    }));
    storage = Object.fromEntries(parts.map(({ key, volume }) => [key, volume])) as Record<SpokeRecoveryPart, Volume>;
    const images = Object.fromEntries(parts.flatMap(({ key, image }) => image ? [[key, image]] : [])) as SpokeRecoverySource['images'];
    if (new Set(Object.values(storage).map(({ name }) => name)).size !== parts.length) throw new Error('Recovery components need separate storage');
    image = images.database;
    const fingerprint = JSON.stringify([placements.sort((a, b) => a.id.localeCompare(b.id)), storage]);
    const owned = new Set(Object.values(storage).flatMap(({ type, name }) => type === 'volume' ? [name] : []));
    const uncovered = placements.flatMap(({ service, mounts }) =>
      mounts.filter(({ RW, Type, Name }) => RW && Type !== 'tmpfs' && !(Name && owned.has(Name)))
        .map(({ Destination }) => service + ' · ' + Destination));
    return { fingerprint, images, uncovered };
  }

  function container(part: SpokeRecoveryPart, readOnly: boolean) {
    const { name, type } = storage[part];
    return ['run', '--rm', '-i', '--pull', 'never', '--network', 'none', '--read-only',
      '--security-opt', 'no-new-privileges', '--user', '0:0',
      '--mount', 'type=' + type + ',src=' + name + ',dst=/recovery' + (readOnly ? ',readonly' : ''),
    ];
  }

  function transfer(part: SpokeRecoveryPart, write: boolean) {
    const args = [...container(part, !write), '--entrypoint', 'tar', image, '--numeric-owner', '-C', '/recovery',
      ...(write ? ['--same-owner', '--same-permissions', '-xf', '-'] : ['-cf', '-', '.'])];
    const child = spawn('docker', args, { stdio: ['pipe', 'pipe', 'ignore'] });
    const done = new Promise<void>((resolve, reject) => {
      child.once('error', () => reject(new Error('Docker could not start recovery transfer for ' + part)));
      child.once('close', (status) => status === 0 ? resolve() : reject(new Error('Docker recovery transfer failed for ' + part)));
    });
    if (write) child.stdout.resume();
    else child.stdin.end();
    return { child, done };
  }

  return {
    inspect,
    async reserve(purpose: 'restore' | 'backup') {
      const id = await docker(['create', '--pull', 'never', '--network', 'none', '--read-only', '--name',
        project + '-recovery-lock', '--entrypoint', 'true', image]).catch(() => {
        throw new Error('Could not reserve project storage for ' + purpose + '. Check for another recovery process for this project.');
      });
      return async () => { await docker(['rm', '-v', id]); };
    },
    async checkEmpty() {
      for (const part of Object.keys(directories) as SpokeRecoveryPart[]) {
        await docker([...container(part, true), '--entrypoint', 'sh', image,
          '-c', 'test -z "$(find /recovery -mindepth 1 -maxdepth 1 -print -quit)"']).catch(() => {
          throw new Error('Restore requires empty destination storage for ' + part);
        });
      }
    },
    read(part: SpokeRecoveryPart) {
      const { child, done } = transfer(part, false);
      return { stream: child.stdout, done };
    },
    write(part: SpokeRecoveryPart) {
      const { child, done } = transfer(part, true);
      return { stream: child.stdin, done };
    },
  };
}
