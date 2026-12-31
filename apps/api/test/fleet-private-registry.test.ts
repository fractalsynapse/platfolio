import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import type { KernelContext } from '@platfolio/kernel';
import { validateResponse } from '@platfolio/api-contract';
import { readProductContract } from '@platfolio/api-contract/product';
import { MemoryStore } from '../../../packages/contracts/src/memory-store.ts';
import { samplePlan } from '../../../packages/contracts/src/conformance.ts';
import { fleetRegistryProfile, fleetRegistryUser } from '../../../packages/contracts/src/fleet-registry-pull.ts';
import { fleetPostgresImage } from '../../../packages/contracts/src/fleet-postgres.ts';
import { createServiceRelayKey, openServiceBindingCredential, sealServiceBindingCredential } from '../../../packages/contracts/src/service-relay-crypto.ts';
import { registryTeamNamespace } from '../../../packages/contracts/src/spoke-registry-key.ts';
import { createRegistryGateway } from '../../../packages/deployments/src/artifacts/artifact-gateway.ts';
import { runnerDocumentDigest, runnerRawKey, signFabricAssignment, signFleetTransport, writeFleetRunnerProof,
  type RunnerSchemas as Model } from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import { deploymentExecution } from '../../../packages/deployments/src/deployment-execution.ts';
import { appEnvironments } from '../../../packages/deployments/src/app-environments.ts';
import { acquiredDeployment } from '../../../packages/deployments/src/acquired-release.ts';
import { releasePublications } from '../../../packages/deployments/src/release-publications.ts';
import { deploymentReviews, type DeploymentReview } from '../../../packages/deployments/src/deployment-reviews.ts';
import { fleetRecipeFor, reviewFleetAppCandidates } from '../../../integrations/server/src/fleet/app-deployments.ts';
import { bindDelegatedFleetInputs } from '../src/delegated-fleet-inputs.ts';
import { createDelegatedFleetApps } from '../src/delegated-fleet-apps.ts';
import { fixtureOciAcquisition } from './fixtures/oci-acquisition.ts';

const document = (name: string) => readFileSync(new URL('../../../design/' + name + '.yaml', import.meta.url), 'utf8');
const contract = readProductContract({ openapi: document('openapi'), sitemap: document('sitemap'), mcp: document('mcp') });
const origin = 'https://registry.spoke.example.test';
const api = 'https://api.spoke.example.test';
const scope = { installationId: 'spoke', installationRole: 'spoke', teamId: 'app-team' } as const;
const hash = (data: Uint8Array) => 'sha256:' + createHash('sha256').update(data).digest('hex');
const digest = 'sha256:' + '0'.repeat(64);

test('an acquired Server release reviews and reconstructs its exact scoped buyer image and managed PostgreSQL', async () => {
  const store = new MemoryStore();
  const person = await store.resolvePerson({ issuer: api, subject: 'owner' });
  assert.ok(person.ok);
  const personId = person.value.person.id;
  const { teamId } = scope;
  assert.ok((await store.seedInstallationTeam({ id: teamId, personId, name: 'fleet-buyer', displayName: 'Fleet buyer' })).ok);
  const upstream = 'docker.io/platfolio-fixtures/identity:1.0.0@' + digest;
  const buyerImage = new URL(origin).host + '/' + registryTeamNamespace(teamId) + '/upstream/release/identity:verified@' + digest;
  const record = fixtureOciAcquisition({ image: upstream });
  const { receipt } = record;
  const reservation = { teamId, personId, requestDigest: digest, releaseId: receipt.releaseId };
  assert.equal((await store.reserveSpokeAcquisition(reservation)).status, 'pending');
  assert.equal((await store.saveSpokeAcquisition(reservation, record)).status, 'saved');

  const plan = samplePlan({ provider: 'server', teamId, instanceId: randomUUID() });
  const environment = plan.environments[0]!;
  const service = environment.services[0]!;
  plan.environments = [{ ...environment, buckets: [], services: [{ ...service, image: upstream, digest, replicas: 1,
    references: [{ database: environment.databases[0]!.name, variable: 'DATABASE_URL', output: 'DATABASE_URL' }] }] }];
  const target = { id: plan.instanceId, name: 'identity', teamId, workspaceId: 'fleet', provider: 'server' } as const;
  assert.ok(receipt.pin.kind === 'release');
  const { recipeDigest } = receipt.pin;
  assert.ok(await store.reserveAppDraft({ id: target.id, operationId: randomUUID(), teamId, authorId: personId,
    slug: target.name, displayName: 'Fixture identity', kind: 'hosted_application', requestDigest: digest, inputDigest: digest,
    createdAt: receipt.acquiredAt, acquisition: { receiptId: receipt.id, releaseId: receipt.releaseId, recipeDigest } }));
  const settings = await store.createAppEnvironment({ actorId: personId, key: randomUUID(), requestHash: digest,
    draft: { teamId, appId: target.id, name: 'production', revision: '1', mappings: { definitionDigest: recipeDigest,
      connectionId: 'server', services: [{ service: service.name, runtime: 'container', exposure: 'https', volumes: [], inputs: [] }],
    } } });
  assert.equal(settings.status, 'saved');
  const domain = 'fleet.example.test';
  const { privateKey } = generateKeyPairSync('ed25519');
  const grant = { fleet: 'fleet', id: 'delegation', revision: 1, ownerKey: runnerRawKey(privateKey), relay: 'relay' };
  const consumerDigest = hash(Buffer.from('consumer'));
  let retained = buyerImage;
  let verified = false;
  const delegated = createDelegatedFleetApps(contract, { store } as unknown as KernelContext, scope, api, privateKey,
    async ({ path }) => path.endsWith('/capacity') ? { status: 200, body: { relay: grant.relay, result: {
      fleetId: grant.fleet, fleetRevision: 3, delegationRevision: grant.revision, managedPostgres: true,
      appExecutionProfiles: [fleetRegistryProfile], appIngressDomain: domain,
      desiredRelease: { integrationReleaseId: 'server-release', version: '0.13.19', protocol: '1', bundleDigest: digest,
        nativeDescriptorDigest: digest, proxyDigest: digest },
      candidates: [{ runnerId: 'runner', bindingRevision: 1, state: 'eligible' }],
    } } } : { status: 404 }, async (images) => {
      if (images.length) {
        assert.deepEqual(images, [buyerImage]);
        verified = true;
      }
      return origin;
    }, async (acquisition) => {
      assert.deepEqual(acquisition, record.acquisition);
      return { state: 'ready', registry: origin, verifiedAt: receipt.acquiredAt, images: [{ published: upstream, retained }] };
    });
  assert.equal(await delegated.review(grant, target, plan, consumerDigest, 1), undefined);
  retained = buyerImage.replace(registryTeamNamespace(teamId), registryTeamNamespace('foreign-team'));
  const rejected = await delegated.review(grant, target, plan, consumerDigest, 1, receipt.id);
  assert.ok(rejected && 'blocker' in rejected);
  assert.equal(rejected.blocker.code, 'precondition_failed');
  assert.equal(verified, false);
  retained = buyerImage;
  const selected = await delegated.review(grant, target, plan, consumerDigest, 1, receipt.id);
  assert.ok(selected && 'placement' in selected && verified);
  const { placement, evidence } = selected;
  assert.equal(placement.appExecutionProfile, fleetRegistryProfile);
  assert.equal(placement.consumerIntegrationDigest, consumerDigest);

  const id = randomUUID();
  const approvalId = randomUUID();
  const createdAt = new Date().toISOString();
  const source = acquiredDeployment(record)?.source;
  assert.ok(source);
  const review: DeploymentReview = { kind: 'deployment', mappingRevision: settings.draft.revision, providerPlan: plan, providerTarget: grant.fleet,
    artifactReceiptId: receipt.id, appIntegrations: evidence, plan: { id, digest, scope: {
      installationId: scope.installationId, teamId, appId: target.id, environment: environment.name,
    }, action: 'deploy', approval: 'human', blockers: [], changes: [], proposed: source,
    expiresAt: new Date(Date.now() + 60_000).toISOString(), serverFabricPlacement: placement } };
  assert.ok(await store.reserveWorkspaceReview({ id, teamId, actorId: personId, requestKey: randomUUID(), intentDigest: digest,
    digest, expiresAt: review.plan.expiresAt, document: review }));
  assert.ok(await store.approveWorkspaceReview(id, personId, digest, approvalId, createdAt));
  const deployment = await store.reserveAppDeployment({ teamId, appId: target.id, environment: environment.name, id,
    actorId: personId, approvalId, mappingRevision: settings.draft.revision, action: 'deploy', createdAt });
  assert.ok(deployment);
  assert.ok(await store.writeAppDeployment({ ...deployment, state: 'applying', revision: deployment.revision + 1 }));
  const approved = await delegated.approvedRecipe(id);
  assert.ok(approved);
  assert.deepEqual(approved.recipe.services.map(({ image }) => image), [buyerImage, fleetPostgresImage]);
  assert.deepEqual(approved.recipe.privateRegistryServices, [service.name]);
  assert.equal(runnerDocumentDigest(approved.recipe), placement.servicePlanDigest);
  retained = buyerImage.replace('/release/', '/other-release/');
  assert.equal(await delegated.approvedRecipe(id), undefined);
});

test('a Compose app with an existing private image updates the existing staging placement through native review and apply', async t => {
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
  const app = await store.reserveAppDraft({ id: appId, operationId: randomUUID(), teamId, authorId: personId,
    slug: 'starter-web', displayName: 'Starter Web', kind: 'hosted_application', requestDigest: digest, inputDigest: digest,
    createdAt: new Date().toISOString(), compose: { filename: 'compose.yaml', text, digest: definitionDigest } });
  assert.ok(app);
  const environment = 'staging';
  const saved = await store.createAppEnvironment({ actorId: personId, key: randomUUID(), requestHash: digest,
    draft: { teamId, appId, name: environment, revision: '1', mappings: {
      definitionDigest, connectionId: 'server', services: [{ service: 'web', runtime: 'container', exposure: 'https',
        containerPort: 8080, healthPath: '/healthz', inputs: [], volumes: [] }],
    } } });
  assert.equal(saved.status, 'saved');
  const readConnection = async () => ({
    id: 'server', integrationId: 'server', teamId, status: 'verified' as const, label: 'Server fleet', allowedResources: ['fleet'],
  });
  let expectedImage = image;
  const review = deploymentReviews(store, api, installationId, readConnection, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, async (_target, plan) => {
    const source = fleetRecipeFor({ ...scope, teamId }, plan);
    assert.ok(source);
    assert.equal(source.services[0]?.image, expectedImage);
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

  const address = { teamId, personId, appId, environment };
  const initialApproval = randomUUID();
  const createdAt = new Date(Date.now() - 1000).toISOString();
  assert.ok(await store.approveWorkspaceReview(plan.id, personId, plan.digest, initialApproval, createdAt));
  const initial = await store.reserveAppDeployment({ teamId, appId, environment, id: plan.id, actorId: personId,
    approvalId: initialApproval, mappingRevision: saved.draft.revision, action: 'deploy', createdAt });
  assert.ok(initial);
  assert.ok(await store.writeAppDeployment({ ...initial, revision: 1, state: 'succeeded', projectId: 'fleet-placement',
    observed: [{ service: 'web', digest: imageDigest, deploymentId: 'first-web' }] }));

  const nextDigest = hash(Buffer.from('second fixture image'));
  expectedImage = image.replace(imageDigest, nextDigest);
  const nextText = text.replace(image, expectedImage);
  const nextDefinition = hash(Buffer.from(nextText));
  assert.ok(await store.reviseAppDraft({ ...app, operationId: randomUUID(), requestDigest: nextDefinition,
    inputDigest: nextDefinition, compose: { filename: 'compose.yaml', text: nextText, digest: nextDefinition } }, app.operationId));
  const settings = await store.writeAppEnvironment({ actorId: personId, key: randomUUID(), requestHash: nextDefinition,
    previousRevision: saved.draft.revision, draft: { ...saved.draft, mappings: { ...saved.draft.mappings, definitionDigest: nextDefinition } } });
  assert.equal(settings.status, 'saved');

  const previous = plan.proposed;
  assert.ok(previous);
  const preview = (expectedAppliedDigest: string) => review(address, { action: 'deploy', expectedAppliedDigest }, randomUUID());
  assert.equal((await preview(digest)).status, 412);
  const update = await preview(previous.digest);
  assert.equal(update.status, 201);
  assert.ok('body' in update);
  assert.deepEqual(update.body.blockers, []);
  assert.deepEqual(update.body.expected, previous);
  assert.deepEqual(update.body.proposed?.images, [{ service: 'web', digest: nextDigest }]);
  const reviewed = await store.readWorkspaceReview(update.body.id, personId);
  assert.ok(reviewed);
  const updateReview = reviewed.document as DeploymentReview;
  assert.equal(updateReview.previousDeploymentId, plan.id);
  const approval = randomUUID();
  const accepted = await store.approveWorkspaceReview(reviewed.id, personId, update.body.digest, approval, new Date().toISOString());
  assert.ok(accepted);
  let observedPredecessor: string | undefined;
  let vaultAccess = false;
  let reportReady = false;
  let removalId: string | undefined;
  let removalSubmissions = 0;
  let absenceVerified = false;
  const unavailable = async () => undefined;
  const execution = deploymentExecution(store, api, teamId, readConnection, {
    checkVolumes: async () => false, apply: unavailable, rollback: unavailable, restore: unavailable,
    stage: unavailable, stageBuild: unavailable, promote: unavailable, observe: unavailable, redeploy: unavailable,
    async checkFleetVault() {
      return vaultAccess ? undefined : { code: 'provider_authorization_required', message: 'Verify Vault access first.' };
    },
    async reviewServerRemoval(_target, _plan, applied) {
      const { serverFabricPlacement } = applied.plan;
      assert.ok(serverFabricPlacement);
      const { appExecutionProfile: _profile, ...placement } = serverFabricPlacement;
      return placement;
    },
    async serverApp(mode, target) {
      if (mode === 'remove') {
        assert.equal(target.serverOperation?.previous, update.body.serverFabricPlacement?.servicePlanDigest);
        assert.equal(target.serverOperation?.id, removalId);
        removalSubmissions++;
        return 'pending';
      }
      if (mode === 'observe' && removalId && target.serverOperation?.id === removalId) return absenceVerified ? 'removed' : 'pending';
      if (mode === 'apply') observedPredecessor = target.serverOperation?.previous;
      if (!reportReady) return 'pending';
      return {
        instanceId: appId, projectExternalId: 'fleet-placement', capturedAt: new Date().toISOString(), ceilings: [],
        services: [{ name: 'web', environment, externalId: 'web-container', status: 'live', deploymentId: 'second-web',
          deployedDigest: nextDigest, image: expectedImage, numReplicas: 1 }],
        domains: [{ host: updateReview.appIntegrations!.server!.ingress!.hostname, targetService: 'web',
          environment, dnsStatus: 'verified', certificateStatus: 'issued' }],
      };
    },
  });
  t.after(() => execution.close());
  assert.deepEqual(await execution.apply(updateReview, accepted, approval), { status: 412, reason: 'Verify Vault access first.' });
  assert.equal(await store.readAppDeployment(update.body.id), undefined);
  assert.equal(observedPredecessor, undefined);
  vaultAccess = true;
  const resultUpdate = await execution.apply(updateReview, accepted, approval);
  assert.equal(resultUpdate.status, 202);
  for (let attempt = 0; attempt < 50 && !observedPredecessor; attempt++) await delay(10);
  assert.equal(observedPredecessor, plan.serverFabricPlacement?.servicePlanDigest);
  assert.equal((await store.readAppDeployment(update.body.id))?.state, 'applying');
  assert.equal((await store.latestAppDeployment(address))?.id, plan.id);

  let registryRead = false;
  const publications = releasePublications(store, api, installationId, {
    hubRegistry: 'registry.hub.example.test',
    async verifyPrivateImages(references) {
      assert.deepEqual(references, [expectedImage]);
      registryRead = true;
      return origin;
    },
    async submit() { return assert.fail('A draft and plan must not upload an image'); },
  });
  const listing = await publications.writeListing(address, {
    slug: app.slug, title: app.displayName, kind: 'hosted_application', summary: 'Fleet fixture',
  }, randomUUID());
  assert.ok('body' in listing);
  const publicationInput = { listingId: listing.body.id, deploymentId: update.body.id, version: '0.1.1-staging.4',
    delivery: 'hub_registry', visibility: 'unlisted', offer: 'maintenance' } as const;
  assert.equal((await publications.createDraft(address, publicationInput, randomUUID())).status, 422);
  reportReady = true;
  for (let attempt = 0; attempt < 100 && (await store.latestAppDeployment(address))?.id !== update.body.id; attempt++) await delay(20);
  const deployed = await execution.deployment({ ...address, id: update.body.id });
  assert.equal(deployed?.deployment.state, 'succeeded');
  assert.equal(deployed?.deployment.publicationVersionRequired, true);
  assert.ok(validateResponse(contract.api, 'getDeployment', 200, deployed?.deployment).ok);
  const { version: _version, ...unversioned } = publicationInput;
  assert.equal((await publications.createDraft(address, unversioned, randomUUID())).status, 422);
  assert.equal((await publications.createDraft(address, { ...publicationInput, delivery: 'public_upstream' }, randomUUID())).status, 422);
  const draft = await publications.createDraft(address, publicationInput, randomUUID());
  assert.equal(draft.status, 201);
  assert.ok('body' in draft && registryRead);
  const publication = await publications.plan(address, { draftReleaseId: draft.body.id, expectedPinDigest: draft.body.pin.digest }, randomUUID());
  assert.ok('body' in publication);
  assert.equal(publication.body.publication?.version, publicationInput.version);
  assert.equal(publication.body.publication?.offer, 'maintenance');
  assert.deepEqual(publication.body.publication?.images?.map(({ digest }) => digest), [nextDigest]);
  assert.doesNotMatch(JSON.stringify(publication.body.publication), /registry\.spoke\.example\.test/);

  const planRemoval = deploymentReviews(store, api, installationId, readConnection,
    undefined, undefined, undefined, undefined, undefined, undefined, execution.previewRetainedLifecycle);
  const removal = await planRemoval(address, { action: 'remove' }, randomUUID());
  assert.ok('body' in removal);
  assert.deepEqual(removal.body.blockers, []);
  assert.ok(removal.body.serverFabricPlacement);
  assert.match(removal.body.changes.join(' '), /Remove hostname/);
  for (const [operation, status] of [['planEnvironmentChange', 201], ['getPlan', 200]] as const) {
    const checked = validateResponse(contract.api, operation, status, removal.body);
    assert.ok(checked.ok, checked.errors.join('\n'));
  }
  const placement = removal.body.serverFabricPlacement;
  assert.equal(validateResponse(contract.api, 'getPlan', 200, {
    ...removal.body, serverFabricPlacement: { ...placement, subject: { kind: 'workspace', operation: 'launch' } },
  }).ok, false);
  removalId = removal.body.id;
  assert.equal(removalSubmissions, 0);
  const removalApproval = randomUUID();
  const approvedRemoval = await store.approveWorkspaceReview(removalId, personId, removal.body.digest, removalApproval, new Date().toISOString());
  assert.ok(approvedRemoval);
  vaultAccess = false;
  const applyRemoval = () => execution.apply(approvedRemoval.document as DeploymentReview, approvedRemoval, removalApproval);
  assert.equal((await applyRemoval()).status, 202);
  assert.equal((await applyRemoval()).status, 202);
  for (let attempt = 0; attempt < 50 && !removalSubmissions; attempt++) await delay(20);
  assert.equal(removalSubmissions, 1);
  assert.equal((await store.readAppDeployment(removalId))?.state, 'applying');
  assert.equal((await store.latestAppDeployment(address))?.id, update.body.id);
  absenceVerified = true;
  for (let attempt = 0; attempt < 100 && (await store.latestAppDeployment(address))?.id !== removalId; attempt++) await delay(20);
  const removed = await store.latestAppDeployment(address);
  assert.equal(removed?.id, removalId);
  assert.equal(removed?.state, 'succeeded');
  assert.equal(removalSubmissions, 1);
  const retired = await appEnvironments(store, unavailable, async () => true).read(address);
  assert.equal(retired?.evidence[0]?.source, 'provider');
  assert.equal(retired?.evidence[0]?.reference, 'Server Fleet removal verified');
  assert.equal(retired?.evidence[0]?.link?.rel, 'environment-removal');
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
