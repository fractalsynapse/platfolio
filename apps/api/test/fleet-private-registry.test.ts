import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import type { KernelContext } from '@platfolio/kernel';
import { validateResponse } from '@platfolio/api-contract';
import { readProductContract } from '@platfolio/api-contract/product';
import { MemoryStore } from '../../../packages/contracts/src/memory-store.ts';
import { fleetRegistryProfile, fleetRegistryUser } from '../../../packages/contracts/src/fleet-registry-pull.ts';
import { createServiceRelayKey, openServiceBindingCredential, sealServiceBindingCredential } from '../../../packages/contracts/src/service-relay-crypto.ts';
import { registryTeamNamespace } from '../../../packages/contracts/src/spoke-registry-key.ts';
import { createRegistryGateway } from '../../../packages/deployments/src/artifacts/artifact-gateway.ts';
import { runnerDocumentDigest, runnerRawKey, signFabricAssignment, signFleetTransport, writeFleetRunnerProof,
  type RunnerSchemas as Model } from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import { deploymentReviews, type DeploymentReview } from '../../../packages/deployments/src/deployment-reviews.ts';
import { fleetRecipeFor, reviewFleetAppCandidates } from '../../../integrations/server/src/fleet/app-deployments.ts';
import { bindDelegatedFleetInputs } from '../src/delegated-fleet-inputs.ts';

const document = (name: string) => readFileSync(new URL('../../../docs/' + name + '.yaml', import.meta.url), 'utf8');
const contract = readProductContract({ openapi: document('openapi'), sitemap: document('sitemap'), mcp: document('mcp') });
const origin = 'https://registry.spoke.example.test';
const api = 'https://api.spoke.example.test';
const scope = { installationId: 'spoke', installationRole: 'spoke', teamId: 'app-team' } as const;
const hash = (data: Uint8Array) => 'sha256:' + createHash('sha256').update(data).digest('hex');
const digest = 'sha256:' + '0'.repeat(64);

test('a Compose app with an existing private image saves a browser-readable Server deployment review', async () => {
  const store = new MemoryStore();
  const person = await store.resolvePerson({ issuer: api, subject: 'owner' });
  assert.ok(person.ok);
  const personId = person.value.person.id;
  const team = await store.createTeam({ name: 'app-team' });
  assert.ok(team.ok);
  const teamId = team.value.id;
  const { installationId } = scope;
  assert.ok((await store.putTeamMember({ teamId, personId, role: 'owner' })).ok);
  const appId = randomUUID();
  const imageDigest = hash(Buffer.from('fixture image'));
  const image = new URL(origin).host + '/' + registryTeamNamespace(teamId) + '/projects/starter-web/web:local@' + imageDigest;
  const text = 'services:\n  web:\n    image: ' + image + '\n    expose: [8080]\n';
  const definitionDigest = hash(Buffer.from(text));
  assert.ok(await store.reserveAppDraft({ id: appId, operationId: randomUUID(), teamId, authorId: personId,
    slug: 'starter-web', displayName: 'Starter Web', kind: 'hosted_application', requestDigest: digest, inputDigest: digest,
    createdAt: new Date().toISOString(), compose: { filename: 'compose.yaml', text, digest: definitionDigest } }));
  const environment = 'staging';
  const saved = await store.createAppEnvironment({ actorId: personId, key: randomUUID(), requestHash: digest,
    draft: { teamId, appId, name: environment, revision: '1', mappings: {
      definitionDigest, connectionId: 'server', services: [{ service: 'web', runtime: 'container', exposure: 'https',
        containerPort: 8080, healthPath: '/healthz', inputs: [], volumes: [] }],
    } } });
  assert.equal(saved.status, 'saved');
  const review = deploymentReviews(store, api, installationId, async () => ({
    id: 'server', integrationId: 'server', teamId, status: 'verified', label: 'Server fleet', allowedResources: ['fleet'],
  }), undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, async (_target, plan) => {
    const source = fleetRecipeFor({ ...scope, teamId }, plan);
    assert.ok(source);
    assert.equal(source.services[0]?.image, image);
    const domain = 'fleet.example.test';
    return reviewFleetAppCandidates({ ...source, appIngressDomain: domain, privateRegistryServices: ['web'] }, {
      fleetId: 'fleet', fleetRevision: 2, candidates: [{ runnerId: 'runner', bindingRevision: 1, state: 'eligible' }],
      desiredRelease: { integrationReleaseId: 'release', bundleDigest: digest, nativeDescriptorDigest: digest, proxyDigest: digest,
        version: '0.13.17', protocol: '1.0.0' },
    }, 1, domain, { bundleDigest: digest, profile: fleetRegistryProfile })!;
  });
  const result = await review({ teamId, personId, appId, environment }, { action: 'deploy' }, randomUUID());
  assert.equal(result.status, 201);
  assert.ok('body' in result);
  const stored = await store.readWorkspaceReview(result.body.id, personId);
  const plan = (stored?.document as DeploymentReview | undefined)?.plan;
  assert.ok(plan);
  assert.deepEqual(plan.blockers, []);
  assert.deepEqual(plan.proposed?.images, [{ service: 'web', digest: imageDigest }]);
  assert.equal(plan.serverFabricPlacement?.appExecutionProfile, fleetRegistryProfile);
  for (const [operation, status] of [['planEnvironmentChange', 201], ['getPlan', 200]] as const) {
    const checked = validateResponse(contract.api, operation, status, plan);
    assert.ok(checked.ok, checked.errors.join('\n'));
  }
  assert.equal(validateResponse(contract.api, 'getPlan', 200, { ...plan, action: 'place_new_server_workload' }).ok, false);
  assert.equal(validateResponse(contract.api, 'getPlan', 200, { ...plan, scope: { installationId, teamId } }).ok, false);
});

test('the assigned runner receives only its verified image graph and registry authorization ends with the lease', async t => {
  const repository = registryTeamNamespace(scope.teamId) + '/projects/starter-web/web';
  const config = Buffer.from('{}');
  const configDigest = hash(config);
  const type = 'application/vnd.oci.image.manifest.v1+json';
  const manifest = Buffer.from(JSON.stringify({ schemaVersion: 2, mediaType: type, layers: [],
    config: { digest: configDigest, size: config.length } }));
  const pin = hash(manifest);
  const leaseExpires = new Date(Date.now() + 110_000).toISOString();
  const { privateKey: owner } = generateKeyPairSync('ed25519');
  const { privateKey: runner } = generateKeyPairSync('ed25519');
  const { privateKey: otherRunner } = generateKeyPairSync('ed25519');
  const operationId = randomUUID(), placementId = randomUUID(), assignmentId = randomUUID(), runnerId = randomUUID();
  const grant = { fleet: 'fleet', id: 'grant', revision: 2, ownerKey: runnerRawKey(owner) };
  const recipe: Model['SharedServerFleetAppRecipe'] = { kind: 'app_environment', scope, appId: 'starter-web', environment: 'staging',
    releaseId: 'release', inputs: [], privateRegistryServices: ['web'],
    services: [{ name: 'web', image: new URL(origin).host + '/' + repository + ':tag@' + pin,
      cpuMillis: 500, memoryBytes: 1024, environment: {}, volumes: [] }] };
  const planDigest = runnerDocumentDigest(recipe);
  const lease: Model['ServerFabricAssignment'] = { id: assignmentId, operationId, placementId, runnerId, scope,
    offerId: 'offer', round: 1, bindingRevision: 1, planDigest: digest, servicePlanDigest: planDigest,
    pin: { kind: 'source', sourceCommit: '1'.repeat(40), composeDigest: digest, digest: pin },
    subject: { kind: 'app_environment', appId: recipe.appId, environment: recipe.environment, releaseId: recipe.releaseId },
    resources: { cpuMillis: 500, memoryBytes: 1024, storageBytes: 1024 }, mode: 'execute', expiresAt: leaseExpires };
  const claims: Model['DelegatedServerFleetInputAuthorityClaims'] = { fleetId: grant.fleet, delegationId: grant.id,
    delegationRevision: grant.revision, consumer: scope, audience: api, operationId, placementId, assignmentId, runnerId,
    runnerPublicKey: runnerRawKey(runner), bindingRevision: 1, servicePlanDigest: planDigest, expiresAt: leaseExpires };
  const store = new MemoryStore();
  await store.serverRunners.change(scope.installationId, scope.teamId, undefined, () => ({ result: true, document: {}, codeDigests: [] }));
  const context = { store: { ...store, serverRunners: store.serverRunners, runtimeIntegrations: {
    release: async () => ({ evidence: { manifest: { platfolioIntegration: { productContribution: {
      operationIds: ['resolveSharedServerFleetInputs'],
    } } } } }),
  } } } as unknown as KernelContext;
  let revision = 1, active = true, revoked = false, observedExpiry = leaseExpires;
  const runtime = {
    use: async (_scope: unknown, _name: unknown, _process: unknown, _capability: unknown,
      use: (_binding: unknown, pin: { bundleDigest: string; releaseId: string; revision: number }) => Promise<unknown>) =>
      use({}, { bundleDigest: digest, releaseId: 'release', revision }),
  } as unknown as Parameters<typeof bindDelegatedFleetInputs>[2];
  const delegated = {
    grants: () => revoked ? [] : [grant],
    approvedRecipe: async () => ({ recipe, review: { plan: { digest,
      serverFabricPlacement: { fabricId: grant.fleet, integrationDigest: pin, consumerIntegrationDigest: digest,
        appExecutionProfile: fleetRegistryProfile, servicePlanDigest: planDigest } },
    appIntegrations: { server: { vaultRevision: '1:0' } } } }),
    workload: async () => ({ operationId, placement: { placementId }, ...(active ? { inputLease: {
      assignmentId, runnerId, servicePlanDigest: planDigest, bindingRevision: 1, expiresAt: observedExpiry,
    } } : {}) }),
    verifyRegistry: async (images: string[]) => images.length === 1 && images[0] === recipe.services[0]!.image ? origin : undefined,
  } as unknown as Parameters<typeof bindDelegatedFleetInputs>[6];
  const broker = bindDelegatedFleetInputs(contract, context, runtime, scope.installationId, scope.teamId, api, delegated,
    async (assignment, _recipe, input) => ({
      operationId, placementId, expiresAt: assignment.expiresAt, servicePlanDigest: planDigest,
      sealedInputs: await sealServiceBindingCredential({ id: assignmentId, algorithm: 'x25519-sealed-box-v1',
        publicKey: input.ephemeralPublicKey }, { values: {} }),
    }));
  const recipient = await createServiceRelayKey();
  const input = { inputRefs: [], privateRegistryServices: ['web'], ephemeralPublicKey: recipient.public.publicKey, servicePlanDigest: planDigest };
  const requestKey = randomUUID();
  const path = '/input-fixture';
  async function resolve(candidate = input, key = runner, signerClaims = claims, keyId = requestKey) {
    const body = JSON.stringify(candidate);
    return broker.resolve({ fleetId: grant.fleet, runnerId, placementId, path, body, requestKey: keyId,
      authority: signFleetTransport('inputs', signerClaims, owner), signedLease: signFabricAssignment(lease, owner),
      token: writeFleetRunnerProof({ method: 'POST', path, body, requestKey: keyId },
        { fleetId: grant.fleet, runnerId, bindingRevision: 1 }, api, key, Date.now()), input: candidate });
  }
  assert.equal((await resolve(input, otherRunner)).status, 403);
  assert.equal((await resolve(input, runner, { ...claims, consumer: { ...scope, teamId: 'another-team' } })).status, 403);
  assert.equal((await resolve({ ...input, privateRegistryServices: ['worker'] })).status, 412);
  const issued = await resolve();
  assert.equal(issued.status, 200);
  const envelope = await issued.json() as Model['SharedServerFleetInputEnvelope'];
  assert.ok(envelope.sealedRegistryPulls);
  assert.deepEqual(await (await resolve()).json(), envelope);
  assert.equal(await openServiceBindingCredential(envelope.sealedRegistryPulls, await createServiceRelayKey()), undefined);
  const credential = await openServiceBindingCredential(envelope.sealedRegistryPulls, recipient) as { credential: string };
  assert.ok(credential.credential);
  assert.ok(!JSON.stringify(await store.serverRunners.read(scope.installationId, scope.teamId)).includes(credential.credential));

  async function listen(server: ReturnType<typeof createServer>) {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => { server.closeAllConnections(); server.close(); });
    return 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  }
  const backend = await listen(createServer((req, res) => {
    const body = req.url === '/v2/' + repository + '/manifests/' + pin ? manifest :
      req.url === '/v2/' + repository + '/blobs/' + configDigest ? config : undefined;
    if (!body) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': type, 'content-length': body.length }).end(body);
  }));
  const auth = 'Basic ' + Buffer.from(fleetRegistryUser + ':' + credential.credential).toString('base64');
  const gateway = await listen(createRegistryGateway({ origin, backend }, async authorization => {
    const images = authorization === auth && await broker.authorizeRegistry(credential.credential);
    if (images) return { operation: 'fleet-pull', images };
  }));
  const read = async (path: string, method = 'GET') => {
    const result = await fetch(gateway + path, { method, headers: { authorization: auth } });
    await result.body?.cancel();
    return result.status;
  };
  const prefix = '/v2/' + repository;
  assert.equal(await read(prefix + '/manifests/' + pin), 200);
  assert.equal(await read(prefix + '/blobs/' + configDigest, 'HEAD'), 200);
  assert.equal(await read(prefix + '/manifests/tag'), 404);
  assert.equal(await read(prefix + '/manifests/' + digest), 404);
  assert.equal(await read(prefix + '/blobs/' + digest), 404);
  assert.equal(await read(prefix + '/manifests/' + pin, 'PUT'), 404);
  assert.equal(await read(prefix.replace('/web', '/worker') + '/manifests/' + pin), 404);
  revision++;
  assert.equal(await read(prefix + '/manifests/' + pin), 401);
  revision--;
  observedExpiry = new Date(Date.now() - 1000).toISOString();
  assert.equal(await read(prefix + '/manifests/' + pin), 401);
  observedExpiry = leaseExpires;
  active = false;
  assert.equal(await read(prefix + '/manifests/' + pin), 401);
  active = true;
  revoked = true;
  assert.equal(await read(prefix + '/manifests/' + pin), 401);
});
