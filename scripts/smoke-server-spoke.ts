import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { readReleaseCandidate } from '../packages/manifest/src/platform-candidate.ts';
import { composeCommand, localSpokeSecrets, projectName, serverCompose } from '../integrations/server/src/runner/compose.ts';
import { captureCheckpoint, restoreCheckpoint } from '../integrations/server/src/runner/checkpoints.ts';
import { jsonFile, type ServerConfig } from '../integrations/server/src/runner/config.ts';
import type { Model } from '../integrations/server/src/runner/http.ts';
import { renderRailwayInstaller } from '../packages/deployments/src/hosting/railway-installer.ts';
import { serverWorkspaceRelease } from './server-workspace-release.ts';

const [candidatePath, databaseImage] = process.argv.slice(2);
if (!candidatePath || !databaseImage || !/^postgres(?::[a-z0-9.-]+)?@sha256:[0-9a-f]{64}$/.test(databaseImage)) {
  throw new Error('Pass a verified Platfolio release candidate and a digest-pinned Postgres image');
}
const candidate = readReleaseCandidate(candidatePath);
const digest = candidate.pluginProfileDigest;
assert(digest, 'The tested candidate must pin the locked profile.');
const railway = await renderRailwayInstaller(candidatePath, undefined, {
  source: { image: databaseImage }, variables: {}, volumeMounts: { data: { mountPath: '/var/lib/postgresql/data' } },
});
const bundle = serverWorkspaceRelease(railway, digest, candidate.sourceCommit);
const placementId = randomUUID();
const project = projectName(placementId);
const directory = await mkdtemp(join(tmpdir(), 'platfolio-server-spoke-'));
const scope = { hubId: 'hub-fixture', teamId: 'team-fixture' };
const installer = { packageReleaseId: bundle.release, artifact: 'https://releases.example.test/artifact.json',
  installerDigest: digest, profileDigest: digest, pin: bundle.pin };
const origins = { site: 'https://platfolio.lab.example.test', api: 'https://platfolio-api.lab.example.test',
  identity: 'https://platfolio-identity.lab.example.test', registry: 'https://platfolio-registry.lab.example.test' };
const job: Model['ServerRunnerJob'] = { id: placementId, operationId: placementId, spokeId: placementId, runnerId: placementId,
  approvalId: placementId, scope, planDigest: digest, issuedAt: new Date().toISOString(),
  lease: { revision: 1, expiresAt: new Date(Date.now() + 600_000).toISOString(), mode: 'execute' },
  reviewed: { action: 'launch', placement: { provider: 'server', runnerId: placementId, placementId, firstSignIn: 'local_owner_setup' },
    bindingRevision: 1, origins, installer, integrationDigest: digest } };
const config: ServerConfig = { hub: 'https://hub.example.test', api: 'https://hub-api.example.test', teamId: scope.teamId,
  releaseKey: 'a'.repeat(43), jobKey: 'a'.repeat(43), domain: 'lab.example.test', ownerEmail: 'owner@example.test',
  listenAddress: '127.0.0.1', certificate: '/fixture/cert.pem', certificateKey: '/fixture/key.pem' };
const compose = (...args: string[]) => composeCommand(directory, project, args);

async function probe(service: string, port: number, path: string, accepts = [200], headers: Record<string, string> = {}) {
  for (let attempt = 0; attempt < 42; attempt++) {
    try {
      const address = (await compose('port', service, String(port))).trim();
      assert.match(address, /^127\.0\.0\.1:\d+$/);
      const response = await fetch('http://' + address + path, { signal: AbortSignal.timeout(3000), redirect: 'error',
        headers: { 'X-Forwarded-Proto': 'https', ...headers } });
      if (accepts.includes(response.status)) {
        return response;
      }
      await response.body?.cancel();
    } catch { /* Wait for container startup on this local project. */ }
    await delay(1500);
  }
  throw new Error('Server spoke did not verify ' + service + ' ' + path);
}

let placed = false;
try {
  const secrets = await localSpokeSecrets(directory, true);
  await jsonFile(join(directory, 'compose.json'), serverCompose(bundle, job, config, secrets));
  await compose('config', '--quiet');
  placed = true;
  await compose('up', '-d', '--pull', 'missing', '--quiet-pull', '--no-build');
  const ver = await probe('api', 8080, '/version');
  assert.equal(ver.headers.get('x-platfolio-plugin-profile'), digest);
  const version = await ver.json() as { installationRole: string; commit: string };
  assert.equal(version.installationRole, 'private');
  assert.equal(version.commit, candidate.sourceCommit);
  const system = await (await probe('api', 8080, '/api/v2/system')).json() as { role: string; origin: string };
  assert.equal(system.role, 'spoke');
  assert.equal(system.origin, origins.site);
  for (const [service, port, path, accept] of [
    ['api', 8080, '/readyz', [200]], ['site', 4321, '/status', [200]], ['identity', 8080, '/realms/platfolio', [200]],
    ['worker', 8081, '/v2/', [200, 401]],
  ] as const) await (await probe(service, port, path, [...accept])).body?.cancel();
  const credentialsPath = '/internal/server-owner-setup/credentials';
  await (await probe('api', 8080, credentialsPath, [403])).body?.cancel();
  const credentials = await probe('api', 8080, credentialsPath, [200], { Authorization: 'Bearer ' + secrets.session });
  assert.equal(credentials.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await credentials.json(), { owner: 'unavailable', identity_admin: 'unavailable' });
  console.log('Verified the local Server-rendered Platfolio spoke, locked API profile, site, identity and registry');
  const sql = (statement: string) => compose('exec', '-T', 'database', 'psql', '-U', 'postgres', '-d', 'platfolio', '-At', '-c', statement);
  await sql("CREATE TABLE runner_restore_probe (value text); INSERT INTO runner_restore_probe VALUES ('before');");
  const saved = await captureCheckpoint(directory, project, placementId, bundle, AbortSignal.timeout(180_000));
  await compose('up', '-d', 'database', '--wait', '--wait-timeout', '60');
  await sql("UPDATE runner_restore_probe SET value = 'after';");
  await restoreCheckpoint(directory, project, placementId, saved, bundle, AbortSignal.timeout(180_000));
  await compose('up', '-d', 'database', '--wait', '--wait-timeout', '60');
  assert.equal(await sql('SELECT value FROM runner_restore_probe;'), 'before');
  console.log('Verified Server checkpoint and rollback data on the same local placement');
} catch (error) {
  // Service states are safe to report. Compose logs and its resolved config can contain secrets.
  if (placed) console.error(await compose('ps', '--all').catch(() => 'Could not read container states'));
  throw error;
} finally {
  if (placed) await compose('down', '-v', '--remove-orphans');
  await rm(directory, { recursive: true, force: true });
}
