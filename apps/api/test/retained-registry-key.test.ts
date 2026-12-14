import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createIdentityFixture, marketplacePlatformDescriptorDigest, signToken } from '@platfolio/contracts';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { createProductClient } from '@platfolio/ui/sdk';
import { registryTeamNamespace } from '../../../packages/contracts/src/spoke-registry-key.ts';
import { customerRegistryKeys } from '../../../packages/deployments/src/artifacts/customer-registry-keys.ts';
import { productGateway } from '../src/product.ts';
import { createRegistryGateway } from '../../../packages/deployments/src/artifacts/artifact-gateway.ts';
import { fixtureOciAcquisition } from './fixtures/oci-acquisition.ts';

test('a spoke owner can issue and revoke a pull key for an exact retained public upstream image', async (t) => {
  const database = process.env.PLATFOLIO_DB_URL;
  delete process.env.PLATFOLIO_DB_URL;
  t.after(() => { if (database !== undefined) process.env.PLATFOLIO_DB_URL = database; });
  const directory = await mkdtemp(join(tmpdir(), 'platfolio-retained-upstream-key-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const identity = createIdentityFixture();
  const teamId = 'fixture-retained-upstream-team';
  const subject = 'fixture-owner';
  const registry = 'https://registry.fixture.test';
  const contentDigest = (body: Buffer) => 'sha256:' + createHash('sha256').update(body).digest('hex');
  const configBlob = Buffer.from(JSON.stringify({ architecture: 'amd64', os: 'linux' }));
  const configType = 'application/vnd.oci.image.config.v1+json';
  const manifestType = 'application/vnd.oci.image.manifest.v1+json';
  const indexType = 'application/vnd.oci.image.index.v1+json';
  const manifest = Buffer.from(JSON.stringify({ schemaVersion: 2, mediaType: manifestType,
    config: { digest: contentDigest(configBlob), size: configBlob.length, mediaType: configType }, layers: [] }));
  const index = Buffer.from(JSON.stringify({ schemaVersion: 2, mediaType: indexType,
    manifests: [{ digest: contentDigest(manifest), size: manifest.length, mediaType: manifestType,
      platform: { os: 'linux', architecture: 'amd64' } }] }));
  const digest = contentDigest(index);
  const image = 'docker.io/platfolio-fixtures/web@' + digest;
  const platformId = 'fixture-upstream-web';
  const hash = (value: string) => createHash('sha256').update(value).digest('hex');
  const namespace = registryTeamNamespace(teamId) + '/upstream/' + hash(platformId).slice(0, 24);
  const repository = namespace + '/' + hash(image).slice(0, 24);

  function acquisition(version: string) {
    const fixture = fixtureOciAcquisition({ image, platformId, version });
    const { descriptorDigest: _previous, ...details } = fixture.acquisition.release;
    const descriptor = { ...details, installer: 'public-compose@1' as const };
    const descriptorDigest = marketplacePlatformDescriptorDigest(descriptor);
    fixture.acquisition.release = { ...descriptor, descriptorDigest };
    fixture.receipt.pin.digest = 'sha256:' + descriptorDigest;
    return fixture;
  }

  const older = acquisition('0.1.1');
  const retained = acquisition('0.1.2');
  const tag = 'sha-' + digest.slice(7);
  const worker = customerRegistryKeys(directory, teamId, async (receipt) => receipt.id !== retained.acquisition.id
    ? { state: 'available' }
    : { state: 'ready', registry, verifiedAt: new Date().toISOString(),
      images: [{ published: image, retained: new URL(registry).host + '/' + repository + ':' + tag + '@' + digest }] });
  const workerOrigin = 'http://127.0.0.1:39281';
  const workerKey = 'w'.repeat(43);
  const env = { PLATFOLIO_INSTALLATION_ID: 'fixture-registry-key', PLATFOLIO_DEPLOY_PROFILE: 'spoke',
    PLATFOLIO_API_ORIGIN: 'https://spoke-api.fixture.test', PLATFOLIO_SITE_ORIGIN: 'https://spoke.fixture.test',
    PLATFOLIO_ALLOWED_ORIGINS: 'https://spoke.fixture.test', PLATFOLIO_LAUNCH_TEAM: teamId,
    PLATFOLIO_LAUNCH_WORKER_URL: workerOrigin, PLATFOLIO_LAUNCH_WORKER_KEY: workerKey,
    PLATFOLIO_IDENTITY_ISSUER: identity.issuer, PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs', HOST: '127.0.0.1', PORT: '0' };
  const fetcher: typeof fetch = async (input, options) => {
    if (String(input) === env.PLATFOLIO_IDENTITY_JWKS_URI) return Response.json({ keys: [identity.jwk] });
    assert.equal(String(input), workerOrigin + '/launch');
    assert.equal(new Headers(options?.headers).get('authorization'), 'Bearer ' + workerKey);
    const command = JSON.parse(String(options?.body));
    if (command.action === 'registry-managed-key-issue') {
      const result = await worker.managed.issue(command.body);
      return Response.json('credential' in result ? result.credential : null, { status: result.status });
    }
    assert.equal(command.action, 'registry-managed-key-revoke');
    return Response.json(null, { status: await worker.managed.revoke(command.body.id) ? 200 : 404 });
  };
  const config = configFromEnv(env);
  const app = await boot(config, fetcher, [productGateway(config, env, fetcher)]);
  t.after(() => app.stop());
  const { store } = app.ctx;
  const owner = await store.resolvePerson({ issuer: identity.issuer, subject });
  assert.ok(owner.ok);
  const personId = owner.value.person.id;
  assert.ok((await store.seedInstallationTeam({ id: teamId, personId, name: 'fixture-registry', displayName: 'Fixture registry' })).ok);
  for (const acquired of [older, retained]) {
    const input = { teamId, personId, releaseId: acquired.receipt.releaseId, requestDigest: 'sha256:' + hash(acquired.receipt.releaseId) };
    assert.equal((await store.reserveSpokeAcquisition(input)).status, 'pending');
    assert.equal((await store.saveSpokeAcquisition(input, acquired)).status, 'saved');
  }
  const rest = createProductClient({ baseUrl: 'http://127.0.0.1:' + app.address.port + '/api/v2' });
  const headers = { Authorization: 'Bearer ' + signToken(identity, { subject, scope: 'platfolio.user', extra: { azp: 'platfolio-web' } }) };
  const requestHeader = () => ({ 'Idempotency-Key': randomUUID() });
  const issue = (name: string, access: 'pull' | 'push_pull', path = { teamId }) => rest.POST('/teams/{teamId}/registry/keys', {
    headers, params: { path, header: requestHeader() }, body: { repository: name, access, expiresAt: new Date(Date.now() + 60_000).toISOString() },
  });
  assert.equal((await issue(repository, 'pull', { teamId: 'another-team' })).response.status, 404);
  const created = await issue(repository, 'pull');
  assert.equal(created.response.status, 200, JSON.stringify(created.error));
  assert.ok(created.data);
  const { key, username, token } = created.data;
  const authorization = 'Basic ' + Buffer.from(username + ':' + token).toString('base64');
  assert.equal(key.repository, repository);
  assert.equal(key.access, 'pull');
  assert.deepEqual(await worker.authorize(authorization), { operation: 'pull', namespace, images: [{ repo: repository, tag, digest }] });
  async function listen(server: Server) {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => { server.closeAllConnections(); server.close(); });
    return 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  }
  const objects = new Map([[digest, { bytes: index, type: indexType }],
    [contentDigest(manifest), { bytes: manifest, type: manifestType }],
    [contentDigest(configBlob), { bytes: configBlob, type: configType }]]);
  const backend = await listen(createServer((request, response) => {
    const path = request.url ?? '';
    const objectDigest = path.split('/').at(-1)!;
    const object = objects.get(objectDigest);
    if (!object || !path.startsWith('/v2/' + repository + '/')) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'content-type': object.type, 'content-length': object.bytes.length,
      'docker-content-digest': objectDigest });
    response.end(request.method === 'HEAD' ? undefined : object.bytes);
  }));
  const registryConfig = { origin: 'http://127.0.0.1:1', backend };
  const gateway = createRegistryGateway(registryConfig, worker.authorize);
  registryConfig.origin = await listen(gateway);
  const manifestPath = '/v2/' + repository + '/manifests/' + digest;
  const read = (path: string, method = 'GET') => fetch(registryConfig.origin + path, { method, headers: { authorization } });
  assert.equal((await read('/v2/')).status, 200);
  const head = await read(manifestPath, 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('docker-content-digest'), digest);
  assert.deepEqual(Buffer.from(await (await read(manifestPath)).arrayBuffer()), index);
  assert.deepEqual(Buffer.from(await (await read('/v2/' + repository + '/manifests/' + contentDigest(manifest))).arrayBuffer()), manifest);
  assert.deepEqual(Buffer.from(await (await read('/v2/' + repository + '/blobs/' + contentDigest(configBlob))).arrayBuffer()), configBlob);
  assert.equal((await read(manifestPath, 'PUT')).status, 404);
  assert.equal((await read('/v2/' + repository + '/manifests/sha256:' + '0'.repeat(64))).status, 404);
  assert.equal((await read('/v2/' + namespace + '/' + '0'.repeat(24) + '/manifests/' + digest)).status, 404);
  assert.equal((await issue(repository, 'push_pull')).response.status, 422);
  assert.equal((await issue(namespace + '/unacquired-image', 'pull')).response.status, 404);
  const revoked = await rest.DELETE('/teams/{teamId}/registry/keys/{registryKeyId}', {
    headers, params: { path: { teamId, registryKeyId: key.id }, header: requestHeader() },
  });
  assert.equal(revoked.response.status, 204);
  assert.equal(await worker.authorize(authorization), undefined);
  assert.equal((await read(manifestPath, 'HEAD')).status, 401);
});
