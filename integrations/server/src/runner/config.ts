import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, stat } from 'node:fs/promises';
import { isIP } from 'node:net';
import { dirname } from 'node:path';
import { z } from 'zod';
import { loadSpec } from '@platfolio/api-contract';

const httpsOrigin = z.url().refine(value => {
  const origin = new URL(value);
  return origin.protocol === 'https:' && origin.origin === value;
});
export const serverConfig = z.strictObject({
  hub: httpsOrigin, api: httpsOrigin, teamId: z.string().min(1).max(160),
  jobKey: z.string().regex(/^[A-Za-z0-9_-]{43}$/), releaseKey: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  domain: z.string().regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/).max(190),
  listenAddress: z.string().refine(value => {
    const family = isIP(value);
    return family === 4 ? /^(?:10\.|127\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(value)
      : family === 6 && (/^f[cd][0-9a-f]{2}:/i.test(value) || value === '::1');
  }, 'Use an exact private or loopback address for Server ingress'),
  ownerEmail: z.email(), certificate: z.string().startsWith('/'), certificateKey: z.string().startsWith('/'),
  tlsMode: z.literal('cloudflare').optional(),
});
export type ServerConfig = z.infer<typeof serverConfig>;

export const runnerIdentity = z.strictObject({ privateKey: z.string().regex(/^[A-Za-z0-9_-]{64}$/),
  hubId: z.string().min(1).max(160).optional(), runnerId: z.uuid().optional(), teamId: z.string().min(1).max(160).optional() });

const managedEngineConfig = z.strictObject({
  settings: serverConfig,
  privateKey: runnerIdentity.shape.privateKey,
  installationId: z.string().min(1).max(160),
  targetId: z.string().min(1).max(160),
  scopeRole: z.enum(['hub', 'spoke']).optional(),
  fleetId: z.string().regex(/^fleet-[a-f0-9]{32}$/).optional(),
  runnerId: z.uuid().optional(),
  bindingRevision: z.number().int().positive().optional(),
  native: z.unknown().optional(),
  installProfileDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
});
export type ManagedEngineConfig = z.infer<typeof managedEngineConfig>;

export const paths = {
  configuration: '/etc/platfolio-server-runner/config.json',
  managedEngine: '/etc/platfolio-server-runner/managed-engine.json',
  contract: '/usr/share/platfolio-server-runner/openapi.yaml',
  identity: '/var/lib/platfolio-server-runner/identity.json',
  engine: '/var/lib/platfolio-server-engine',
  updater: '/var/lib/platfolio-server-updater',
  socket: '/run/platfolio-server-engine/control.sock',
};

export async function loadConfiguration() {
  return serverConfig.parse(JSON.parse(await readFile(paths.configuration, 'utf8')));
}

export async function loadManagedEngineConfiguration() {
  const info = await stat(paths.managedEngine);
  if (!info.isFile() || info.uid !== 0 || info.mode & 0o077) throw new Error('Use a root-owned managed engine configuration');
  return managedEngineConfig.parse(JSON.parse(await readFile(paths.managedEngine, 'utf8')));
}

export async function loadRunnerContract() {
  return loadSpec(await readFile(paths.contract, 'utf8'));
}

export async function readIdentity() {
  if ((await stat(paths.identity)).mode & 0o077) throw new Error('Server runner identity permissions must be private');
  return runnerIdentity.parse(JSON.parse(await readFile(paths.identity, 'utf8')));
}

export async function atomicFile(file: string, body: string | Uint8Array, permissions = 0o600) {
  const temporary = file + '.' + randomUUID();
  const descriptor = await open(temporary, 'wx', permissions);
  try {
    await descriptor.writeFile(body);
    await descriptor.chmod(permissions);
    await descriptor.sync();
  } finally { await descriptor.close(); }
  await rename(temporary, file);
  const directory = await open(dirname(file), 'r');
  try { await directory.sync(); } finally { await directory.close(); }
}

export async function jsonFile(file: string, body: object) {
  await atomicFile(file, JSON.stringify(body) + '\n');
}

export function password() {
  return randomBytes(36).toString('base64url');
}

export async function secureDirectory(directory: string) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  if ((await stat(directory)).mode & 0o077) throw new Error('Server placement directory permissions must be private');
}
