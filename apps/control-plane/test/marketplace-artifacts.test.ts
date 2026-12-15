import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { parse, stringify } from 'yaml';
import {
  createIdentityFixture, defaultIdentityConfig, MarketplaceArtifactGrantSchema, MarketplaceAcquisitionReceiptSchema,
  MarketplaceBundlePublicationSchema, signToken,
} from '@platfolio/contracts';
import { createKernel, disposeKernel } from '@platfolio/kernel';
import { customerMarketplaceCopy } from '../../../packages/deployments/src/artifacts/customer-marketplace-copy.ts';
import { verifyMarketplaceInstall } from '../../../packages/deployments/src/hosting/customer-marketplace-install.ts';
import { createArtifactGateway } from '../../../packages/deployments/src/artifacts/artifact-gateway.ts';
import { copyImage, copyIntakeImage } from '../../../packages/deployments/src/artifacts/artifact-transfer.ts';
import { artifactIntakeAuthorization, issueArtifactIntakeGrant } from '../../../packages/deployments/src/artifacts/artifact-intake-grant.ts';
import { buildCapabilities } from '../src/capabilities.ts';
import { artifactBlobRedirect, issueArtifactGrant, loadArtifactGraph, registryAuthorization, requestArtifactBlob, verifyArtifactGrant } from '../../../packages/deployments/src/artifacts/marketplace-artifacts.ts';

const hex = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');
const mediaType = 'application/vnd.oci.image.manifest.v1+json';
const configType = 'application/vnd.oci.image.config.v1+json';

test('an OCI copy rejects a destination pin that differs from the source pin before accessing a registry', async () => {
  const source = { repo: 'releases/platform-1/1.0.0/web', tag: 'release', digest: 'sha256:' + hex('approved manifest') };
  const destination = { repo: 'releases/platform-2/1.0.0/web', tag: 'release', digest: 'sha256:' + hex('different manifest') };
  const request = async () => {
    assert.fail('A mismatched copy must not contact a registry');
  };
  await assert.rejects(copyImage({ origin: 'http://127.0.0.1:1' }, { origin: 'http://127.0.0.1:2' },
    source, destination, request), /The destination image digest must match the source image digest/);
});

test('an OCI copy uses pinned blob reads when source metadata probes time out', async (t) => {
  const config = '{}';
  const blob = 'sha256:' + hex(config);
  const manifest = JSON.stringify({ schemaVersion: 2, mediaType,
    config: { mediaType: configType, digest: blob, size: config.length }, layers: [] });
  const digest = 'sha256:' + hex(manifest);
  const from = { repo: 'source-fixture/web', digest, tag: 'release' };
  const to = { ...from, repo: 'buyer-fixture/web' };
  const destinationPath = '/v2/' + to.repo;
  const backend = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://local');
    if (req.method === 'HEAD') return res.writeHead(404).end();
    if (req.method === 'POST') return res.writeHead(202, { location: destinationPath + '/blobs/uploads/copy' }).end();
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const bytes = Buffer.concat(chunks);
    const pin = 'sha256:' + hex(bytes);
    if (url.pathname.endsWith('/blobs/uploads/copy')) {
      assert.equal(pin, blob);
      assert.equal(url.searchParams.get('digest'), blob);
    } else {
      assert.equal(url.pathname, destinationPath + '/manifests/release');
      assert.equal(pin, digest);
    }
    res.writeHead(201, { 'docker-content-digest': pin }).end();
  });
  t.after(() => { backend.closeAllConnections(); backend.close(); });
  const origin = await listen(backend);
  const source = 'https://registry.fixture.test';
  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.origin === origin) return fetch(input, init);
    assert.equal(url.origin, source);
    if (init?.method === 'HEAD') return new Response(null, { status: 504 });
    if (url.pathname.endsWith('/manifests/' + digest)) return new Response(manifest, { headers: { 'content-type': mediaType } });
    assert.ok(url.pathname.endsWith('/blobs/' + blob));
    return new Response(config);
  };
  await copyImage({ origin: source }, { origin }, from, to, request);
});

test('retained intake retries check every blob with bounded concurrency and reuse a complete graph', async () => {
  const layers = Array.from({ length: 24 }, (_, index) => ({
    mediaType: 'application/vnd.oci.image.layer.v1.tar+gzip', size: 7, digest: 'sha256:' + hex('layer-' + index),
  }));
  const config = { mediaType: configType, digest: 'sha256:' + hex('{}'), size: 2 };
  const manifest = JSON.stringify({ schemaVersion: 2, mediaType, config, layers });
  const digest = 'sha256:' + hex(manifest);
  const from = { repo: 'source-fixture/web', digest, tag: digest };
  const to = { ...from, repo: 'intake/' + 'd'.repeat(64) + '/web' };
  const origin = 'https://registry.fixture.test';
  const descriptors = new Map([config, ...layers].map(({ digest, size }) => [digest, size]));
  let inFlight = 0;
  let peak = 0;
  const checked = new Set<string>();
  let missing: string | undefined;
  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, origin, 'a complete intake must be reused without reading the publisher registry');
    assert.ok(url.pathname.startsWith('/v2/' + to.repo + '/'));
    if (url.pathname.endsWith('/manifests/' + digest)) {
      return new Response(manifest, { headers: { 'content-type': mediaType } });
    }
    const blob = url.pathname.split('/').at(-1)!;
    assert.equal(init?.method, 'HEAD');
    assert.ok(descriptors.has(blob));
    checked.add(blob);
    peak = Math.max(peak, ++inFlight);
    await setTimeout(0);
    inFlight -= 1;
    return blob === missing ? new Response(null, { status: 404 })
      : new Response(null, { headers: { 'content-length': String(descriptors.get(blob)) } });
  };
  await copyIntakeImage({ origin: 'https://publisher.fixture.test' }, { origin }, from, to, request);
  assert.deepEqual(checked, new Set(descriptors.keys()));
  assert.ok(peak > 1 && peak <= 8);

  missing = layers.at(-1)!.digest;
  await assert.rejects(loadArtifactGraph(origin, to, request), /An OCI image blob is missing or incomplete/);
});

test('a buyer grant for 64 services fits the OCI Basic authentication header', () => {
  const config = { origin: 'https://registry.example.test', backend: 'http://127.0.0.1:5000', key: randomBytes(48).toString('base64url') };
  const namespace = 'approved/' + 'a'.repeat(64);
  const images = Array.from({ length: 64 }, () => ({
    repo: namespace + '/' + randomBytes(32).toString('hex'),
    digest: 'sha256:' + randomBytes(32).toString('hex'),
    tag: 'release',
  }));
  const auth = registryAuthorization(issueArtifactGrant(config, namespace, images));
  assert.ok(auth.length < 14_000);
  assert.deepEqual(verifyArtifactGrant(config, auth)?.operation, 'pull');
  const grant = verifyArtifactGrant(config, auth);
  assert.ok(grant?.operation === 'pull');
  assert.deepEqual(grant.images, images);
  assert.equal(verifyArtifactGrant(config, registryAuthorization(issueArtifactGrant(config, namespace))), undefined);
});

async function listen(server: Server) {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
}

test('OCI intake admits only approved digest-addressed objects in one repository', async (t) => {
  const indexType = 'application/vnd.oci.image.index.v1+json';
  const sha = (value: string | Buffer) => 'sha256:' + hex(value);
  const config = '{}';
  const child = JSON.stringify({ schemaVersion: 2, mediaType, config: { mediaType: configType, size: config.length, digest: sha(config) }, layers: [] });
  const root = JSON.stringify({ schemaVersion: 2, mediaType: indexType,
    manifests: [{ mediaType, size: child.length, digest: sha(child) }] });
  const namespace = 'intake/' + 'b'.repeat(64);
  const repository = namespace + '/web';
  const image = { repo: repository, digest: sha(root) };
  const reviewed = Array.from({ length: 99 }, (_, index) => ({
    repo: namespace + '/service-' + index, digest: sha('fixture-image-' + index),
  })).concat(image);
  const uploads = new Map<string, Buffer>();
  const manifestWrites: string[] = [];
  const witnessReads: string[] = [];
  const backend = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://local');
    assert.equal(req.headers.authorization, undefined);
    assert.ok(url.pathname.startsWith('/v2/' + repository + '/'));
    const target = url.pathname.slice(('/v2/' + repository + '/').length);
    if (target === 'blobs/uploads/') {
      assert.equal(req.method, 'POST');
      return res.writeHead(202, { location: '/v2/' + repository + '/blobs/uploads/test?_state=fake' }).end();
    }
    if (req.method === 'PUT') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const bytes = Buffer.concat(chunks);
      const digest = sha(bytes);
      if (target === 'blobs/uploads/test') {
        assert.equal(url.searchParams.get('digest'), digest);
        uploads.set(digest, bytes);
      } else {
        assert.equal(target, 'manifests/' + digest);
        manifestWrites.push(digest);
      }
      return res.writeHead(201, { 'docker-content-digest': digest }).end();
    }
    const digest = target.slice('blobs/'.length);
    const bytes = uploads.get(digest);
    if (!bytes) return res.writeHead(404).end();
    if (req.method === 'GET') witnessReads.push(digest);
    return res.writeHead(200, { 'content-length': bytes.length }).end(req.method === 'HEAD' ? undefined : bytes);
  });
  const backendOrigin = await listen(backend);
  t.after(() => { backend.closeAllConnections(); backend.close(); });
  const registry = { origin: 'http://127.0.0.1:1', backend: backendOrigin, key: randomBytes(48).toString('base64url') };
  const timestamp = Date.now();
  let now = timestamp;
  const gateway = createArtifactGateway(registry, () => now);
  registry.origin = await listen(gateway);
  t.after(() => { gateway.closeAllConnections(); gateway.close(); });
  const { transfer } = issueArtifactIntakeGrant(registry, namespace, reviewed, { approvedUntil: timestamp + 30_000, now });
  assert.ok(transfer.token.length < 4096, 'the single transfer credential fits the approved response even for 100 services');
  const authorization = artifactIntakeAuthorization(transfer, namespace, reviewed, image);
  const call = (path: string, init?: RequestInit, auth = authorization) => fetch(registry.origin + '/v2/' + path, {
    ...init, headers: { authorization: auth }, signal: AbortSignal.timeout(3000),
  });
  const changed = { ...image, digest: sha('unapproved root') };
  const altered = artifactIntakeAuthorization(transfer, namespace, [...reviewed.slice(0, -1), changed], changed);
  assert.equal((await call(repository + '/blobs/uploads/', { method: 'POST' }, altered)).status, 401);
  const request = (path: string, init?: RequestInit) => call(repository + '/' + path, init);
  assert.equal((await call('releases/fixture/1.0.0/web/blobs/uploads/', { method: 'POST' })).status, 404);
  assert.equal((await request('blobs/uploads/?mount=' + sha(root), { method: 'POST' })).status, 404);
  assert.equal((await request('manifests/release', { method: 'PUT', body: root })).status, 404);
  const start = await request('blobs/uploads/', { method: 'POST' });
  assert.equal(start.status, 202);
  assert.equal(start.headers.get('location'), '/v2/' + repository + '/blobs/uploads/test?_state=fake');
  const upload = 'blobs/uploads/test?_state=fake&digest=';
  const put = (bytes: string, digest = sha(bytes)) => request(upload + digest, { method: 'PUT', body: bytes });
  assert.equal((await put(config)).status, 404, 'no configuration can be stored before its manifest is proved');
  assert.equal((await put(child)).status, 404, 'a child manifest must be authorized by the approved index');
  assert.equal((await put(root)).status, 201);
  assert.equal((await put(child + ' ', sha(child))).status, 404, 'require the descriptor byte length before forwarding');
  assert.equal((await put(child)).status, 201);
  assert.equal((await put('unrelated')).status, 404);
  assert.equal((await put(config)).status, 201);
  assert.equal((await request('blobs/' + sha(config), { method: 'HEAD' })).status, 200);
  assert.equal((await request('manifests/' + sha(config), { method: 'PUT', body: config })).status, 404);
  assert.equal((await request('manifests/' + sha(child), { method: 'PUT', body: child })).status, 201);
  assert.equal((await request('manifests/' + sha(root), { method: 'PUT', body: root })).status, 201);
  assert.deepEqual([...uploads.keys()], [sha(root), sha(child), sha(config)]);
  assert.deepEqual(manifestWrites, [sha(child), sha(root)]);
  assert.deepEqual(witnessReads, [sha(root), sha(child)], 'reuse successfully verified witnesses across the same intake');
  now = timestamp + 30_000;
  assert.equal((await request('blobs/' + sha(config), { method: 'HEAD' })).status, 401);
});

test('OCI delivery binds publication, checkout eligibility, and durable pulls to the exact release', async (t) => {
  const files = new Map<string, { content: Buffer; type: string }>();
  const backend = createServer((req, res) => {
    const object = files.get(req.url ?? '');
    if (!object) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': object.type, 'content-length': object.content.length });
    res.end(req.method === 'HEAD' ? undefined : object.content);
  });
  const backendOrigin = await listen(backend);
  t.after(() => { backend.closeAllConnections(); backend.close(); });
  const config = { origin: 'http://127.0.0.1:1', backend: backendOrigin, key: randomBytes(48).toString('base64url') };
  let advanceClock = 0;
  const gateway = createArtifactGateway(config, () => Date.now() + advanceClock);
  config.origin = await listen(gateway);
  t.after(() => { gateway.closeAllConnections(); gateway.close(); });
  const fixture = createIdentityFixture();
  const hub = await createKernel({
    provider: 'fake', identity: defaultIdentityConfig(fixture), identityKeys: [fixture.jwk], store: { driver: 'memory' },
    server: { port: 0 }, extensions: buildCapabilities({
      build: { version: null, commit: '0'.repeat(40), buildTime: new Date(0).toISOString() },
      marketplaceEnabled: true, artifacts: config,
    }),
  });
  t.after(() => disposeKernel(hub));

  async function owner(name: string) {
    const person = await hub.store.resolvePerson({ issuer: fixture.issuer, subject: name });
    assert.ok(person.ok);
    const team = await hub.store.seedInstallationTeam({ id: randomUUID(), name, personId: person.value.person.id });
    assert.ok(team.ok);
    return { id: team.value.id, token: signToken(fixture, { scope: 'platfolio.user', subject: name }) };
  }
  const seller = await owner('seller');
  const buyer = await owner('buyer');
  const other = await owner('other');
  const platform = await hub.store.createMarketplacePlatform(seller.id, {
    slug: 'gated-identity', title: 'Gated identity', variant: 'shared-service',
  });
  assert.ok(platform.ok);
  const platformId = platform.value.id;
  const sellerPath = `/api/v1/teams/${seller.id}/marketplace/platforms/${platformId}`;
  const call = (path: string, token?: string, body?: object, method = body ? 'POST' : 'GET') => fetch(
    `http://127.0.0.1:${hub.server.address.port}${path}`, {
      method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    },
  );
  async function connect(teamId: string) {
    const id = randomUUID();
    const registry = randomBytes(32).toString('base64url');
    const code = randomBytes(32).toString('base64url');
    const now = new Date().toISOString();
    assert.ok(await hub.store.issueMarketplaceEnrollment(teamId, id, hex(code), '2099-01-01T00:00:00Z'));
    assert.ok(await hub.store.redeemMarketplaceEnrollment(id, hex(code), hex(registry), now));
    return (action: string, input: object) => call(`/api/v1/marketplace/installations/${id}/${action}`, registry, input);
  }
  const buyerCall = await connect(buyer.id);
  const otherCall = await connect(other.id);
  const versions = ['1.0.0', '1.1.0', '1.2.0'];
  const selections = [];
  let unlistedPath = '';
  let firstRepo = '';
  let firstDigest = '';
  let firstBlob = Buffer.alloc(0);
  for (const version of versions) {
    const namespace = `releases/${platformId}/${version}`;
    const repo = namespace + '/identity';
    const response = await call(sellerPath + '/uploads', seller.token, { version });
    assert.equal(response.status, 200, await response.clone().text());
    const publisherGrant = MarketplaceArtifactGrantSchema.parse(await response.json());
    assert.equal(publisherGrant.namespace, namespace);
    const blob = Buffer.from(JSON.stringify({ architecture: 'amd64', os: 'linux', version }));
    const digest = 'sha256:' + hex(blob);
    const root = Buffer.from(JSON.stringify({ schemaVersion: 2, mediaType,
      config: { mediaType: configType, size: blob.length, digest }, layers: [],
    }));
    const rootDigest = 'sha256:' + hex(root);
    const image = new URL(config.origin).host + '/' + repo + ':release@' + rootDigest;
    const body = MarketplaceBundlePublicationSchema.parse({
      version, images: [image],
      bundle: { offer: version === '1.2.0' ? 'free' : 'maintenance', inventory: `
variables:
  - name: DATABASE_URL
    kind: reference
    secret: false
    service: keycloak
    database: identity-db
    output: DATABASE_URL
  - name: OIDC_CLIENT_SECRET
    kind: secret
    secret: true
    service: keycloak
    environments: [production]
  - name: UI_BRAND
    kind: value
    secret: false
    service: keycloak
    default: Identity
`, compose: `
name: identity
services:
  keycloak:
    image: ${image}
    expose: ["8080"]
x-platfolio:
  metadata:
    name: identity
    version: "${version}"
    title: Identity service
    summary: Test the gated container delivery path.
    kind: web
    mode: development
  resources:
    database: { name: identity-db, kind: postgres }
  environments:
    production: { enabled: true, branch: main }
    staging: { enabled: true, branch: staging }
    preview: { enabled: false }
` },
    });
    const manifestPath = `/v2/${repo}/manifests/${rootDigest}`;
    const blobPath = `/v2/${repo}/blobs/${digest}`;
    files.set(manifestPath, { content: root, type: mediaType });
    const missing = await call(sellerPath + '/bundles', seller.token, body);
    assert.equal(missing.status, 400, await missing.clone().text());
    files.set(blobPath, { content: blob, type: 'application/octet-stream' });
    assert.equal((await call(sellerPath + '/bundles', other.token, body)).status, 404);
    const invalid = { ...body, bundle: { ...body.bundle, inventory: body.bundle.inventory.replace('database: identity-db', 'database: missing') } };
    assert.equal((await call(sellerPath + '/bundles', seller.token, invalid)).status, 400);
    const inlineSecret = { ...body, bundle: { ...body.bundle, inventory: body.bundle.inventory.replace('secret: true', 'secret: true\n    default: fixture-forbidden') } };
    assert.equal((await call(sellerPath + '/bundles', seller.token, inlineSecret)).status, 400);
    let publication = body;
    if (version === '1.1.0') {
      const { 'x-platfolio': platform, ...development } = parse(body.bundle.compose);
      development.services.keycloak = { build: { context: '.' }, expose: ['8080'] };
      const deployment = { configuration: stringify({ platform, services: { keycloak: { hosting: { public: true } } } }),
        services: { keycloak: image } };
      const compose = stringify(development);
      const wrongService = { ...body, bundle: { ...body.bundle, compose, deployment: { ...deployment, services: { worker: image } } } };
      assert.equal((await call(sellerPath + '/bundles', seller.token, wrongService)).status, 400);
      const inlineBuildSecret = { ...body, bundle: { ...body.bundle, deployment,
        compose: compose.replace('context: .', 'context: .\n      args:\n        CLIENT_SECRET: local-fixture-only') } };
      assert.equal((await call(sellerPath + '/bundles', seller.token, inlineBuildSecret)).status, 400);
      publication = { ...body, bundle: { ...body.bundle, deployment,
        compose: compose.replace('context: .', 'context: .\n      args:\n        CLIENT_SECRET: ${CLIENT_SECRET}') } };
    }
    const published = await call(sellerPath + '/bundles', seller.token, publication);
    assert.equal(published.status, 200, await published.clone().text());
    const summary = await published.json() as { platformId: string; version: string; descriptorDigest: string; images: []; bundle?: unknown; source?: unknown };
    assert.deepEqual(summary.images, []);
    assert.equal(summary.bundle, undefined);
    assert.equal(summary.source, undefined);
    selections.push({ platformId, version, descriptorDigest: summary.descriptorDigest });
    const publishedNamespace = await fetch(config.origin + manifestPath, { headers: { authorization: registryAuthorization(publisherGrant) } });
    assert.equal(publishedNamespace.status, 200);
    if (version === '1.0.0') {
      firstRepo = repo;
      firstDigest = rootDigest;
      firstBlob = blob;
      unlistedPath = `/v2/${repo}/blobs/sha256:${hex('unpublished')}`;
      files.set(unlistedPath, { content: Buffer.from('unpublished'), type: 'application/octet-stream' });
    }
  }

  const [first, second, free] = selections;
  assert.ok(first && second && free);
  assert.equal((await call(sellerPath + '/maintenance', other.token, { buyerTeamId: buyer.id, through: '2099-01-01T00:00:00Z' }, 'PUT')).status, 404);
  assert.equal((await (await buyerCall('acquisitions', first)).json() as { error: string }).error, 'artifact-delivery-required');
  assert.equal((await buyerCall('bundle-acquisitions', first)).status, 409);
  assert.equal((await buyerCall('pulls', first)).status, 404);
  assert.equal((await call(sellerPath + '/maintenance', seller.token, { buyerTeamId: buyer.id, through: '2099-01-01T00:00:00Z' }, 'PUT')).status, 204);
  const acquired = MarketplaceAcquisitionReceiptSchema.parse(await (await buyerCall('bundle-acquisitions', first)).json());
  assert.equal(acquired.teamId, buyer.id);
  assert.ok(acquired.release.bundle);
  assert.equal(acquired.release.source, undefined);
  assert.equal((await call(sellerPath + '/maintenance', seller.token, { buyerTeamId: buyer.id, through: '2000-01-01T00:00:00Z' }, 'PUT')).status, 204);
  assert.deepEqual(await (await buyerCall('bundle-acquisitions', first)).json(), acquired);
  assert.equal((await buyerCall('bundle-acquisitions', second)).status, 409);
  assert.equal((await buyerCall('pulls', second)).status, 404);
  assert.equal((await otherCall('pulls', first)).status, 404);
  assert.equal((await otherCall('bundle-acquisitions', free)).status, 200);
  assert.equal((await otherCall('pulls', free)).status, 200);

  const pull = async () => MarketplaceArtifactGrantSchema.parse(await (await buyerCall('pulls', first)).json());
  const installed = await verifyMarketplaceInstall(
    { id: 'inst-gated', teamId: 'private-team', name: 'identity', provider: 'railway' }, acquired,
    async () => { assert.fail('Publisher Git must stay private'); }, undefined, pull,
  );
  const production = installed.plan?.environments.find(({ name }) => name === 'production')?.services[0];
  const staging = installed.plan?.environments.find(({ name }) => name === 'staging')?.services[0];
  assert.equal(production?.digest, firstDigest);
  assert.equal(staging?.digest, firstDigest);
  assert.deepEqual(production?.references, [{ variable: 'DATABASE_URL', database: 'identity-db', output: 'DATABASE_URL' }]);
  assert.deepEqual(staging?.references, production.references);
  assert.deepEqual(production.secrets, [{ name: 'OIDC_CLIENT_SECRET', source: 'preserve' }]);
  assert.deepEqual(staging?.secrets, []);
  assert.deepEqual(staging?.env, [{ name: 'UI_BRAND', literal: 'Identity' }]);
  const ticket = await pull();
  const headers = { authorization: registryAuthorization(ticket) };
  assert.equal((await fetch(`${config.origin}/v2/${firstRepo}/manifests/release`, { headers })).headers.get('content-type'), mediaType);
  assert.equal((await fetch(`${config.origin}${unlistedPath}`, { headers })).status, 404);
  assert.equal((await fetch(`${config.origin}/v2/releases/${platformId}/1.1.0/identity/manifests/release`, { headers })).status, 404);
  const bytes = await fetch(`${config.origin}/v2/${firstRepo}/blobs/sha256:${hex(firstBlob)}`, { headers });
  assert.deepEqual(Buffer.from(await bytes.arrayBuffer()), firstBlob);
  assert.equal((await fetch(`${config.origin}/v2/${firstRepo}/manifests/release`, { method: 'PUT', headers })).status, 404);
  const privateVolume = await mkdtemp(join(tmpdir(), 'platfolio-copy-'));
  t.after(() => rm(privateVolume, { recursive: true, force: true }));
  const copy = customerMarketplaceCopy(privateVolume);
  assert.deepEqual(await copy.status(acquired), { state: 'available' });
  const blobPath = `/v2/${firstRepo}/blobs/sha256:${hex(firstBlob)}`;
  files.set(blobPath, { type: 'application/octet-stream', content: Buffer.alloc(firstBlob.length, 0xff) });
  async function finished() {
    for (let attempt = 0; attempt < 100; attempt++) {
      const status = await copy.status(acquired);
      if (status.state !== 'copying') return status;
      await setTimeout(20);
    }
    assert.fail('The release copy did not settle');
  }
  assert.equal((await copy.start(acquired, pull)).state, 'copying');
  assert.equal((await finished()).state, 'failed');
  assert.deepEqual(await readdir(join(privateVolume, 'marketplace-copies')), []);
  files.set(blobPath, { type: 'application/octet-stream', content: firstBlob });
  assert.equal((await copy.start(acquired, pull)).state, 'copying');
  assert.equal((await copy.start(acquired, pull)).state, 'copying');
  const saved = await finished();
  assert.equal(saved.state, 'saved');
  const copyRoot = join(privateVolume, 'marketplace-copies');
  const [copyName] = await readdir(copyRoot);
  assert.ok(copyName);
  const layout = join(copyRoot, copyName);
  assert.deepEqual(JSON.parse(await readFile(join(layout, 'receipt.json'), 'utf8')), acquired);
  assert.deepEqual(await readFile(join(layout, 'blobs', 'sha256', hex(firstBlob))), firstBlob);
  assert.equal(JSON.parse(await readFile(join(layout, 'index.json'), 'utf8')).manifests[0].digest, firstDigest);
  advanceClock = 16 * 60 * 1000;
  assert.equal((await fetch(`${config.origin}/v2/${firstRepo}/manifests/release`, { headers })).status, 401);
  assert.deepEqual(await customerMarketplaceCopy(privateVolume).start(acquired, async () => {
    assert.fail('A saved copy must remain available without the marketplace');
  }), saved);
});

test('blob reads follow only the signed matching R2 object and drop registry credentials', async () => {
  const hash = 'a'.repeat(64);
  const digest = 'sha256:' + hash;
  const origin = `https://${'b'.repeat(32)}.r2.cloudflarestorage.com`;
  const r2 = { origin, bucket: 'private-releases' };
  const object = `/docker/registry/v2/blobs/sha256/aa/${hash}/data`;
  const signed = '?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=' + 'c'.repeat(64);
  const destination = origin + '/' + r2.bucket + object + signed;
  assert.equal(artifactBlobRedirect(destination, digest, r2)?.href, destination);
  assert.equal(artifactBlobRedirect(origin + '/another-bucket' + object + signed, digest, r2), undefined);
  assert.equal(artifactBlobRedirect(destination, 'sha256:' + 'd'.repeat(64), r2), undefined);
  assert.equal(artifactBlobRedirect(destination.replace('.com/', '.com.example.org/'), digest, r2), undefined);
  const next = await requestArtifactBlob('https://registry.example.org', { repo: 'releases/test/1.0.0/web', tag: 'release', digest },
    digest, { method: 'HEAD', headers: { authorization: 'Basic fixture' } }, async (input, init) => {
      const url = new URL(String(input));
      if (url.hostname === 'registry.example.org') {
        assert.equal(new Headers(init?.headers).get('authorization'), 'Basic fixture');
        return new Response(null, { status: 307, headers: { location: destination } });
      }
      assert.equal(url.href, destination);
      assert.equal(init?.method, 'HEAD');
      assert.equal(init?.redirect, 'error');
      assert.equal(new Headers(init?.headers).get('authorization'), null);
      return new Response(null, { status: 200, headers: { 'content-length': '100' } });
    });
  assert.equal(next.headers.get('content-length'), '100');
});
