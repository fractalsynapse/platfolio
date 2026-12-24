import type { RailwayTransport } from '../../contracts/src/railway-transport.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { candidateArtifactResolver, checkoutReleaseTags, parseReleaseCandidate, resolveCheckoutCandidate } from '../src/platform-candidate.ts';
import { buildPlan, parseCompose } from '../src/index.ts';
import type { InstanceConfig } from '../src/build-plan.ts';
import { compileInstallationTemplate, installationHostingConfiguration } from '../../workspaces/src/installation-plan.ts';
import { inspectRailwayInstaller } from '../../contracts/src/railway-installation.ts';

const commit = 'ab'.repeat(20);
const digestA = `sha256:${'ab'.repeat(32)}`;
const digestB = `sha256:${'cd'.repeat(32)}`;
const image = `ghcr.io/platfolio-fixtures/api:sha-${commit}`;
const composition = readFileSync(new URL('../../../compose.yaml', import.meta.url), 'utf8');

function candidate(digest: string, sourceCommit = commit) {
  return { schemaVersion: 1, sourceCommit, runId: '40', runAttempt: '1', images: {
    api: { image: `ghcr.io/platfolio-fixtures/api:sha-${sourceCommit}`, digest },
    identity: { image: `ghcr.io/platfolio-fixtures/identity:sha-${sourceCommit}`, digest: digestB },
    site: { image: `ghcr.io/platfolio-fixtures/site:sha-${sourceCommit}`, digest: digestA },
  } };
}

function planFor(record: unknown, options: Pick<InstanceConfig, 'domains' | 'environment'> = {}) {
  const resolveArtifact = candidateArtifactResolver(parseReleaseCandidate(record), commit);
  const parsed = parseCompose(composition, {
    configuration: installationHostingConfiguration(['hub']),
    resolveArtifact,
  });
  assert.deepEqual(parsed.issues, []);
  assert.ok(parsed.manifest);
  return buildPlan(parsed.manifest, { instanceId: 'selfhost', teamId: 'platfolio', ...options });
}

test('an older release candidate can be replayed after a later publish', () => {
  const previous = candidate(digestA);
  const first = planFor(previous);
  const next = planFor(candidate(digestB));
  const replay = planFor(previous);
  assert.equal(replay.planHash, first.planHash);
  assert.notEqual(replay.planHash, next.planHash);
  for (const environment of replay.environments) {
    const api = environment.services.find((service) => service.name === 'api');
    assert.equal(api?.image, image);
    assert.equal(api?.digest, digestA);
    assert.equal(environment.services.find((service) => service.name === 'site')?.digest, digestA);
  }
  const production = replay.environments.find(({ name }) => name === 'production');
  assert.equal(production?.services.find(({ name }) => name === 'identity')?.digest, digestB);
  assert.ok(!production?.services.find(({ name }) => name === 'api')?.env.some(({ name }) => name === 'PLATFOLIO_MARKETPLACE_ENABLED'));
});

test('domain bootstrap options change the hash of the plan they change', () => {
  const record = candidate(digestA);
  const declared = planFor(record);
  const omitted = planFor(record, { domains: 'omit' });
  const generated = planFor(record, { domains: 'generated' });
  assert.ok(declared.environments.some((environment) => environment.domains.length > 0));
  assert.ok(omitted.environments.every((environment) => environment.domains.length === 0));
  assert.ok(generated.environments.flatMap((environment) => environment.domains).every((domain) => domain.host.endsWith('.generated.invalid')));
  assert.equal(new Set([declared.planHash, omitted.planHash, generated.planHash]).size, 3);
});

test('staging selection excludes production from the plan and its hash', () => {
  const record = candidate(digestA);
  const staging = planFor(record, { environment: 'staging' });
  assert.deepEqual(staging.environments.map(({ name }) => name), ['staging']);
  assert.equal(staging.environments[0]?.services.find(({ name }) => name === 'identity')?.digest, digestB);
  const siteOrigin = staging.environments[0]?.services.find(({ name }) => name === 'api')?.env
    .find(({ name }) => name === 'PLATFOLIO_ALLOWED_ORIGINS');
  assert.equal(siteOrigin?.literal, 'https://preview.platfolio.dev');
  assert.notEqual(staging.planHash, planFor(record).planHash);
  assert.throws(() => planFor(record, { environment: 'preview' }), /not enabled/);
});

test('a private workload enters its selected installation plan and installer from configuration', async (t) => {
  const record = parseReleaseCandidate(candidate(digestA));
  const resolve = candidateArtifactResolver(record, commit);
  const workload = `
  auxiliary-worker:
    image: ghcr.io/platfolio-fixtures/worker:1@${digestB}
    expose: ['8080']
    depends_on: [api]
`;
  const compose = composition.replace('\nvolumes:', workload + '\nvolumes:');
  const hosting = readFileSync(new URL('../../../.platfolio/hosting.yaml', import.meta.url), 'utf8')
    .replace('services:\n', 'services:\n  auxiliary-worker:\n    hosting: { healthPath: /readyz }\n')
    .replace('      - installation-worker', '      - installation-worker\n      - auxiliary-worker');
  const options = { registry: true, instanceId: 'fixture', name: 'fixture', generatedDomains: true } as const;
  const definition = { compose, hosting };
  const hub = compileInstallationTemplate({ ...options, role: 'hub', environment: 'staging' }, resolve, undefined, definition);
  const spoke = compileInstallationTemplate({ ...options, role: 'spoke', environment: 'production' }, resolve, undefined, definition);
  assert.ok(!hub.environments[0]?.services.some(({ name }) => name === 'auxiliary-worker'));
  const worker = spoke.environments[0]?.services.find(({ name }) => name === 'auxiliary-worker');
  assert.equal(worker?.digest, digestB);
  assert.equal(worker?.healthPath, '/readyz');
  assert.ok(!spoke.environments[0]?.domains.some(({ service }) => service === 'auxiliary-worker'));
  const { renderRailwayInstaller } = await import('../../deployments/src/hosting/railway-installer.ts');
  const work = mkdtempSync(join(tmpdir(), 'platfolio-auxiliary-workload-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const file = join(work, 'candidate.json');
  writeFileSync(file, JSON.stringify(record));
  const database = { source: { image: 'ghcr.io/platfolio-fixtures/postgres@' + digestA },
    variables: {}, volumeMounts: { data: { mountPath: '/var/lib/postgresql/data' } } };
  const rendered = await renderRailwayInstaller(file, 'https://marketplace.example.com', database, 'staging', undefined, undefined, definition);
  const auxiliary = Object.values(rendered.serializedConfig.services).find(({ name }) => name === 'auxiliary-worker-staging');
  assert.ok(auxiliary);
  assert.equal(auxiliary.deploy?.healthcheckPath, '/readyz');
  assert.equal(auxiliary.networking, undefined);
  const inventory = inspectRailwayInstaller({ clientId: 'fixture', callback: 'https://api.example.com',
    templateCode: 'fixture', revision: commit, templateDigest: rendered.configDigest, installer: rendered.serializedConfig });
  assert.deepEqual(inventory?.find(({ service }) => service === 'auxiliary-worker'),
    { service: 'auxiliary-worker', repository: 'ghcr.io/platfolio-fixtures/worker:1', digest: digestB });
});

test('the release candidate refuses a tag, a mismatched checkout, and a missing service', () => {
  assert.throws(() => parseReleaseCandidate(candidate('staging')), /Invalid candidate image for "api"/);
  assert.throws(() => parseReleaseCandidate({ ...candidate(digestA), sourceCommit: 'cd'.repeat(20) }), /tagged for the source commit/);
  const record = parseReleaseCandidate(candidate(digestA));
  assert.throws(() => candidateArtifactResolver(record, 'cd'.repeat(20)), /this checkout is/);
  assert.throws(() => candidateArtifactResolver(record, commit)('worker'), /no published image for service "worker"/);
});

test('the shared composition renders the pinned installer from Railway’s database template', async (t) => {
  const { managedInstallerDatabase, renderRailwayInstaller } = await import('../../deployments/src/hosting/railway-installer.ts');
  const cwd = mkdtempSync(join(tmpdir(), 'platfolio-private-package-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const file = join(cwd, 'release-candidate.json');
  writeFileSync(file, JSON.stringify(candidate(digestA)));

  const databaseImage = 'ghcr.io/example/postgres:18';
  const database = await managedInstallerDatabase({
    credential: { kind: 'workspace', token: 'fixture' },
    transport: { async graphql<T>({ operation, variables }: { operation: string; variables?: Record<string, unknown> }) {
      assert.equal(operation, 'template');
      assert.deepEqual(variables, { code: 'postgresql' });
      return { template: { id: 'postgres-template', serializedConfig: { services: { postgres: {
        source: { image: databaseImage }, networking: { tcpProxies: { public: { port: 5432 } } },
        volumeMounts: { data: { mountPath: '/var/lib/postgresql/data' } },
        variables: Object.fromEntries(['DATABASE_URL', 'PGHOST', 'PGPORT', 'POSTGRES_DB', 'POSTGRES_USER', 'POSTGRES_PASSWORD']
          .map((name) => [name, { defaultValue: 'fixture' }])),
      } } } } } as T;
    } },
  }, async (source) => {
    assert.equal(source, databaseImage);
    return source + '@' + digestA;
  });
  const installer = await renderRailwayInstaller(file, 'https://marketplace.example.com', database, 'production');
  assert.equal(installer.configDigest, 'b0d4e987fe1d49771fbc738995373784e11bef61b9eee8895834736be18348a2');
  const services = Object.values(installer.serializedConfig.services);
  const api = services.find(({ name }) => name === 'private-api-production');
  const site = services.find(({ name }) => name === 'private-site-production');
  const vault = services.find(({ name }) => name === 'openbao-production');
  const storage = services.find(({ name }) => name === 'spoke-registry-backend-production');
  const worker = services.find(({ name }) => name === 'installation-worker-production');
  const postgres = services.find(({ name }) => name === 'private-db-production');
  const identity = services.find(({ name }) => name === 'private-identity-production');
  for (const service of [api, site, identity]) {
    assert.equal(service?.variables.PLATFOLIO_DEPLOY_PROFILE?.defaultValue, 'spoke');
  }
  assert.equal(installer.sourceCommit, commit);
  assert.equal(services.length, 7, 'the spoke package includes its private registry storage');
  assert.equal(postgres?.source.image, databaseImage + '@' + digestA);
  assert.equal(postgres?.networking, undefined);
  assert.ok(postgres?.volumeMounts?.data);
  assert.ok(storage);
  assert.ok(storage.source.image.startsWith('registry:3@sha256:'));
  assert.equal(storage.networking, undefined);
  assert.ok(Object.values(storage.volumeMounts ?? {}).some(({ mountPath }) => mountPath === '/var/lib/registry'));
  const workerCommand = worker?.deploy?.startCommand;
  assert.ok(typeof workerCommand === 'string');
  assert.equal(workerCommand, 'sh /app/apps/installation-worker/start.sh');
  assert.deepEqual(worker?.networking?.serviceDomains, { '<hasDomain>': { port: 8081 } });
  assert.equal(worker?.variables.PLATFOLIO_RETAINED_REGISTRY?.defaultValue, 'http://${{spoke-registry-backend-production.RAILWAY_PRIVATE_DOMAIN}}:5000');
  assert.equal(identity?.variables.PLATFOLIO_TEAM_OIDC_SECRET?.defaultValue, identity?.variables.PLATFOLIO_PRIVATE_SETUP_KEY?.defaultValue);
  assert.equal(worker?.variables.PLATFOLIO_TEAM_OIDC_SECRET?.defaultValue, '${{private-identity-production.PLATFOLIO_TEAM_OIDC_SECRET}}');
  assert.equal(worker?.variables.PLATFOLIO_TEAM_OIDC_ORIGIN?.defaultValue, 'https://${{private-identity-production.RAILWAY_PUBLIC_DOMAIN}}');
  assert.equal(api?.variables.PLATFOLIO_TEAM_OIDC_SECRET, undefined);
  assert.equal(api?.source.image, image + '@' + digestA);
  assert.equal(api?.variables.PLATFOLIO_CROSS_SPOKE_SERVICES, undefined);
  const rehearsal = await renderRailwayInstaller(file, 'https://marketplace.example.com', database, 'staging', 'on');
  assert.equal(rehearsal.configDigest, 'abfd42e5b013b33bc071c14bb49e2af50953442df4e56c4d63f6d7aedf56c471');
  const stagingCi = await renderRailwayInstaller(file, 'https://marketplace.example.com', database, 'staging',
    undefined, undefined, undefined, { useEnvironmentIdentity: true });
  const stagingServices = Object.values(stagingCi.serializedConfig.services);
  for (const name of ['private-api-staging', 'installation-worker-staging']) {
    assert.equal(stagingServices.find((service) => service.name === name)?.variables.PLATFOLIO_INSTALLATION_ID?.defaultValue,
      '${{RAILWAY_ENVIRONMENT_ID}}');
  }
  assert.equal(api?.variables.PLATFOLIO_INSTALLATION_ID?.defaultValue, '${{RAILWAY_PROJECT_ID}}');
  const optedIn = Object.values(rehearsal.serializedConfig.services).filter(({ variables }) =>
    variables.PLATFOLIO_CROSS_SPOKE_SERVICES?.defaultValue === 'on');
  assert.deepEqual(optedIn.map(({ name }) => name), ['private-api-staging']);
  assert.equal(api?.deploy?.healthcheckPath, '/readyz');
  assert.equal(site?.deploy?.healthcheckPath, '/status');
  assert.equal(site?.variables.PLATFOLIO_DB_URL, undefined);
  assert.equal(site?.variables.PLATFOLIO_INTERNAL_API_ORIGIN?.defaultValue,
    'http://${{private-api-production.RAILWAY_PRIVATE_DOMAIN}}:8080');
  assert.equal(api?.variables.PLATFOLIO_DB_URL?.defaultValue, '${{private-db-production.DATABASE_URL}}');
  assert.equal(api?.variables.PLATFOLIO_WEB_SESSION_KEY?.defaultValue, '${{private-site-production.PLATFOLIO_WEB_SESSION_KEY}}');
  assert.ok(vault && 'PLATFOLIO_OPENBAO_SEAL_KEY' in vault.variables && 'BAO_LOCAL_CONFIG' in vault.variables);
  assert.equal(vault.source.image, 'quay.io/openbao/openbao@sha256:71156a1c6623a5fa3f5e61b0c6a8ead0faf0df29a778339188443551995d1315');
  assert.equal(vault.variables.PLATFOLIO_OPENBAO_SEAL_KEY.defaultValue, '${{secret(64, "0123456789abcdef")}}');
  assert.deepEqual(JSON.parse(vault.variables.BAO_LOCAL_CONFIG.defaultValue).seal, {
    static: { current_key_id: 'railway-initial', current_key: 'env://PLATFOLIO_OPENBAO_SEAL_KEY' },
  });
  assert.equal(services.filter(({ variables }) => 'PLATFOLIO_OPENBAO_SEAL_KEY' in variables).length, 1);
  assert.ok(services.every(({ source }) => /@sha256:[a-f0-9]{64}$/.test(source.image)));
});

test('the candidate accepts a SemVer release tag only on its exact source commit', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'platfolio-release-tag-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync('git', [
    '-c', 'user.name=Platfolio test', '-c', 'user.email=tests@invalid.test', ...args,
  ], { cwd, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('commit', '-qm', 'Earlier release', '--allow-empty', '--no-gpg-sign');
  const previousCommit = git('rev-parse', 'HEAD');
  git('tag', '1.2.2');
  git('commit', '-qm', 'Build candidate', '--allow-empty', '--no-gpg-sign');
  git('tag', '-am', 'Release candidate', '1.2.3-rc.1');
  git('tag', 'staging');
  const sourceCommit = git('rev-parse', 'HEAD');
  const artifact = join(cwd, 'release-candidate.json');
  writeFileSync(artifact, JSON.stringify(candidate(digestA, sourceCommit)));

  assert.equal(resolveCheckoutCandidate(artifact, cwd).releaseTag, null);
  assert.deepEqual(checkoutReleaseTags(cwd), { [previousCommit]: '1.2.2', [sourceCommit]: '1.2.3-rc.1' });
  assert.equal(resolveCheckoutCandidate(artifact, cwd, '1.2.3-rc.1').releaseTag, '1.2.3-rc.1');
  assert.throws(() => resolveCheckoutCandidate(artifact, cwd, '1.2.2'), /but the candidate was built from/);
  assert.throws(() => resolveCheckoutCandidate(artifact, cwd, '1.2.4'), /Fetch the tag before planning/);
  assert.throws(() => resolveCheckoutCandidate(artifact, cwd, 'staging'), /bare SemVer tag/);
});

test('the first-party hub uses the same pinned images in isolated deployment targets', async () => {
  const { hubPlan } = await import('../../deployments/src/hosting/railway-hub-plan.ts');
  const digest = '31e2a6a5f9fe7312'.repeat(4);
  const resolve = (name: string) => `ghcr.io/platfolio-fixtures/${name}:candidate@sha256:${digest}`;
  const { RailwayInfraProvider, physicalServiceName } = await import('../../contracts/src/railway-provider.ts');
  const credential = { kind: 'workspace' as const, token: 'test' };
  for (const [target, instanceId, environment, project] of [
    ['staging', 'platfolio-hub', 'staging', 'platfolio-hub'],
    ['preview', 'hub-preview', 'staging', 'platfolio-hub-preview'],
    ['production', 'platfolio-hub', 'production', 'platfolio-hub'],
  ] as const) {
    const hosts = { site: `${target}.example.com`, api: `api-${target}.example.com`, identity: `auth-${target}.example.com` };
    const release = target === 'production' ? '1.2.3' : undefined;
    const mode = target === 'production' ? 'live' : 'sandbox';
    const seller = target === 'staging' ? { teamId: 'team-fixture', account: 'acct_fixtureseller',
      supportUrl: 'https://support.example.com/' } : undefined;
    const stripe = target === 'preview' ? undefined : { mode, account: 'acct_' + target,
      ...(seller ? { connect: { ...seller, webhookSecret: 'whsec_fixtureconnect' } } : {}) } as const;
    const plan = hubPlan(target, resolve, hosts, 'owner@example.com', undefined, undefined, release, undefined, stripe);
    assert.equal(plan.instanceId, instanceId);
    assert.equal(plan.manifestRef.template, project);
    assert.deepEqual(plan.environments.map(({ name }) => name), [environment]);
    const placement = plan.environments[0]!;
    assert.deepEqual(placement.services.map(({ name }) => name).sort(), ['api', 'identity', 'openbao', 'site']);
    assert.equal(placement.databases[0]?.kind, 'postgres');
    assert.deepEqual(placement.volumes?.map(({ service, mountPath }) => [service, mountPath]), [['openbao', '/openbao/file']]);
    assert.deepEqual(placement.domains.map(({ host, service }) => [host, service]).sort(),
      [[hosts.api, 'api'], [hosts.identity, 'identity'], [hosts.site, 'site']].sort());
    const vault = placement.services.find(({ name }) => name === 'openbao');
    assert.equal(vault?.healthPath, '/v1/sys/init');
    assert.equal(vault?.env.find(({ name }) => name === 'PORT')?.literal, String(vault?.port));
    const raft = JSON.parse(vault!.env.find(({ name }) => name === 'BAO_LOCAL_CONFIG')!.literal!);
    assert.equal(raft.api_addr, `http://${physicalServiceName('openbao', environment)}.railway.internal:8200`);
    const api = placement.services.find(({ name }) => name === 'api');
    const site = placement.services.find(({ name }) => name === 'site');
    assert.ok(api && site);
    const identity = placement.services.find(({ name }) => name === 'identity');
    for (const service of [api, site, identity]) {
      assert.equal(service?.env.find(({ name }) => name === 'PLATFOLIO_DEPLOY_PROFILE')?.literal, 'hub');
    }
    assert.equal(api.env.find(({ name }) => name === 'PLATFOLIO_DB_SCHEMA')?.literal,
      target === 'staging' ? 'platfolio_product' : 'platfolio');
    assert.deepEqual(api.references, [{ variable: 'PLATFOLIO_DB_URL', database: 'main' }]);
    assert.deepEqual(site.references ?? [], []);
    assert.equal(site.env.some(({ name }) => ['PLATFOLIO_DB_URL', 'PLATFOLIO_DB_SCHEMA'].includes(name)), false);
    assert.equal(site.env.find(({ name }) => name === 'PLATFOLIO_INTERNAL_API_ORIGIN')?.literal,
      `http://${physicalServiceName('api', environment)}.railway.internal:${api.port}`);
    for (const service of [api, site]) {
      assert.ok(service.secrets.some(({ name, source }) => name === 'PLATFOLIO_WEB_SESSION_KEY' && source === 'preserve'));
    }
    assert.equal(api?.env.find(({ name }) => name === 'PLATFOLIO_IDENTITY_ISSUER')?.literal, `https://${hosts.identity}/realms/platfolio`);
    assert.equal(api?.env.find(({ name }) => name === 'PLATFOLIO_INSTALLATION_ID')?.literal,
      target === 'production' ? 'platfolio-hub-production' : project);
    assert.equal(api?.env.find(({ name }) => name === 'PLATFOLIO_RELEASE_TAG')?.literal, release ?? '');
    assert.equal(api?.env.find(({ name }) => name === 'PLATFOLIO_STRIPE_MODE')?.literal, stripe ? mode : 'off');
    assert.equal(api?.env.find(({ name }) => name === 'PLATFOLIO_STRIPE_CHECKOUT')?.literal, target === 'staging' ? 'open' : 'paused');
    assert.equal(api?.env.find(({ name }) => name === 'PLATFOLIO_STRIPE_ACCOUNT')?.literal, stripe?.account);
    assert.equal(api?.env.find(({ name }) => name === 'PLATFOLIO_STRIPE_CONNECT_PILOT')?.literal, seller ? JSON.stringify(seller) : '');
    assert.ok(!JSON.stringify(plan).includes('whsec_fixtureconnect'));
    for (const service of placement.services) {
      const paymentSecrets = service.secrets.filter(({ name }) => name.startsWith('PLATFOLIO_STRIPE_')).map(({ name }) => name).sort();
      assert.deepEqual(paymentSecrets, stripe && service.name === 'api' ? [
        ...(seller ? ['PLATFOLIO_STRIPE_CONNECT_WEBHOOK_SECRET'] : []), 'PLATFOLIO_STRIPE_KEY', 'PLATFOLIO_STRIPE_WEBHOOK_SECRET',
      ] : []);
    }
    for (const service of placement.services.filter(({ name }) => name !== 'openbao')) {
      assert.equal(`${service.image}@${service.digest}`, resolve(service.name));
    }
    const provider = new RailwayInfraProvider({ workspaceId: 'test', credentials: {
      async workspace() { return credential; }, async forEnvironment() { return credential; },
    } });
    assert.deepEqual(provider.validatePlan(plan), []);
  }
  assert.throws(() => hubPlan('preview', resolve, { site: 'site.example.com', api: 'api.example.com', identity: 'auth.example.com' },
    'owner@example.com', {}), /Preview does not provision/);
  assert.throws(() => hubPlan('staging', resolve, { site: 'site.example.com', api: 'api.example.com', identity: 'auth.example.com' },
    'owner@example.com', undefined, undefined, undefined, undefined, { account: 'acct_fixture', mode: 'live' }), /staging sandbox/);
  const launcherPlan = hubPlan('production', resolve, { site: 'site.example.com', api: 'api.example.com', identity: 'auth.example.com' },
    'owner@example.com', {}, undefined, '1.2.3');
  const launcherApi = launcherPlan.environments[0]!.services.find(({ name }) => name === 'api')!;
  assert.deepEqual(launcherApi.secrets.find(({ name }) => name === 'PLATFOLIO_HUB_BOOTSTRAP_KEY'),
    { name: 'PLATFOLIO_HUB_BOOTSTRAP_KEY', source: 'preserve' });
});

test('the staging hub gives Knowledge storage configuration to the API only', async () => {
  const { hubPlan } = await import('../../deployments/src/hosting/railway-hub-plan.ts');
  const pin = (service: string) => `ghcr.io/platfolio-fixtures/${service}:candidate@sha256:${'31e2a6a5f9fe7312'.repeat(4)}`;
  const hosts = { site: 'site.example.test', api: 'api.example.test', identity: 'auth.example.test' };
  const origin = 'https://knowledge-storage.example.test';
  const plan = hubPlan('staging', pin, hosts, 'owner@example.test', undefined, undefined, undefined, undefined,
    undefined, undefined, undefined, { runtimeIntegrations: 'on', knowledgeTreeDxOrigin: origin });
  const recipients = plan.environments[0]!.services.filter(service =>
    service.env.some(({ name }) => name === 'PLATFOLIO_KNOWLEDGE_TREEDX_ORIGIN') ||
    service.secrets.some(({ name }) => name === 'PLATFOLIO_KNOWLEDGE_TREEDX_TOKEN'));
  assert.deepEqual(recipients.map(({ name }) => name), ['api']);
  assert.ok(recipients[0]!.env.some(({ name, literal }) => name === 'PLATFOLIO_KNOWLEDGE_TREEDX_ORIGIN' && literal === origin));
  assert.deepEqual(recipients[0]!.secrets.find(({ name }) => name === 'PLATFOLIO_KNOWLEDGE_TREEDX_TOKEN'),
    { name: 'PLATFOLIO_KNOWLEDGE_TREEDX_TOKEN', source: 'preserve' });
});

test('staging hosts a pinned authenticated gateway with private persistent Distribution', async () => {
  const { hubPlan } = await import('../../deployments/src/hosting/railway-hub-plan.ts');
  const pin = (name: string) => `ghcr.io/platfolio-fixtures/${name}:candidate@sha256:${'31e2a6a5f9fe7312'.repeat(4)}`;
  const hosts = { site: 'preview.example.com', api: 'staging-api.example.com', identity: 'staging-auth.example.com',
    artifacts: 'staging-registry.example.com' };
  const plan = hubPlan('staging', pin, hosts, 'owner@example.com').environments[0]!;
  const [backend, gateway] = plan.services;
  const api = plan.services.find(({ name }) => name === 'api')!;
  assert.equal(backend?.name, 'artifact-backend');
  assert.equal(backend.healthPath, '/v2/');
  assert.deepEqual(plan.volumes?.filter(({ service }) => service === backend.name),
    [{ name: 'marketplace-artifacts', service: backend.name, mountPath: '/var/lib/registry' }]);
  assert.equal(gateway?.name, 'artifact-gateway');
  assert.equal(gateway.healthPath, '/status');
  assert.equal(`${gateway.image}@${gateway.digest}`, pin('api'));
  assert.ok(!plan.domains.some(({ service }) => service === backend.name));
  assert.ok(plan.domains.some(({ service, host }) => service === gateway.name && host === hosts.artifacts));
  for (const service of [api, gateway]) {
    assert.deepEqual(service.secrets.find(({ name }) => name === 'PLATFOLIO_ARTIFACT_KEY'),
      { name: 'PLATFOLIO_ARTIFACT_KEY', source: 'preserve' });
    assert.equal(service.env.find(({ name }) => name === 'PLATFOLIO_ARTIFACT_ORIGIN')?.literal, `https://${hosts.artifacts}`);
    assert.equal(service.env.find(({ name }) => name === 'PLATFOLIO_ARTIFACT_BACKEND')?.literal,
      'http://artifact-backend-staging.railway.internal:5000');
  }
  const r2 = { origin: `https://${'0'.repeat(32)}.r2.cloudflarestorage.com`, bucket: 'fixture-releases' };
  const recoverySpoke = '22222222-2222-4222-8222-222222222222';
  const r2Plan = hubPlan('staging', pin, hosts, 'owner@example.com', undefined, undefined, undefined, r2,
    undefined, undefined, undefined, { recoverySpoke, stageSharedIdentity: true, crossSpokeServices: 'on' }).environments[0]!;
  const storage = r2Plan.services.find(({ name }) => name === 'artifact-backend')!;
  assert.equal(storage.env.find(({ name }) => name === 'REGISTRY_STORAGE')?.literal, 's3');
  assert.equal(storage.env.find(({ name }) => name === 'REGISTRY_STORAGE_S3_REGIONENDPOINT')?.literal, r2.origin);
  assert.deepEqual(storage.secrets.map(({ name }) => name), ['REGISTRY_STORAGE_S3_ACCESSKEY', 'REGISTRY_STORAGE_S3_SECRETKEY']);
  assert.ok(!r2Plan.volumes?.some(({ service }) => service === storage.name));
  const r2Api = r2Plan.services.find(({ name }) => name === 'api')!;
  const r2Gateway = r2Plan.services.find(({ name }) => name === 'artifact-gateway')!;
  const asEnv = (service: typeof r2Api) => Object.fromEntries(service.env.map(({ name, literal }) => [name, literal]));
  const { artifactConfigFromEnv } = await import('../../deployments/src/artifacts/marketplace-artifacts.ts');
  const { stagingCatalogRecovery } = await import('../../../apps/control-plane/src/catalog-recovery.ts');
  const runtime = { ...asEnv(r2Api), PLATFOLIO_ARTIFACT_KEY: 'fixture-key'.repeat(5) };
  const gatewayRuntime = { ...asEnv(r2Gateway), PLATFOLIO_ARTIFACT_KEY: runtime.PLATFOLIO_ARTIFACT_KEY };
  assert.deepEqual(artifactConfigFromEnv(runtime)?.r2, r2);
  assert.deepEqual(artifactConfigFromEnv(gatewayRuntime)?.r2, r2);
  assert.equal(stagingCatalogRecovery(true, artifactConfigFromEnv(runtime), runtime)[0]?.id, 'staging-catalog-recovery');
  assert.equal(r2Api.env.find(({ name }) => name === 'PLATFOLIO_STAGING_SHARED_IDENTITY')?.literal, 'on');
  assert.equal(r2Api.env.find(({ name }) => name === 'PLATFOLIO_CROSS_SPOKE_SERVICES')?.literal, 'on');
  assert.throws(() => hubPlan('staging', pin, hosts, 'owner@example.com', undefined, undefined, undefined, r2,
    undefined, undefined, undefined, { stageSharedIdentity: true }), /approved staging spoke/);
  assert.throws(() => hubPlan('preview', pin, { ...hosts, artifacts: '' }, 'owner@example.com', undefined, undefined, undefined, undefined,
    undefined, undefined, undefined, { crossSpokeServices: 'on' }), /only on the staging pilot/);
  assert.ok(r2Api.secrets.every(({ name }) => !name.startsWith('REGISTRY_STORAGE_S3')));
  assert.throws(() => hubPlan('production', pin, hosts, 'owner@example.com'), /requires its own R2 storage/);
  assert.throws(() => hubPlan('preview', pin, hosts, 'owner@example.com'), /does not expose an OCI gateway/);
  const productionHosts = { ...hosts, artifacts: 'registry.example.com' };
  const productionStorage = { ...r2, bucket: 'fixture-production-releases' };
  const productionWithoutPublisher = hubPlan('production', pin, productionHosts, 'owner@example.com', undefined, undefined,
    '1.2.3', productionStorage).environments[0]!;
  assert.equal(productionWithoutPublisher.services.find(({ name }) => name === 'api')!.env
    .find(({ name }) => name === 'PLATFOLIO_MARKETPLACE_PUBLISHER_TEAM')?.literal, '');
  const production = hubPlan('production', pin, productionHosts, 'owner@example.com', undefined, undefined, '1.2.3',
    productionStorage, undefined, 'team-publisher').environments[0]!;
  const productionApi = production.services.find(({ name }) => name === 'api')!;
  assert.equal(productionApi.env.find(({ name }) => name === 'PLATFOLIO_ARTIFACT_BACKEND')?.literal,
    'http://artifact-backend-production.railway.internal:5000');
  assert.equal(productionApi.env.find(({ name }) => name === 'PLATFOLIO_MARKETPLACE_PUBLISHER_TEAM')?.literal, 'team-publisher');
  assert.ok(production.domains.some(({ host, service }) => host === productionHosts.artifacts && service === 'artifact-gateway'));
  assert.ok(!production.domains.some(({ service }) => service === 'artifact-backend'));
});

test('hub apply allows only the CI event, ref, release, and source for the selected target', async () => {
  const { verifyHubApplyTarget } = await import('../../../scripts/deploy-hub.ts');
  const commit = '2'.repeat(40);
  const staging = { actions: 'true', event: 'push', ref: 'refs/heads/staging', commit };
  const preview = { ...staging, event: 'workflow_dispatch', ref: 'refs/heads/feat/test' };
  const production = { ...staging, ref: 'refs/tags/1.2.3' };
  verifyHubApplyTarget('staging', staging, commit, null);
  const dispatch = { ...staging, event: 'workflow_dispatch' };
  verifyHubApplyTarget('staging', dispatch, commit, null, true);
  assert.throws(() => verifyHubApplyTarget('staging', dispatch, commit, null), /cannot deploy/);
  assert.throws(() => verifyHubApplyTarget('staging', staging, commit, null, true), /cannot deploy/);
  assert.throws(() => verifyHubApplyTarget('staging', { ...dispatch, ref: 'refs/heads/main' }, commit, null, true), /cannot deploy/);
  assert.throws(() => verifyHubApplyTarget('staging', { ...staging, ref: 'refs/heads/main' }, commit, null), /cannot deploy/);
  assert.throws(() => verifyHubApplyTarget('preview', preview, commit, null), /cannot deploy/);
  verifyHubApplyTarget('production', production, commit, '1.2.3');
  assert.throws(() => verifyHubApplyTarget('production', production, commit, '1.2.3', true), /cannot deploy/);
  assert.throws(() => verifyHubApplyTarget('production', staging, commit, '1.2.3'), /cannot deploy/);
  assert.throws(() => verifyHubApplyTarget('production', { ...production, ref: 'refs/tags/1.2.3-rc.1' }, commit, '1.2.3-rc.1'), /cannot deploy/);
  assert.throws(() => verifyHubApplyTarget('preview', { ...preview, ref: 'refs/tags/1.2.3' }, commit, null), /cannot deploy/);
  assert.throws(() => verifyHubApplyTarget('staging', { ...staging, event: 'pull_request' }, commit, null), /cannot deploy/);
  assert.throws(() => verifyHubApplyTarget('staging', staging, '3'.repeat(40), null), /exact source commit/);
  assert.throws(() => verifyHubApplyTarget('staging', { ...staging, actions: undefined }, commit, null), /Apply the hub from CI/);
});

test('installation Site retirement checks the pin and scopes removal to its stable Railway service ID', async () => {
  const { retireInstallationSiteDatabaseReference } = await import('../../contracts/src/railway-installation-inventory.ts');
  const deployment = { projectId: 'platfolio-hub', environmentId: 'staging-id', siteName: 'site-staging',
    siteImage: image + '@' + digestA };
  const scope = { projectId: deployment.projectId, environmentId: deployment.environmentId };
  const site = { id: 'instance-site', serviceId: 'service-site', serviceName: 'site-staging',
    source: { image: deployment.siteImage }, latestDeployment: { status: 'SUCCESS' } };
  const calls: string[] = [];
  let attached = true;
  const transport = {
    async graphql({ operation, variables }) {
      calls.push(operation);
      switch (operation) {
        case 'installationServices':
          assert.deepEqual(variables, scope);
          return { environment: { id: scope.environmentId, projectId: scope.projectId, serviceInstances: { edges: [{ node: site }], pageInfo: { hasNextPage: false } } } };
        case 'environment.config':
          assert.deepEqual(variables, scope);
          return { environment: { config: { services: {
            'service-site': { variables: attached ? { PLATFOLIO_DB_URL: { value: null } } : {} },
          } } } };
        case 'variableDelete':
          assert.deepEqual(variables, { input: { ...scope, serviceId: 'service-site', name: 'PLATFOLIO_DB_URL' } });
          attached = false;
          return { variableDelete: true };
        default: throw new Error('Unexpected operation ' + operation);
      }
    },
  } as RailwayTransport;
  const access = { transport, credential: { kind: 'workspace' as const, token: 'fixture-grant' } };
  await assert.rejects(retireInstallationSiteDatabaseReference(access, { ...deployment, siteImage: image + '@' + digestB }),
    /did not return the running site/);
  await assert.rejects(retireInstallationSiteDatabaseReference(access, { ...deployment, siteId: 'different-site' }),
    /did not return the running site/);
  await retireInstallationSiteDatabaseReference(access, deployment);
  await retireInstallationSiteDatabaseReference(access, { ...deployment, siteId: site.serviceId });
  assert.equal(calls.filter((operation) => operation === 'variableDelete').length, 1);
  assert.equal(attached, false);
});
