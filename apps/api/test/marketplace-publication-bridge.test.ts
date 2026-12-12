import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { readProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { MemoryStore, PostgresStore } from '@platfolio/contracts';
import { marketplacePublicationDigest as digest } from '../../../packages/contracts/src/marketplace-publication.ts';
import { applyMigrations, dropSchema } from '../../../packages/contracts/src/migrations.ts';
import { buildPlan, marketplaceBundleManifest } from '../../../packages/manifest/src/index.ts';
import { installRecipeDigest } from '../../../packages/manifest/src/install-recipe.ts';
import {
  marketplaceCredentialDigest, marketplaceEnrollmentPlacement, spokeMarketplaceEnrollment,
} from '@platfolio/workspaces/marketplace-enrollment';
import { bindMarketplacePublicationBridge } from '../src/marketplace-publication-bridge.ts';

const origin = 'https://marketplace.example.test';
const secret = randomBytes(32).toString('base64url');
const repository = 'docker.io/platfolio-fixtures/web';
const image = 'sha256:' + 'e30a'.repeat(16);
const version = '1.1.0-rc.1';
const read = (file: string) => readFileSync(new URL('../../../docs/' + file, import.meta.url), 'utf8');
const contract = readProductContract({ openapi: read('openapi.yaml'), mcp: read('mcp.yaml'), sitemap: read('sitemap.yaml') });
const compose = `services:
  web:
    image: ${repository}@${image}
    expose: [4000]
    volumes: [app-data:/data]
    environment:
      APP_SECRET: "${'\${APP_SECRET}'}"
      APP_ISSUER: "${'\${APP_ISSUER}'}"
    deploy: {replicas: 1, resources: {limits: {cpus: 1, memory: 512m}}}
    x-platfolio: {public: true, healthPath: /healthz}
volumes:
  app-data: {}
x-platfolio:
  metadata: {name: example-web, title: Example Web, version: ${version}, summary: Fixture app, kind: web, mode: hosted}
`;
const inputs = [
  { name: 'APP_SECRET', kind: 'secret', service: 'web', required: true },
  { name: 'APP_ISSUER', kind: 'variable', service: 'web', required: true },
] as const;
const projection: components['schemas']['ReleasePublicationProjection'] = {
  listing: { slug: 'example-web', title: 'Example Web', summary: 'Fixture app', kind: 'shared_service' },
  version, visibility: 'unlisted', delivery: 'public_upstream', images: [{ service: 'web', repository, digest: image, delivery: 'public_upstream' }],
  recipe: { compose, inputs: [...inputs], digest: installRecipeDigest(compose, inputs) },
};
const database = process.env.PLATFOLIO_DB_URL;

for (const backend of ['memory', 'postgres'] as const) {
  test('approved public OCI submission is exact and atomic (' + backend + ')', { skip: backend === 'postgres' && !database }, async (t) => {
    const schema = 'marketplace_publish_' + randomUUID().replaceAll('-', '');
    if (backend === 'postgres') await applyMigrations({ connectionString: database!, schema });
    const store = backend === 'postgres' ? new PostgresStore({ connectionString: database!, schema }) : new MemoryStore();
    t.after(async () => { await store.close(); if (backend === 'postgres') await dropSchema(database!, schema); });
    const actor = await store.resolvePerson({ issuer: origin, subject: 'publisher' });
    assert.ok(actor.ok);
    const teamId = 'release-team';
    const actorId = actor.value.person.id;
    assert.ok((await store.seedInstallationTeam({ id: teamId, name: 'release-team', personId: actorId })).ok);
    const spokeId = randomUUID();
    const placement = marketplaceEnrollmentPlacement(secret, { spokeId, intentId: randomUUID(), hubTeamId: teamId, hub: origin, actorId });
    const managed = spokeMarketplaceEnrollment(placement, origin);
    const code = 'test-code';
    assert.ok(await store.issueMarketplaceEnrollment(teamId, spokeId, code, new Date(Date.now() + 60_000).toISOString()));
    assert.ok(await store.redeemMarketplaceEnrollment(spokeId, code, marketplaceCredentialDigest(managed.credential), new Date().toISOString()));

    let imageAvailable = false;
    let imageChecks = 0;
    let nextImageCheck: (() => Promise<boolean>) | undefined;
    const bridge = bindMarketplacePublicationBridge(contract, store, secret, origin, async (reference) => {
      imageChecks++;
      assert.equal(reference, repository + '@' + image);
      const check = nextImageCheck;
      nextImageCheck = undefined;
      return check ? check() : imageAvailable;
    });
    const initial = { draftReleaseId: randomUUID(), planId: randomUUID(), digest: '', phase: 'begin' as const, projection };
    initial.digest = digest([spokeId, initial.draftReleaseId, projection]);
    type Body = Omit<components['schemas']['PublishEvidence'], 'approvalProof'>;
    function send(input: Body, options: { proof?: Body; grantOnly?: boolean } = {}) {
      const key = input.planId + '-' + input.phase;
      const proof = managed.releaseSubmissionProof(options.proof ?? input, key);
      return bridge.request(new Request(origin + bridge.path, { method: 'POST', headers: {
        'content-type': 'application/json', 'Idempotency-Key': key, authorization: 'Bearer ' + proof.grant,
      }, body: JSON.stringify({ ...input, approvalProof: options.grantOnly ? proof.grant : proof.approval }) }));
    }

    assert.equal((await send(initial, { grantOnly: true })).status, 401);
    assert.equal((await send({ ...initial, projection: { ...projection, changes: 'Changed after approval' } }, { proof: initial })).status, 401);
    const begin = await send(initial);
    assert.equal(begin.status, 200, begin.ok ? undefined : await begin.text());
    const intake = await begin.json() as components['schemas']['PublicationIntake'];
    assert.equal(intake.transfer, undefined);
    assert.deepEqual(await store.readMarketplaceCatalogPublications(), []);
    const finalize = { ...initial, phase: 'finalize' as const, intakeId: intake.id };
    assert.equal((await send({ ...finalize, intakeId: 'wrong-intake' })).status, 409);
    assert.equal((await send(finalize)).status, 503);
    assert.deepEqual(await store.readMarketplaceCatalogPublications(), []);

    imageAvailable = true;
    let enterVerification!: () => void;
    let failVerification!: () => void;
    const verificationStarted = new Promise<void>((resolve) => { enterVerification = resolve; });
    const upstreamFailure = new Promise<boolean>((resolve) => { failVerification = () => resolve(false); });
    nextImageCheck = () => {
      enterVerification();
      return upstreamFailure;
    };
    const delayed = send(finalize);
    const winner = Promise.race([verificationStarted, delayed.then(() => assert.fail('Expected an in-flight verification'))])
      .then(() => send(finalize)).finally(failVerification);
    const replies = await Promise.all([winner, delayed]);
    assert.deepEqual(replies.map(({ status }) => status), [200, 200]);
    const [release, replay] = await Promise.all(replies.map((r) => r.json())) as components['schemas']['Release'][];
    assert.deepEqual(release, replay);
    assert.equal(release?.kind, 'shared_service');
    assert.equal(release?.pin.kind, 'release');
    assert.equal(release.pin.recipeDigest, projection.recipe?.digest);
    const [record] = await store.readMarketplaceCatalogPublications();
    assert.equal(record?.platform.publisherTeamId, teamId);
    assert.equal(record?.visibility, 'unlisted');
    assert.equal(record?.descriptor.bundle?.compose, compose);
    assert.deepEqual(record?.descriptor.images, [repository + '@' + image]);
    assert.ok(record?.descriptor.bundle);
    const { manifest, inventory } = marketplaceBundleManifest(record.descriptor.bundle, record.descriptor.images, 'shared-service', version, true);
    const plan = buildPlan(manifest, { instanceId: 'buyer-app', teamId: 'buyer-team', provider: 'railway', inventory,
      environment: 'production', domains: 'generated-public' });
    assert.equal(plan.environments[0]?.services[0]?.healthPath, '/healthz');
    assert.deepEqual(plan.environments[0]?.services[0]?.secrets, [{ name: 'APP_SECRET', source: 'preserve' }]);
    assert.deepEqual(plan.environments[0]?.services[0]?.env, [], 'buyer inputs stay outside the approved public recipe');
    imageAvailable = false;
    const verifiedChecks = imageChecks;
    const recovered = await send(finalize);
    assert.equal(recovered.status, 200, 'recover the exact saved release while its upstream is unavailable');
    assert.deepEqual(await recovered.json(), release);
    assert.equal(imageChecks, verifiedChecks);
    const changed = { ...projection, changes: 'Another release note' };
    const next = { ...initial, projection: changed, planId: randomUUID(), digest: digest([spokeId, initial.draftReleaseId, changed]) };
    const other = await send(next);
    assert.equal(other.status, 200);
    const replacement = await other.json() as components['schemas']['PublicationIntake'];
    assert.equal((await send({ ...next, phase: 'finalize', intakeId: replacement.id })).status, 409);
    assert.equal((await store.readMarketplaceCatalogPublications()).length, 1);
    assert.equal(imageChecks, verifiedChecks, 'a conflicting version must not reach its upstream');
    assert.ok(await store.revokeMarketplaceCredential(spokeId, marketplaceCredentialDigest(managed.credential)));
    assert.equal((await send(finalize)).status, 404);
    assert.equal(await store.findApprovedMarketplacePublication({
      publisherTeamId: teamId, spokeId, registryDigest: marketplaceCredentialDigest(managed.credential),
      platformId: release.listingId, version, publicationDigest: digest(projection),
    }), undefined);
  });
}
