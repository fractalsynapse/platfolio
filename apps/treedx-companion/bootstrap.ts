import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const source = process.env;
const name = source.PLATFOLIO_TREEDX_REPOSITORY_NAME;
const repository = source.PLATFOLIO_TREEDX_REPOSITORY_ID;
const actor = source.PLATFOLIO_TREEDX_CONTENT_ACTOR;
const tenant = source.TREEDX_BOOTSTRAP_TRUST_TENANT_ID;
const provisioner = source.PLATFOLIO_TREEDX_BOOTSTRAP_TOKEN;
const contentToken = source.PLATFOLIO_TREEDX_CONTENT_TOKEN;
const jwks = source.PLATFOLIO_TREEDX_JWKS;
const capabilities = (source.PLATFOLIO_TREEDX_CONTENT_CAPABILITIES ?? '').split(',').filter(Boolean);
const args = process.argv.slice(2);
const bootstrapPort = 4001;
let child: ChildProcess | undefined;
let stopping = false;
class BootstrapFailure extends Error {}

function stop() {
  stopping = true;
  child?.kill('SIGTERM');
}
process.once('SIGTERM', stop);
process.once('SIGINT', stop);

async function request(path: string, token?: string, body?: object) {
  return fetch('http://127.0.0.1:' + bootstrapPort + '/api/v1/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    redirect: 'error',
    signal: AbortSignal.timeout(3000),
  });
}

async function checked(path: string, token: string, body?: object) {
  const response = await request(path, token, body);
  if (!response.ok) throw new BootstrapFailure('TreeDX rejected repository initialization with status ' + response.status + '.');
  return await response.json();
}

async function bootstrap() {
  if (!name || !repository || !actor || !tenant || !provisioner || !contentToken || !jwks || !capabilities.length || !args.length) {
    throw new BootstrapFailure('The installation worker must supply a complete bundled TreeDX binding.');
  }
  const jwksPath = '/tmp/platfolio-treedx-jwks.json';
  writeFileSync(jwksPath, jwks, { mode: 0o644 });
  const env = { ...source, TREEDX_JWKS_URL: 'file://' + jwksPath };
  for (const key of [
    'PLATFOLIO_TREEDX_BOOTSTRAP', 'PLATFOLIO_TREEDX_REPOSITORY_NAME', 'PLATFOLIO_TREEDX_REPOSITORY_ID',
    'PLATFOLIO_TREEDX_CONTENT_ACTOR', 'PLATFOLIO_TREEDX_CONTENT_CAPABILITIES', 'PLATFOLIO_TREEDX_JWKS',
    'PLATFOLIO_TREEDX_BOOTSTRAP_TOKEN', 'PLATFOLIO_TREEDX_CONTENT_TOKEN',
  ]) delete env[key];
  const supervisor = spawn('/usr/local/bin/treedx-entrypoint', args, {
    env: { ...env, PORT: String(bootstrapPort) }, stdio: 'inherit',
  });
  child = supervisor;
  const exited = once(supervisor, 'exit');
  try {
    for (let attempt = 0; ; attempt++) {
      if (stopping || supervisor.exitCode !== null || attempt === 60) throw new BootstrapFailure('TreeDX did not reach bootstrap readiness.');
      if ((await request('ready').catch(() => undefined))?.ok) break;
      await delay(500);
    }
    const existing = await request('repos/' + repository, contentToken);
    if (!existing.ok) {
      if (![403, 404].includes(existing.status)) throw new BootstrapFailure('TreeDX could not check the content repository.');
      const status = await request('repos/' + repository, provisioner);
      const result = status.status === 404 ? (await checked('repos', provisioner, {
        repositoryName: name, source: { type: 'empty' }, placement: { mode: 'local' },
      })).repo : status.ok ? await status.json() : undefined;
      if (result?.repoId !== repository || result.repositoryName !== name || result.storageKind !== 'managed') {
        throw new BootstrapFailure('TreeDX returned a different repository.');
      }
      const { grants } = await checked('policy/grants?actorId=' + encodeURIComponent(actor), provisioner);
      if (!Array.isArray(grants) || grants.some(grant => grant.actorId === actor)) {
        throw new BootstrapFailure('The bundled content grant already exists or was revoked.');
      }
      await checked('policy/grants', provisioner, { actorId: actor, tenantId: tenant,
        repoIds: [repository], capabilities, refs: ['*'], paths: ['**'] });
    }
    const [repo, { effectiveScope }] = await Promise.all([
      checked('repos/' + repository, contentToken),
      checked('policy/effective-scope?repoId=' + repository, contentToken),
    ]);
    if (repo?.repoId !== repository || repo.repositoryName !== name || repo.storageKind !== 'managed' ||
        effectiveScope?.actorId !== actor || effectiveScope.tenantId !== tenant ||
        effectiveScope.repoIds?.length !== 1 || effectiveScope.repoIds[0] !== repository ||
        effectiveScope.capabilities?.length !== capabilities.length ||
        !capabilities.every(capability => effectiveScope.capabilities.includes(capability))) {
      throw new BootstrapFailure('TreeDX did not verify the exact content grant.');
    }
  } finally {
    supervisor.kill('SIGTERM');
    await exited;
  }
  if (stopping) return;
  for (const key of Object.keys(env)) if (key.startsWith('TREEDX_BOOTSTRAP_TRUST_')) delete env[key];
  child = spawn('/usr/local/bin/treedx-entrypoint', args, { env, stdio: 'inherit' });
  const [code] = await once(child, 'exit');
  process.exitCode = typeof code === 'number' ? code : stopping ? 0 : 1;
}

await bootstrap().catch(error => {
  console.error(error instanceof BootstrapFailure ? error.message : 'Bundled TreeDX could not initialize.');
  process.exitCode = 1;
});
