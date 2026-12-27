import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { readProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { createIdentityFixture, defaultIdentityConfig, MarketplaceAcquisitionReceiptSchema, MarketplaceArtifactGrantSchema, type Store } from '@platfolio/contracts';
import { projectRelease } from '@platfolio/catalog';
import { createKernel, disposeKernel } from '@platfolio/kernel';
import { marketplaceCredentialDigest, marketplaceEnrollmentPlacement, spokeMarketplaceEnrollment } from '@platfolio/workspaces/marketplace-enrollment';
import { approvedArtifactNamespace, marketplacePublicationDigest as digest } from '../../../packages/contracts/src/marketplace-publication.ts';
import { registryBuildNamespace, registryTeamNamespace } from '../../../packages/contracts/src/spoke-registry-key.ts';
import { installRecipeDigest } from '../../../packages/manifest/src/install-recipe.ts';
import { createArtifactGateway, createRegistryGateway } from '../../../packages/deployments/src/artifacts/artifact-gateway.ts';
import { copyImage, verifyCustomerCopy } from '../../../packages/deployments/src/artifacts/artifact-transfer.ts';
import { registryAuthorization } from '../../../packages/deployments/src/artifacts/marketplace-artifacts.ts';
import { buildCapabilities } from '../../control-plane/src/capabilities.ts';
import { customerMarketplaceConnection } from '../../../packages/deployments/src/hosting/customer-marketplace-connection.ts';
import { customerRegistryUpstream } from '../../../packages/deployments/src/artifacts/customer-registry-upstream.ts';
import { checkPublicSourceImage, retainSourceImage } from '../../../packages/deployments/src/artifacts/customer-source-images.ts';
import { customerPublicationImages } from '../../../packages/deployments/src/artifacts/customer-publication-images.ts';
import { customerMarketplaceRetention } from '../../../packages/deployments/src/artifacts/customer-marketplace-retention.ts';
import { marketplaceRetainedUpstreamRepository } from '../../../packages/deployments/src/artifacts/customer-marketplace-copy.ts';
import { bindMarketplaceAcquisitionBridge } from '../src/marketplace-acquisition-bridge.ts';
import { bindMarketplacePublicationBridge } from '../src/marketplace-publication-bridge.ts';

type Model = components['schemas'];
const source = process.env.OCI_TEST_SOURCE;
const artifactBackend = process.env.OCI_TEST_HUB;
const buyerBackend = process.env.OCI_TEST_BUYER;
const privateBackend = process.env.OCI_TEST_UPSTREAM_BACKEND;
const image = process.env.OCI_TEST_IMAGE;
const external = process.env.OCI_TEST_PUBLIC;
const [publicRepo, publicImage] = external?.split('@') ?? [];
const version = external ? 'starter-web/v1.0.0-rc.3' : 'v1.0.0-rc.2';
const delivery = external ? 'mixed' as const : 'hub_registry' as const;
const slug = 'starter-web';
const publisherTeam = 'publisher-fixture';

async function origin(t: TestContext, server: Server) {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
}

async function collectPrivateSource(t: TestContext, backend: string, publisherRegistry: string, pin: string) {
  const repository = registryBuildNamespace('upstream-fixture', slug) + '/web';
  const namespace = registryBuildNamespace('upstream-fixture', slug);
  const username = 'platfolio';
  const password = randomBytes(32).toString('base64url');
  const originName = 'https://private-registry.example.test';
  const credentials = { origin: originName, repository, digest: pin, username, password };
  const authorization = registryAuthorization({ username, password });
  const privateGateway = { origin: '', backend };
  const gateway = createRegistryGateway(privateGateway, (provided) => provided === authorization
    ? { operation: 'pull', namespace, images: [{ repo: repository, tag: 'release', digest: pin }] } : undefined);
  privateGateway.origin = await origin(t, gateway);

  let value: object | undefined;
  let version = 0;
  const upstream = customerRegistryUpstream({
    open(envelope) {
      assert.equal(envelope, 'fixture-encrypted-credential');
      return JSON.stringify(credentials);
    },
    async read<T>() { return { version, grant: value as T | undefined }; },
    async write(document, expectedVersion) {
      assert.equal(expectedVersion, version);
      value = document;
      version += 1;
    },
  }, () => async (input, init) => {
    // Map the logical HTTPS origin to a disposable localhost registry in this test.
    const url = new URL(String(input));
    assert.equal(url.origin, originName);
    assert.equal(new Headers(init?.headers).get('authorization'), authorization);
    return fetch(new URL(url.pathname + url.search, privateGateway.origin), init);
  });

  const path = '/v2/' + repository + '/manifests/' + pin;
  assert.equal((await fetch(privateGateway.origin + path, { method: 'HEAD' })).status, 401);
  const attached = await upstream.attach({ origin: originName, repository, digest: pin, encryptedHandoff: 'fixture-encrypted-credential' });
  assert.equal('password' in attached || 'username' in attached, false);
  const reference = new URL(originName).host + '/' + repository + '@' + pin;
  assert.equal(await checkPublicSourceImage(reference), false);
  assert.equal(await upstream.pullImage({ origin: originName, repo: repository, digest: 'sha256:' + '1'.repeat(64) }), undefined);
  const retained = await retainSourceImage(publisherTeam, slug, 'web', reference, { origin: publisherRegistry },
    new URL(publisherRegistry), upstream.pullImage);
  assert.equal(retained?.artifact.digest, pin);
  assert.equal(retained?.upstream, reference);
  // The publication and buyer copy below must succeed with the upstream gateway offline.
  gateway.closeAllConnections();
  await new Promise<void>((resolve, reject) => gateway.close((error) => error ? reject(error) : resolve()));
  return { originName, password };
}

async function enrolled(store: Pick<Store, 'resolvePerson' | 'seedInstallationTeam' | 'issueMarketplaceEnrollment' | 'redeemMarketplaceEnrollment'>, hub: string, secret: string, team: string) {
  const user = await store.resolvePerson({ issuer: hub, subject: team });
  assert.ok(user.ok);
  const actorId = user.value.person.id;
  assert.ok((await store.seedInstallationTeam({ id: team, name: team, personId: actorId })).ok);
  const spokeId = randomUUID();
  const installation = spokeMarketplaceEnrollment(marketplaceEnrollmentPlacement(secret, {
    spokeId, intentId: randomUUID(), hubTeamId: team, hub, actorId,
  }), hub);
  const code = randomUUID();
  assert.ok(await store.issueMarketplaceEnrollment(team, spokeId, code, new Date(Date.now() + 60_000).toISOString()));
  assert.ok(await store.redeemMarketplaceEnrollment(spokeId, code, marketplaceCredentialDigest(installation.credential), new Date().toISOString()));
  return installation;
}

test('reviewed OCI moves from the publisher registry to a receipt-scoped hub and a private buyer registry',
  { skip: !source || !artifactBackend || !buyerBackend || !image }, async (t) => {
    assert.match(image!, /^sha256:[a-f0-9]{64}$/);
    const config = { origin: '', backend: artifactBackend!, key: randomBytes(48).toString('base64url') };
    config.origin = await origin(t, createArtifactGateway(config));
    const fixture = createIdentityFixture();
    const kernel = await createKernel({
      provider: 'fake', identity: defaultIdentityConfig(fixture), identityKeys: [fixture.jwk],
      store: process.env.PLATFOLIO_DB_URL ? { driver: 'postgres', migrate: true, connectionString: process.env.PLATFOLIO_DB_URL } : { driver: 'memory' },
      server: { port: 0 }, extensions: buildCapabilities({
        build: { version: null, commit: '0'.repeat(40), buildTime: new Date(0).toISOString() },
        marketplaceEnabled: true, artifacts: config,
      }),
    });
    const store = kernel.store;
    t.after(async () => { await disposeKernel(kernel); await store.close(); });
    const [openapi, mcp, sitemap] = await Promise.all(['openapi', 'mcp', 'sitemap'].map((file) =>
      readFile(new URL('../../../design/' + file + '.yaml', import.meta.url), 'utf8')));
    const contract = readProductContract({ openapi: openapi!, mcp: mcp!, sitemap: sitemap! });
    const hub = 'https://marketplace.example.test';
    const secret = randomBytes(32).toString('base64url');
    const seller = await enrolled(kernel.store, hub, secret, publisherTeam);
    const buyer = await enrolled(kernel.store, hub, secret, 'buyer-fixture');
    const namespace = approvedArtifactNamespace(slug, version, [{ service: 'web', digest: image! }]);
    const repository = new URL(config.origin).host + '/' + namespace + '/web';
    const compose = `services:
  web:
    image: ${repository}@${image}
    expose: [4000]
    environment: {}
    deploy: {replicas: 1, resources: {limits: {cpus: 1, memory: 512m}}}
    x-platfolio: {public: true, healthPath: /healthz}
${external ? `  helper:
    image: ${external}
    environment: {}
    deploy: {replicas: 1, resources: {limits: {cpus: 1, memory: 512m}}}
    x-platfolio: {public: false}
` : ''}x-platfolio:
  metadata: {name: ${slug}, title: Starter Web, version: ${version}, summary: Fixture app, kind: web, mode: hosted}
`;
    const p: Model['ReleasePublicationProjection'] = {
      listing: { slug, title: 'Starter Web', summary: 'Fixture app', kind: 'hosted_application' }, version,
      visibility: 'unlisted', delivery, images: [{ service: 'web', repository, digest: image!, delivery: 'hub_registry' },
        ...(publicRepo && publicImage ? [{ service: 'helper', repository: publicRepo, digest: publicImage, delivery: 'public_upstream' as const }] : [])],
      recipe: { compose, inputs: [], digest: installRecipeDigest(compose, []) },
    };
    const bridge = bindMarketplacePublicationBridge(contract, kernel.store, secret, hub,
      checkPublicSourceImage, Date.now, config);
    const backendFetch = globalThis.fetch;
    const mounts: number[] = [];
    let finalBlobUploads = 0;
    t.mock.method(globalThis, 'fetch', async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.origin !== artifactBackend || !url.pathname.startsWith('/v2/' + namespace + '/web/blobs/uploads/')) {
        return backendFetch(input, init);
      }
      if (init?.method === 'PUT') finalBlobUploads += 1;
      const mount = init?.method === 'POST' && url.searchParams.has('mount');
      if (mount && !mounts.length) {
        // Exercise a registry that opens an upload session for this blob instead.
        url.search = '';
        input = url;
      }
      const response = await backendFetch(input, init);
      if (mount) mounts.push(response.status);
      return response;
    });
    const draftReleaseId = randomUUID();
    const planId = randomUUID();
    function submit(phase: 'begin' | 'finalize', intakeId?: string, projection = p) {
      const proofBody = { phase, ...(intakeId ? { intakeId } : {}), projection, draftReleaseId, planId,
        digest: digest([seller.spokeId, draftReleaseId, projection]) };
      const key = planId + '-' + phase;
      const proof = seller.releaseSubmissionProof(proofBody, key);
      return bridge.request(new Request(hub + bridge.path, { method: 'POST', headers: {
        'Content-Type': 'application/json', 'Idempotency-Key': key, authorization: 'Bearer ' + proof.grant,
      }, body: JSON.stringify({ ...proofBody, approvalProof: proof.approval }) }));
    }
    const begin = await submit('begin');
    assert.equal(begin.status, 200, begin.ok ? undefined : await begin.text());
    const ticket = await begin.json() as Model['PublicationIntake'];
    assert.equal(ticket.transfer?.registry, config.origin);
    assert.equal((await submit('finalize', ticket.id)).status, 503);
    assert.deepEqual(await kernel.store.readMarketplaceCatalogPublications(), []);
    assert.equal((await submit('begin', undefined, { ...p, images: [{ ...p.images![0]!, repository: 'docker.io/platfolio-fixtures/web' }] })).status, 422);
    const privateSource = privateBackend ? await collectPrivateSource(t, privateBackend, source!, image!) : undefined;
    const upload = customerPublicationImages(publisherTeam, { origin: source! }, config.origin);
    await assert.rejects(upload({ ...ticket, transfer: { ...ticket.transfer!, registry: buyerBackend! } }, p), /configured hub registry/);
    let uploads = 0;
    const requestHub: typeof fetch = async (input, options) => {
      const request = new Request(input, options);
      const url = new URL(request.url);
      assert.equal(url.origin, hub);
      if (url.pathname === bridge.path) {
        if (privateSource) {
          const document = await request.clone().text();
          assert.equal(document.includes(privateSource.originName) || document.includes(privateSource.password), false);
        }
        return bridge.request(request);
      }
      const [record] = await store.readMarketplaceCatalogPublications();
      assert.ok(record);
      const saved = projectRelease(record);
      assert.equal(url.pathname, '/api/v2/platforms/' + saved.listingId + '/releases/' + saved.id);
      return Response.json(saved);
    };
    const client = customerMarketplaceConnection(hub, {
      status: async () => 'ready',
      readMarketplaceGrant: async () => ({ version: 1, grant: { hub, installationId: seller.spokeId, credential: seller.credential, claimed: true } }),
      writeMarketplaceGrant: async () => assert.fail('The enrolled publisher must not be modified'),
    }, requestHub, seller, async (grant, projection) => {
      uploads += 1;
      await upload(grant, projection);
    });
    const intent = { draftReleaseId, planId, digest: digest([seller.spokeId, draftReleaseId, p]), projection: p };
    const result = await client.submitRelease(intent);
    assert.equal(result.status, 200);
    const release = result.body;
    assert.ok(release);
    assert.deepEqual(await client.submitRelease(intent), result);
    assert.equal(uploads, 1, 'saved publication can be read with no second upload');
    assert.equal(mounts[0], 202);
    assert.ok(mounts.slice(1).length && mounts.slice(1).every((status) => status === 201));
    assert.equal(finalBlobUploads, 1, 'only the blob that could not be mounted uploads to the final repository');
    assert.equal(release.delivery, delivery);
    assert.equal(release.version, version);
    assert.equal(release.pin.kind, 'release');
    assert.equal(release.pin.recipeDigest, p.recipe?.digest);
    assert.deepEqual((await (await submit('begin')).json() as Model['PublicationIntake']).transfer, undefined);
    assert.deepEqual(await (await submit('finalize', ticket.id)).json(), release);

    const buy = bindMarketplaceAcquisitionBridge(contract, kernel, secret, hub);
    const acquire = { releaseId: release.id };
    const key = randomUUID();
    const acquired = await buy.request(new Request(hub + buy.path, { method: 'POST', headers: {
      'Content-Type': 'application/json', 'Idempotency-Key': key,
      authorization: 'Bearer ' + buyer.acquisitionProof({ ...acquire, requestKey: key }),
    }, body: JSON.stringify(acquire) }));
    assert.equal(acquired.status, 200, acquired.ok ? undefined : await acquired.text());
    const receipt = await acquired.json() as Model['Receipt'];
    const api = 'http://127.0.0.1:' + kernel.server.address.port;
    function command(endpoint: string, credential: string, body: object) {
      return fetch(api + '/api/v1/marketplace/installations/' + buyer.spokeId + '/' + endpoint, { method: 'POST',
        headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + credential }, body: JSON.stringify(body) });
    }
    const bundle = await command('receipt-artifacts', buyer.credential, { id: receipt.id });
    assert.equal(bundle.status, 200, bundle.ok ? undefined : await bundle.text());
    const artifacts = MarketplaceAcquisitionReceiptSchema.parse(await bundle.json());
    assert.equal(artifacts.release.bundle?.compose, compose);
    assert.deepEqual(artifacts.release.images, [repository + '@' + image, ...(external ? [external] : [])]);
    const { platformId, version: tag, descriptorDigest } = artifacts.release;
    const selection = { platformId, version: tag, descriptorDigest };
    assert.equal((await command('pulls', seller.credential, selection)).status, 404);
    const response = await command('pulls', buyer.credential, selection);
    assert.equal(response.status, 200, response.ok ? undefined : await response.text());
    const grant = MarketplaceArtifactGrantSchema.parse(await response.json());
    const credential = registryAuthorization(grant);
    const path = '/v2/' + namespace + '/web/manifests/' + image;
    assert.equal((await fetch(config.origin + path, { method: 'HEAD' })).status, 401);
    assert.equal((await fetch(config.origin + path.replace('/web/', '/worker/'), { headers: { authorization: credential }, method: 'HEAD' })).status, 404);
    assert.equal((await fetch(config.origin + path, { headers: { authorization: credential }, method: 'HEAD' })).status, 200);
    const disk = await mkdtemp(join(tmpdir(), 'platfolio-oci-buyer-'));
    t.after(() => rm(disk, { recursive: true, force: true }));
    const retained = customerMarketplaceRetention(disk, buyer.hubTeamId, { origin: buyerBackend! });
    await retained.retain(artifacts, async () => grant);
    const saved = await retained.status(artifacts);
    assert.equal(saved.state, 'ready');
    assert.equal(saved.images[0]?.published, repository + '@' + image);
    for (const { published, retained: local } of saved.images) {
      const digest = published.split('@')[1]!;
      await verifyCustomerCopy({ origin: buyerBackend! }, {
        repo: local.slice(local.indexOf('/') + 1, local.indexOf(':sha-')), tag: 'sha-' + digest.slice(7), digest,
      });
    }
    const hubOffline = async () => { throw new Error('Hub unavailable in the local rehearsal'); };
    await retained.retain(artifacts, hubOffline);

    const resumed = customerMarketplaceRetention(join(disk, 'new-worker'), buyer.hubTeamId, { origin: buyerBackend! });
    assert.equal((await resumed.status(artifacts)).state, 'available');
    await resumed.retain(artifacts, hubOffline);
    const reverified = await resumed.status(artifacts);
    assert.equal(reverified.state, 'ready');
    assert.deepEqual(reverified.images, saved.images);

    if (external) {
      const recoveryTeam = 'buyer-recovery-fixture';
      const registry = { origin: buyerBackend! };
      const partial = customerMarketplaceRetention(join(disk, 'partial-copy'), recoveryTeam, registry);
      await assert.rejects(partial.retain(artifacts, hubOffline), /Hub unavailable/);
      assert.equal((await partial.status(artifacts)).state, 'failed');
      const retainedReference = repository + '@' + image;
      const retainedRepo = marketplaceRetainedUpstreamRepository(artifacts.release, retainedReference);
      const tag = 'sha-' + image!.slice(7);
      await copyImage(registry, registry, { repo: registryTeamNamespace(buyer.hubTeamId) + '/' + retainedRepo, tag, digest: image! },
        { repo: registryTeamNamespace(recoveryTeam) + '/' + retainedRepo, tag, digest: image! });
      await partial.retain(artifacts, hubOffline);
      const completed = await partial.status(artifacts);
      assert.equal(completed.state, 'ready');
      assert.deepEqual(completed.images.map(({ published }) => published), [retainedReference, external]);
    }
    assert.deepEqual((await (await fetch(artifactBackend + '/v2/_catalog')).json() as { repositories: string[] }).repositories.sort(),
      [namespace + '/web', 'intake/' + ticket.id.slice(7) + '/web'].sort());
    assert.equal((await fetch(source + '/v2/' + registryBuildNamespace(publisherTeam, slug) + '/web/manifests/' + image,
      { method: 'HEAD' })).status, 200);
  });
