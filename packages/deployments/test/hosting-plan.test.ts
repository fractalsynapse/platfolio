import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { approvedInstallBundle, buildPlan, installRecipeDigest, marketplaceBundleManifest, portableInstallRecipe } from '@platfolio/manifest';
import { sharedCredentialProvisionerInput } from '../../contracts/src/deployment-dependency.ts';
import { planIssues, samplePlan } from '@platfolio/contracts';
import { hashComposeDefinition, type AppDraft } from '../../contracts/src/app-draft.ts';
import { AppHostingMappingsSchema, type AppEnvironmentDraft } from '../../contracts/src/app-environment.ts';
import { compileAcquiredPlan, compileHostingPlan, credentialProviderUpgrade, matchesApprovedPlan, optionalSecretUpgrade, sameDeploymentRecipe } from '../src/hosting-plan.ts';
import { acquiredDeployment } from '../src/acquired-release.ts';
import { retainedPublicationInstaller } from '../../contracts/src/marketplace-publication.ts';
import { isNewerPlatformVersion } from '../src/stage-release-review.ts';
import { configurationInputs, withDiscoveredInputs } from '../src/configuration-inputs.ts';
import { configurationChange } from '../src/app-configuration-review.ts';
import { maintainerHosting, validateMaintainerHosting } from '../src/maintainer-hosting.ts';
import type { DeploymentDependencyRegistration } from '../../kernel/src/deployment-dependencies.ts';
import { withHosting } from '../../kernel/src/hosting.ts';

const imageDigest = 'sha256:' + 'abcd'.repeat(16);
const source = [
  'services:', '  web:', '    image: ghcr.io/platfolio-fixtures/web:0.1.0@' + imageDigest,
  '    ports: ["8080:8080", "9090:9090"]', '    environment:', '      - DATABASE_URL=${DATABASE_URL}',
  '      - SITE_NAME=Fixture', '    depends_on: [db]', '    volumes:',
  '      - { type: volume, source: assets, target: /srv/assets }',
  '  db:', '    image: postgres:17', '    volumes: [data:/var/lib/postgresql/data]',
  'volumes:', '  assets:', '  data:', '',
].join('\r\n');
const definitionDigest = 'sha256:' + createHash('sha256').update(source).digest('hex');

test('a retained service carries its exact startup and reviewed managed PostgreSQL bindings', async () => {
  const { app, environment } = fixture();
  const text = [
    'services:', '  web:', '    image: ghcr.io/platfolio-fixtures/web:1.0.0@' + imageDigest,
    '    entrypoint: [/opt/service/bin/server]', '    command: [start]', '    expose: [8080]',
    '    environment: { DB_HOST: null, DB_PASSWORD: null }',
    '  db:', '    image: postgres:17',
  ].join('\n');
  const definition = { filename: 'compose.yaml', text };
  app.compose = { ...definition, digest: hashComposeDefinition(definition) };
  environment.mappings = { definitionDigest: app.compose.digest, services: [
    { service: 'web', runtime: 'container', exposure: 'https', containerPort: 8080, healthPath: '/readyz', volumes: [], inputs: [
      { input: 'DB_HOST', source: 'resource', service: 'db', output: 'host' },
      { input: 'DB_PASSWORD', source: 'resource', service: 'db', output: 'password' },
    ] },
    { service: 'db', runtime: 'managed_postgres', exposure: 'private', volumes: [], inputs: [] },
  ] };
  const compiled = compileHostingPlan(app, environment);
  assert.deepEqual(compiled.issues, []);
  const plan = compiled.plan!.environments[0]!;
  assert.equal(plan.services[0]!.command, '/opt/service/bin/server start');
  assert.equal(plan.databases[0]!.name, 'db');
  const images = [{ service: 'web', repository: 'ghcr.io/platfolio-fixtures/web', digest: imageDigest }];
  const meta = { name: 'fixture-web', title: 'Fixture', version: '1.0.0', summary: 'Fixture' };
  const recipe = portableInstallRecipe(text, plan, images, meta);
  const bundle = approvedInstallBundle(recipe, images);
  const acquired = marketplaceBundleManifest(bundle, [images[0]!.repository + '@' + imageDigest], 'shared-service', '1.0.0', true);
  assert.equal(acquired.manifest.spec.services.web!.start, plan.services[0]!.command);
  assert.equal(acquired.manifest.spec.services.web!.healthPath, '/readyz');
  assert.deepEqual(acquired.dependencies, [{ id: 'db', capability: 'postgresql@1', modes: ['managed'], inputs: [
    { service: 'web', input: 'DB_HOST', output: 'host' }, { service: 'web', input: 'DB_PASSWORD', output: 'password' },
  ] }]);
  assert.deepEqual(acquired.inventory, []);
  const release = acquiredDeployment({
    receipt: { releaseId: 'fixture-release', pin: { kind: 'release', digest: imageDigest, recipeDigest: recipe.digest, images } },
    acquisition: { variant: 'shared-service', release: { platformId: 'fixture-web', version: meta.version,
      installer: retainedPublicationInstaller, images: [images[0]!.repository + '@' + imageDigest], bundle } },
  } as Parameters<typeof acquiredDeployment>[0]);
  await withHosting({}, async ({ deploymentDependencies }) => {
    const buyer = compileAcquiredPlan({ ...app, acquisition: {
      releaseId: 'fixture-release', receiptId: 'fixture-receipt', recipeDigest: recipe.digest,
    } }, { ...environment, mappings: {
      definitionDigest: recipe.digest, dependencies: [{ id: 'db', mode: 'managed' }],
      services: [{ service: 'web', runtime: 'container', exposure: 'https', volumes: [], inputs: [] }],
    } }, release, 'railway', deploymentDependencies);
    assert.deepEqual(buyer.issues, []);
    assert.equal(buyer.plan?.environments[0]?.services[0]?.command, plan.services[0]!.command);
    assert.deepEqual(buyer.plan?.environments[0]?.services[0]?.references, plan.services[0]!.references);
  });
  const modified = structuredClone(plan);
  modified.services[0]!.command = '/opt/service/bin/server different';
  assert.throws(() => portableInstallRecipe(text, modified, images, meta), /startup/);
  const shell = recipe.compose.replace('    command:\n      - start', '    command:\n      - start; echo private');
  assert.notEqual(shell, recipe.compose);
  assert.throws(() => approvedInstallBundle({ ...recipe, compose: shell, digest: installRecipeDigest(shell, recipe.inputs) }, images), /startup/);
});

test('a pinned dependency owns its input and provisions managed PostgreSQL through the Cordis capability', async () => {
  const { app, environment } = fixture();
  const text = [
    'services:', '  web:', '    image: ghcr.io/platfolio-fixtures/web:0.1.0@' + imageDigest,
    '    expose: [9090]', '    environment:', '      MY_DB_PASSWORD: null', '      MY_DB_HOST: null',
    'x-platfolio:', '  dependencies:', '    - id: postgres', '      capability: postgresql@1',
    '      modes: [managed]', '      inputs:',
    '        - { service: web, input: MY_DB_PASSWORD, output: password }',
    '        - { service: web, input: MY_DB_HOST, output: host }',
  ].join('\n');
  const definition = { filename: 'compose.yaml', text };
  app.compose = { ...definition, digest: hashComposeDefinition(definition) };
  environment.mappings = {
    definitionDigest: app.compose.digest, dependencies: [{ id: 'postgres', mode: 'managed' }],
    services: [{ service: 'web', runtime: 'container', exposure: 'https', containerPort: 9090, inputs: [], volumes: [] }],
  };
  await withHosting({}, async ({ deploymentDependencies }) => {
    const { issues, plan } = compileHostingPlan(app, environment, undefined, false, 'railway', deploymentDependencies);
    assert.deepEqual(issues, []);
    assert.ok(plan);
    const placement = plan.environments[0]!;
    assert.deepEqual(placement.databases, [{ name: 'postgres', kind: 'postgres' }]);
    assert.deepEqual(placement.services[0]!.references, [
      { variable: 'MY_DB_PASSWORD', database: 'postgres', output: 'POSTGRES_PASSWORD' },
      { variable: 'MY_DB_HOST', database: 'postgres', output: 'PGHOST' },
    ]);
    assert.deepEqual(placement.services[0]!.secrets, []);
    assert.deepEqual(placement.services[0]!.env, []);
    const images = [{ service: 'web', repository: 'ghcr.io/platfolio-fixtures/web', digest: imageDigest }];
    const recipe = portableInstallRecipe(text, placement, images, { name: 'fixture-web', title: 'Fixture', version: '1.0.0', summary: 'Fixture' });
    assert.deepEqual(recipe.inputs.map(({ kind }) => kind), ['service_binding', 'service_binding']);
    const bundle = approvedInstallBundle(recipe, images);
    const exact = marketplaceBundleManifest(bundle, [images[0]!.repository + '@' + imageDigest], 'hosted-application', '1.0.0', true);
    assert.deepEqual(exact.inventory, []);
    assert.equal(exact.dependencies[0]!.capability, 'postgresql@1');
    assert.deepEqual(exact.manifest.spec.services.web!.env, {});
    assert.throws(() => marketplaceBundleManifest(bundle, [images[0]!.repository + '@' + imageDigest], 'hosted-application'), /reviewed portable release/);

    const mapped = environment.mappings.services[0]!;
    mapped.inputs.push({ input: 'MY_DB_PASSWORD', name: 'MY_DB_PASSWORD', source: 'secret' });
    assert.ok(compileHostingPlan(app, environment, undefined, false, 'railway', deploymentDependencies).issues.length);
  });
});

const cacheAdapter = {
  moduleDigest: imageDigest,
  dependency: { capability: 'cache@1', modes: ['shared', 'bundled'], providers: ['railway'],
    outputs: { token: 'secret' }, async prepare() { throw new Error('Planning never executes an adapter'); } },
} satisfies DeploymentDependencyRegistration;
const identityAdapter = {
  moduleDigest: imageDigest,
  dependency: { capability: 'external-identity@1', modes: ['shared'], providers: ['railway'], callback: true,
    outputs: { issuer: 'value', 'client-id': 'value' }, async prepare() { throw new Error('Planning never executes an adapter'); } },
} satisfies DeploymentDependencyRegistration;

test('the reviewed cache mode controls whether the private companion is placed', async () => {
  const { app, environment } = fixture();
  const image = 'ghcr.io/platfolio-fixtures/cache:1.0.0@' + imageDigest;
  const text = [
    'services:', '  web:', '    image: ghcr.io/platfolio-fixtures/web:0.1.0@' + imageDigest,
    '    expose: [9090]', '    environment:', '      CONTENT_TOKEN: null',
    '  cache:', '    image: ' + image, '    expose: [4000]', '    volumes: [tree-data:/var/lib/cache]',
    '    environment: { FIXTURE_CACHE_BOOTSTRAP: v1 }',
    '    x-platfolio: { public: false, healthPath: /api/v1/ready }',
    '    healthcheck: { test: ["CMD", "curl", "-fsS", "http://127.0.0.1:4000/api/v1/ready"] }',
    'volumes: { tree-data: {} }', 'x-platfolio:', '  dependencies:', '    - id: content',
    '      capability: cache@1', '      modes: [shared, bundled]', '      bundledService: cache',
    '      inputs:', '        - { service: web, input: CONTENT_TOKEN, output: token }',
  ].join('\n');
  const definition = { filename: 'compose.yaml', text };
  app.compose = { ...definition, digest: hashComposeDefinition(definition) };
  environment.mappings = {
    definitionDigest: app.compose.digest, dependencies: [{ id: 'content', mode: 'bundled' }],
    services: [
      { service: 'web', runtime: 'container', exposure: 'https', containerPort: 9090, inputs: [], volumes: [] },
      { service: 'cache', runtime: 'container', exposure: 'private', containerPort: 4000, inputs: [],
        volumes: [{ volume: 'tree-data', storage: 'new' }] },
    ],
  };
  await withHosting({}, async ({ deploymentDependencies }) => {
    const blocked = compileHostingPlan(app, environment, undefined, false, 'railway', deploymentDependencies);
    assert.deepEqual(blocked.issues, [{
      code: 'unsupported_capability', field: 'dependencies.content',
      message: 'No installation worker adapter is available for cache@1 in bundled mode.',
    }]);
    assert.deepEqual(blocked.dependencyPlacements ?? [], []);
  });
  await withHosting({ deploymentDependencies: [cacheAdapter] }, async ({ deploymentDependencies }) => {
    const compile = () => compileHostingPlan(app, environment, undefined, false, 'railway', deploymentDependencies);
    const bundled = compile();
    assert.deepEqual(bundled.issues, []);
    assert.deepEqual(bundled.dependencyPlacements?.[0]?.placement, { mode: 'bundled', service: 'cache' });
    assert.equal(bundled.plan?.environments[0]?.volumes?.[0]?.service, 'cache');
    assert.deepEqual(bundled.plan?.environments[0]?.services.find(({ name }) => name === 'web')?.secrets, []);
    const bundledPlacement = bundled.plan!.environments[0]!;
    const images = bundledPlacement.services.map(({ name, image, digest }) => ({ service: name, repository: image, digest }));
    const recipe = portableInstallRecipe(text, bundledPlacement, images,
      { name: 'fixture-web', title: 'Fixture', version: '1.0.0', summary: 'Fixture' });
    const bundle = approvedInstallBundle(recipe, images);
    const acquired = marketplaceBundleManifest(bundle, images.map(({ repository, digest }) => repository + '@' + digest),
      'hosted-application', '1.0.0', true);
    assert.deepEqual(acquired.inventory, []);
    assert.equal(acquired.manifest.spec.services.cache?.healthPath, '/api/v1/ready');
    assert.equal(acquired.manifest.spec.services.cache?.env.FIXTURE_CACHE_BOOTSTRAP, 'v1');
    environment.mappings.dependencies = [{ id: 'content', mode: 'shared', serviceRequestId: 'approved-request' }];
    const shared = compile();
    assert.deepEqual(shared.issues, []);
    assert.deepEqual(shared.dependencyPlacements?.[0]?.placement, { mode: 'shared', requestId: 'approved-request', omittedImage: image });
    assert.deepEqual(shared.plan?.environments[0]?.services.map(({ name }) => name), ['web']);
    assert.deepEqual(shared.plan?.environments[0]?.volumes ?? [], []);
  });
});

test('a shared OIDC dependency reserves the exact callbacks and owns the application inputs', async () => {
  const { app, environment } = fixture();
  const text = [
    'services:', '  web:', '    image: ghcr.io/platfolio-fixtures/web:0.1.0@' + imageDigest,
    '    expose: [9090]', '    environment: { APP_ISSUER: null, APP_CLIENT: null }',
    'x-platfolio:', '  dependencies:', '    - id: identity', '      capability: external-identity@1',
    '      modes: [shared]', '      callbackPaths: [/auth/callback, /auth/identity/callback]', '      inputs:',
    '        - { service: web, input: APP_ISSUER, output: issuer }',
    '        - { service: web, input: APP_CLIENT, output: client-id }',
  ].join('\n');
  const definition = { filename: 'compose.yaml', text };
  app.compose = { ...definition, digest: hashComposeDefinition(definition) };
  environment.mappings = { definitionDigest: app.compose.digest,
    dependencies: [{ id: 'identity', mode: 'shared', serviceRequestId: 'approved-identity' }],
    services: [{ service: 'web', runtime: 'container', exposure: 'https', containerPort: 9090, inputs: [], volumes: [] }] };
  await withHosting({ deploymentDependencies: [identityAdapter] }, async ({ deploymentDependencies }) => {
    const compile = () => compileHostingPlan(app, environment, undefined, false, 'railway', deploymentDependencies);
    const compiled = compile();
    assert.deepEqual(compiled.issues, []);
    assert.deepEqual(compiled.dependencyPlacements, [{ id: 'identity', capability: 'external-identity@1', adapterDigest: imageDigest,
      placement: { mode: 'shared', requestId: 'approved-identity' },
      callbackPaths: ['/auth/callback', '/auth/identity/callback'], inputs: [
        { service: 'web', input: 'APP_ISSUER', output: 'issuer' }, { service: 'web', input: 'APP_CLIENT', output: 'client-id' },
      ] }]);
    assert.deepEqual(compiled.plan?.environments[0]?.services[0]?.env, []);
    environment.mappings.services[0]!.inputs.push({ input: 'APP_ISSUER', source: 'secret', name: 'APP_ISSUER' });
    assert.ok(compile().issues.some(({ field }) => field === 'dependencies.identity'));
  });
});

function fixture() {
  const app: AppDraft = {
    id: randomUUID(), operationId: randomUUID(), teamId: 'fixture-team', authorId: 'fixture-owner',
    slug: 'fixture-web', displayName: 'Fixture web', kind: 'hosted_application',
    requestDigest: definitionDigest, inputDigest: definitionDigest, createdAt: new Date().toISOString(),
    compose: { filename: 'compose.yaml', text: source, digest: definitionDigest },
  };
  const environment: AppEnvironmentDraft = {
    appId: app.id, teamId: app.teamId, name: 'production', revision: '"fixture-revision"',
    mappings: { definitionDigest, connectionId: 'railway', services: [
      { service: 'web', runtime: 'container', exposure: 'https', containerPort: 9090,
        volumes: [{ volume: 'assets', storage: 'new' }],
        inputs: [{ input: 'DATABASE_URL', source: 'resource', service: 'db', output: 'connection_url' }] },
      { service: 'db', runtime: 'managed_postgres', exposure: 'private', inputs: [],
        volumes: [{ volume: 'data', storage: 'new' }] },
    ] },
  };
  return { app, environment };
}

test('the provider plan uses the selected Compose port, exact image and scoped storage wiring', () => {
  const { app, environment } = fixture();
  const result = compileHostingPlan(app, environment, () => assert.fail('CI build output cannot replace a declared image'));
  assert.deepEqual(result.issues, []);
  assert.ok(result.plan);
  assert.equal(result.plan.teamId, app.teamId);
  assert.equal(result.plan.instanceId, app.id);
  assert.equal(result.plan.environments.length, 1);
  const priorVersion = { ...result.plan, contract: '46.7.0' };
  assert.equal(matchesApprovedPlan(result.plan, priorVersion), true);
  assert.equal(matchesApprovedPlan({ ...result.plan, teamId: 'another-team' }, priorVersion), false);
  assert.equal(matchesApprovedPlan({ ...result.plan, environments: [] }, priorVersion), false);
  const [target] = result.plan.environments;
  assert.equal(target?.name, 'production');
  assert.deepEqual(target?.databases, [{ name: 'db', kind: 'postgres' }]);
  assert.deepEqual(target?.volumes, [{ name: 'assets', service: 'web', mountPath: '/srv/assets' }]);
  assert.equal(target?.services[0]?.digest, imageDigest);
  assert.equal(target?.domains[0]?.port, 9090);
  assert.deepEqual(target?.services[0]?.references, [{ variable: 'DATABASE_URL', database: 'db', output: 'DATABASE_URL' }]);
  assert.deepEqual(target?.services[0]?.env, [{ name: 'SITE_NAME', literal: 'Fixture' }]);
  assert.equal(app.compose?.text, source);
});

test('deployment uses an authored text fallback without asking for the value', () => {
  const { app, environment } = fixture();
  const text = source.replace('SITE_NAME=Fixture', 'SITE_NAME=${SITE_NAME:-Fractal Workspace}');
  const digest = 'sha256:' + createHash('sha256').update(text).digest('hex');
  app.compose = { filename: 'compose.yaml', text, digest };
  environment.mappings.definitionDigest = digest;
  const result = compileHostingPlan(app, environment);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.plan?.environments[0]?.services[0]?.env, [{ name: 'SITE_NAME', literal: 'Fractal Workspace' }]);
});

test('only unresolved Compose inputs need values and credential references go through Vault', () => {
  const { app, environment } = fixture();
  const text = source.replace('      - SITE_NAME=Fixture', [
    '      - SITE_NAME=${SITE_NAME:-Fractal Workspace}',
    '      - SITE_REGION=${SITE_REGION:?Choose a region}',
    '      - SITE_TAGLINE=',
    '      - APP_CONNECTION=${DB_PASSWORD}',
  ].join('\r\n'));
  const digest = 'sha256:' + createHash('sha256').update(text).digest('hex');
  app.compose = { filename: 'compose.yaml', text, digest };
  environment.mappings.definitionDigest = digest;
  const inputs = configurationInputs(withDiscoveredInputs(environment, app));
  assert.deepEqual([...inputs.variables], [['SITE_REGION', new Set(['web'])]]);
  assert.deepEqual(inputs.secrets, [{ name: 'APP_CONNECTION', service: 'web', kind: 'secret' }]);
  assert.equal(compileHostingPlan(app, environment).issues[0]?.field, 'services.web.environment.SITE_REGION');

  environment.nonsecretValues = [{ name: 'SITE_REGION', value: 'us-east' }];
  const result = compileHostingPlan(app, environment);
  assert.deepEqual(result.issues, []);
  const web = result.plan?.environments[0]?.services[0];
  assert.deepEqual(web?.env, [{ name: 'SITE_NAME', literal: 'Fractal Workspace' }, { name: 'SITE_TAGLINE', literal: '' },
    { name: 'SITE_REGION', literal: 'us-east' }]);
  assert.deepEqual(web?.secrets, [{ name: 'APP_CONNECTION', source: 'customer-held' }]);

  const inline = text.replace('${DB_PASSWORD}', '${DB_PASSWORD:-fixture-secret-value}');
  const inlineDigest = 'sha256:' + createHash('sha256').update(inline).digest('hex');
  app.compose = { filename: 'compose.yaml', text: inline, digest: inlineDigest };
  environment.mappings.definitionDigest = inlineDigest;
  const rejected = compileHostingPlan(app, environment);
  assert.equal(rejected.plan, undefined);
  assert.equal(rejected.issues[0]?.field, 'services.web.environment.APP_CONNECTION');
  assert.equal(JSON.stringify(rejected).includes('fixture-secret-value'), false);
});

test('a hosted plan keeps numeric Compose defaults and prefers reviewed input values', () => {
  const { app, environment } = fixture();
  const text = source.replace('      - SITE_NAME=Fixture', '      - AUTH_TOKEN_CACHE_TTL_MS=${AUTH_TOKEN_CACHE_TTL_MS:-5000}');
  const digest = 'sha256:' + createHash('sha256').update(text).digest('hex');
  const target = { ...environment, mappings: { ...environment.mappings, definitionDigest: digest } };
  const plan = () => compileHostingPlan({ ...app, compose: { filename: 'compose.yaml', text, digest } }, target);
  const defaulted = plan();
  assert.deepEqual(defaulted.issues, []);
  assert.deepEqual(defaulted.plan?.environments[0]?.services[0]?.env, [{ name: 'AUTH_TOKEN_CACHE_TTL_MS', literal: '5000' }]);

  target.mappings.services[0]!.inputs.push({ input: 'AUTH_TOKEN_CACHE_TTL_MS', source: 'variable', name: 'AUTH_TOKEN_CACHE_TTL_MS' });
  Object.assign(target, { nonsecretValues: [{ name: 'AUTH_TOKEN_CACHE_TTL_MS', value: '6000' }] });
  const configured = plan();
  assert.deepEqual(configured.issues, []);
  assert.deepEqual(configured.plan?.environments[0]?.services[0]?.env, [{ name: 'AUTH_TOKEN_CACHE_TTL_MS', literal: '6000' }]);
});

test('the planner refuses stale scope and missing inputs', () => {
  const { app, environment } = fixture();
  for (const target of [
    { ...environment, teamId: 'other-team' },
    { ...environment, mappings: { ...environment.mappings, definitionDigest: imageDigest } },
    { ...environment, mappings: { ...environment.mappings, services: [
      { ...environment.mappings.services[0]!, inputs: [] }, environment.mappings.services[1]!,
    ] } },
  ]) {
    const result = compileHostingPlan(app, target);
    assert.equal(result.plan, undefined);
    assert.ok(result.issues.length);
  }
});

test('reviewed Compose placements omit local services and run the declared migration on the exact web image', () => {
  const { app, environment } = fixture();
  const image = 'ghcr.io/platfolio-fixtures/web:0.1.0@' + imageDigest;
  const raw = [
    'x-db: &db-env', '  PGHOST: ${PGHOST}', '  PGDATABASE: ${PGDATABASE}', '  PGUSER: ${PGUSER}', '  PGPASSWORD: ${PGPASSWORD}',
    'services:', '  web:', '    image: ' + image, '    expose: [8080]', '    environment: { <<: *db-env }',
    '    mem_limit: 512m', '    memswap_limit: 512m', '    extra_hosts: [host.docker.internal:host-gateway]',
    '    depends_on:', '      db: { condition: service_healthy }', '      mail: { condition: service_started }',
    '      migrate: { condition: service_completed_successfully }',
    '  migrate:', '    image: ' + image, '    command: [node, "prepare db.mjs"]',
    '    environment: *db-env', '    depends_on: { db: { condition: service_healthy } }',
    '  mail: { image: ' + image + ' }', '  db: { image: postgres:17, memswap_limit: 384m }',
  ].join('\n');
  const mappings: AppEnvironmentDraft['mappings']['services'] = [
    { service: 'web', runtime: 'container', exposure: 'https', containerPort: 8080, volumes: [],
      omitDevelopmentSettings: ['memswap_limit', 'extra_hosts'],
      inputs: [['PGHOST', 'host'], ['PGDATABASE', 'database'], ['PGUSER', 'username'], ['PGPASSWORD', 'password']]
        .map(([input, output]) => ({ input: input!, output: output as 'host' | 'database' | 'username' | 'password', source: 'resource', service: 'db' })) },
    { service: 'db', runtime: 'managed_postgres', exposure: 'private', volumes: [], inputs: [], omitDevelopmentSettings: ['memswap_limit'] },
    { service: 'mail', runtime: 'container', exposure: 'private', volumes: [], inputs: [], placement: { kind: 'omit' } },
    { service: 'migrate', runtime: 'container', exposure: 'private', volumes: [], inputs: [],
      placement: { kind: 'pre_deploy', consumerService: 'web' } },
  ];
  function compile(text: string, services = mappings) {
    const digest = 'sha256:' + createHash('sha256').update(text).digest('hex');
    return compileHostingPlan({ ...app, compose: { filename: 'compose.yaml', text, digest } },
      { ...environment, mappings: { ...environment.mappings, definitionDigest: digest, services } });
  }
  const result = compile(raw);
  assert.deepEqual(result.issues, []);
  const target = result.plan?.environments[0];
  assert.deepEqual(target?.services.map(({ name }) => name), ['web']);
  assert.deepEqual(target?.databases, [{ name: 'db', kind: 'postgres' }]);
  assert.equal(target?.services[0]?.digest, imageDigest);
  assert.equal(target?.services[0]?.preDeployCommand, "node 'prepare db.mjs'");
  assert.equal(target?.services[0]?.limits.memoryMB, 512);
  assert.deepEqual(target?.services[0]?.references?.map(({ output }) => output), ['PGHOST', 'POSTGRES_DB', 'POSTGRES_USER', 'POSTGRES_PASSWORD']);
  assert.notEqual(compile(raw.replace('prepare db.mjs', 'prepare-next.mjs')).plan?.planHash, result.plan?.planHash);
  assert.equal(compile(raw.replace('mem_limit: 512m', 'mem_limit: -1024')).plan, undefined);
  assert.equal(compile(raw.replace('PGPASSWORD: ${PGPASSWORD}', 'PGPASSWORD: ${PGPASSWORD:-local-placeholder}')).plan, undefined);
  assert.equal(compile(raw.replace('host.docker.internal:host-gateway', 'application.example.test:127.0.0.1')).plan, undefined);
  assert.equal(compile(raw.replace('    command: [node, "prepare db.mjs"]', '    command: [node, prepare.mjs]\n    volumes: [assets:/work]')).plan, undefined);
  assert.equal(compile(raw, mappings.map((mapping) => mapping.service === 'migrate' ? { ...mapping, placement: { kind: 'omit' } } : mapping)).plan, undefined);
});

test('readiness overrides are same-service paths bound to the reviewed plan', () => {
  const { app, environment } = fixture();
  const original = compileHostingPlan(app, environment).plan!;
  const [web] = environment.mappings.services;
  const setPath = (healthPath: string) => { environment.mappings.services[0] = { ...web!, healthPath }; };
  for (const path of ['https://elsewhere.test/', '//elsewhere.test/', '/a/../b', '/./a', '/%2e%2e', '/a?x=1', '/a#x', '/a\\b', '/a\n']) {
    setPath(path);
    assert.equal(AppHostingMappingsSchema.safeParse(environment.mappings).success, false, path);
  }
  setPath('/realms/master');
  assert.equal(AppHostingMappingsSchema.safeParse(environment.mappings).success, true);
  const changed = compileHostingPlan(app, environment).plan!;
  assert.equal(changed.environments[0]?.services[0]?.healthPath, '/realms/master');
  assert.equal(changed.environments[0]?.services[0]?.digest, original.environments[0]?.services[0]?.digest);
  assert.equal(matchesApprovedPlan(changed, original), false);
  assert.equal(app.compose?.text, source);
  environment.mappings.services[0]!.exposure = 'private';
  assert.equal(compileHostingPlan(app, environment).issues[0]?.field, 'services.web.healthPath');
});

test('the owner reserves Shared Identity for the selected public service without changing Compose or provisioning a credential', () => {
  const { app, environment } = fixture();
  const ordinary = compileHostingPlan(app, environment).plan!;
  const selected = { ...environment.mappings.services[0]!, sharedIdentity: true } as const;
  environment.mappings.services[0] = selected;
  const configured = compileHostingPlan(app, environment);
  assert.deepEqual(configured.issues, []);
  const service = configured.plan?.environments[0]?.services[0];
  assert.equal(service?.sharedIdentity, true);
  assert.equal(service?.digest, imageDigest);
  assert.deepEqual(service?.env, ordinary.environments[0]?.services[0]?.env);
  assert.deepEqual(service?.secrets, []);
  assert.notEqual(configured.plan?.planHash, ordinary.planHash);
  assert.equal(app.compose?.text, source);

  environment.mappings.services[0] = { ...selected, exposure: 'private' };
  assert.ok(compileHostingPlan(app, environment).issues.some(({ field }) => field === 'services.web.sharedIdentity'));

  const conflict = source.replace('      - SITE_NAME=Fixture', '      - SITE_NAME=Fixture\r\n      - OIDC_ISSUER=https://existing.fixture.test');
  const digest = 'sha256:' + createHash('sha256').update(conflict).digest('hex');
  app.compose = { filename: 'compose.yaml', text: conflict, digest };
  environment.mappings = { ...environment.mappings, definitionDigest: digest, services: [selected, environment.mappings.services[1]!] };
  assert.ok(compileHostingPlan(app, environment).issues.some(({ field }) => field === 'services.web.sharedIdentity'));
});

test('a saved variable flows through the mapped Compose input while the pin and resource references stay intact', () => {
  const { app, environment } = fixture();
  const mapping = environment.mappings.services[0]!;
  mapping.inputs.push({ input: 'SITE_NAME', source: 'variable', name: 'PUBLIC_LABEL' });
  environment.nonsecretValues = [{ name: 'PUBLIC_LABEL', value: 'Fixture Studio' }];
  const updated = compileHostingPlan(app, environment);
  assert.deepEqual(updated.issues, []);
  const [service] = updated.plan!.environments[0]!.services;
  assert.deepEqual(service!.env, [{ name: 'SITE_NAME', literal: 'Fixture Studio' }]);
  assert.equal(service!.digest, imageDigest);
  assert.deepEqual(service!.references, [{ variable: 'DATABASE_URL', database: 'db', output: 'DATABASE_URL' }]);
  assert.equal(app.compose?.text, source);
});

test('Shared Identity accepts the app-owned account mapping and reserves worker-written inputs', () => {
  const { app, environment } = fixture();
  const web = environment.mappings.services[0]!;
  const name = 'OIDC_APP_ACCOUNTS';
  const value = JSON.stringify({ role: 'app-member', verificationAccount: 'fixture-member', accounts: [
    { id: 'fixture-member', identities: [{ issuer: 'https://identity.fixture.test/realms/apps', subject: 'fixture-subject' }] },
  ] });
  web.sharedIdentity = true;
  const applied = compileHostingPlan(app, environment).plan!;
  web.inputs.push({ input: name, source: 'variable', name });
  environment.nonsecretValues = [{ name, value }];

  const compiled = compileHostingPlan(app, environment);
  assert.deepEqual(compiled.issues, []);
  const service = compiled.plan!.environments[0]!.services[0]!;
  assert.equal(service.sharedIdentity, true);
  assert.equal(service.digest, imageDigest);
  assert.deepEqual(service.env.find((input) => input.name === name), { name, literal: value });
  assert.equal(app.compose?.text, source);

  const id = randomUUID();
  const scope = { teamId: app.teamId, appId: app.id, environment: 'production' } as const;
  const pin = { kind: 'source', digest: imageDigest, composeDigest: definitionDigest } as const;
  const target = { id: app.id, teamId: app.teamId, name: app.slug, provider: 'railway', workspaceId: 'fixture-workspace' } as const;
  const now = new Date().toISOString();
  const subject: Parameters<typeof configurationChange>[0] = { app, target, plan: applied, probe: undefined,
    pin: { environment: scope.environment, planHash: applied.planHash, projectId: 'fixture-project', verifiedAt: now,
      services: [{ name: 'web', digest: imageDigest, deploymentId: 'fixture-deployment' }] },
    matched: { pin,
      record: { ...scope, id, actorId: app.authorId, action: 'deploy', state: 'succeeded', revision: 1, attempts: 1, createdAt: now, updatedAt: now },
      review: { kind: 'deployment', mappingRevision: environment.revision, providerPlan: applied,
        plan: { id, digest: definitionDigest, approval: 'human', blockers: [], changes: [], expiresAt: now,
          action: 'deploy', scope: { ...scope, installationId: app.id } } } } };
  const change = configurationChange(subject, environment, name, 'web');
  assert.deepEqual(change?.planned, { name, value });
  assert.deepEqual(change?.providerPlan.environments[0]?.volumes, applied.environments[0]?.volumes);
  assert.equal(change?.container.digest, imageDigest);
  assert.equal(configurationChange(subject, environment, name, 'db'), undefined);

  for (const reserved of ['OIDC_CLIENT_SECRET', 'OIDC_SUCCESSOR_CHECK']) {
    web.inputs.push({ input: reserved, source: 'secret', name: reserved });
    assert.equal(compileHostingPlan(app, environment).plan, undefined);
    web.inputs.pop();
  }
});

test('a portless worker keeps its mount and exact built image without HTTP ingress or a probe', () => {
  const { app, environment } = fixture();
  const text = 'services:\n  queue:\n    build: .\n    volumes: [jobs:/var/lib/jobs]\nvolumes:\n  jobs:\n';
  const digest = 'sha256:' + createHash('sha256').update(text).digest('hex');
  app.compose = { filename: 'compose.yaml', digest, text };
  environment.mappings = { definitionDigest: digest, connectionId: 'railway', services: [
    { service: 'queue', runtime: 'container', exposure: 'private', inputs: [], volumes: [{ volume: 'jobs', storage: 'new' }] },
  ] };
  const image = 'ghcr.io/platfolio-fixtures/queue:verified';
  const result = compileHostingPlan(app, environment, (name) => name === 'queue' ? image + '@' + imageDigest : undefined);
  assert.deepEqual(result.issues, []);
  assert.ok(result.plan);
  const [placement] = result.plan.environments;
  assert.ok(placement);
  assert.deepEqual(placement.domains, []);
  assert.deepEqual(placement.volumes, [{ name: 'jobs', service: 'queue', mountPath: '/var/lib/jobs' }]);
  const [service] = placement.services;
  assert.equal(service?.digest, imageDigest);
  assert.equal(service?.port, undefined);
  assert.equal(service?.healthPath, undefined);
  assert.equal(app.compose.text, text);
  const invalid = { ...result.plan, environments: [{ ...placement,
    domains: [{ host: 'queue.example.com', service: 'queue', port: 8080, verificationName: 'queue-verify' }],
  }] };
  assert.ok(planIssues(invalid).some(({ code }) => code === 'domain-port-mismatch'));
});

test('a UDP-only container can run privately and cannot become an HTTPS target', () => {
  const { app, environment } = fixture();
  const text = `services:\n  worker:\n    image: ghcr.io/platfolio-fixtures/worker:0.1.0@${imageDigest}\n    ports: ["5353:53/udp"]\n`;
  const digest = 'sha256:' + createHash('sha256').update(text).digest('hex');
  app.compose = { filename: 'compose.yaml', digest, text };
  environment.mappings = { definitionDigest: digest, connectionId: 'railway', services: [
    { service: 'worker', runtime: 'container', exposure: 'private', inputs: [], volumes: [] },
  ] };
  const privatePlan = compileHostingPlan(app, environment);
  assert.deepEqual(privatePlan.issues, []);
  assert.deepEqual(privatePlan.plan?.environments[0]?.domains, []);
  assert.equal(privatePlan.plan?.environments[0]?.services[0]?.port, undefined);
  environment.mappings.services[0] = { ...environment.mappings.services[0]!, exposure: 'https', containerPort: 53 };
  const publicPlan = compileHostingPlan(app, environment);
  assert.equal(publicPlan.plan, undefined);
  assert.ok(publicPlan.issues.some(({ field, message }) => field === 'services.worker.port' && message.includes('TCP')));
  assert.equal(app.compose.text, text);
});

test('a selected volume is pinned by ID beside the original Compose and changes the approved plan hash', () => {
  const { app, environment } = fixture();
  const compilation = (resourceId: string) => compileHostingPlan(app, { ...environment, mappings: {
    ...environment.mappings, services: [
      { ...environment.mappings.services[0]!, volumes: [{ volume: 'assets', storage: 'existing', resourceId }] },
      environment.mappings.services[1]!,
    ],
  } });
  const primary = compilation('volume-one');
  const secondary = compilation('volume-two');
  assert.deepEqual(primary.issues, []);
  assert.deepEqual(primary.plan?.environments[0]?.volumes, [
    { service: 'web', name: 'assets', mountPath: '/srv/assets', existingVolumeId: 'volume-one' },
  ]);
  assert.notEqual(primary.plan?.planHash, secondary.plan?.planHash);
  assert.equal(sameDeploymentRecipe(compileHostingPlan(app, environment).plan?.environments[0], primary.plan?.environments[0]), true);
  assert.equal(sameDeploymentRecipe(primary.plan?.environments[0], secondary.plan?.environments[0]), false);
  assert.equal(app.compose?.text, source);
});

test('a private bundled PostgreSQL service uses its Vault password for the app connection', () => {
  const { app, environment } = fixture();
  const text = source.replace('image: postgres:17',
    'image: docker.io/library/postgres:17@' + imageDigest + '\n    expose: [5432]\n    environment:\n      POSTGRES_DB: app\n      POSTGRES_PASSWORD: ${DB_PASSWORD}');
  const digest = 'sha256:' + createHash('sha256').update(text).digest('hex');
  app.compose = { filename: 'compose.yaml', text, digest };
  const [web, db] = environment.mappings.services;
  environment.mappings = { ...environment.mappings, definitionDigest: digest, services: [
    { ...web!, inputs: [] },
    { ...db!, runtime: 'container', inputs: [{ input: 'POSTGRES_PASSWORD', source: 'secret', name: 'POSTGRES_PASSWORD' }] },
  ] };
  const plan = compileHostingPlan(app, environment);
  assert.deepEqual(plan.issues, []);
  const [consumer, database] = plan.plan!.environments[0]!.services;
  assert.deepEqual(consumer?.bundledPostgres, { service: 'db', username: 'postgres', database: 'app' });
  assert.deepEqual(consumer?.secrets, []);
  assert.deepEqual(database?.secrets, [{ name: 'POSTGRES_PASSWORD', source: 'customer-held' }]);
  assert.equal(database?.healthPath, undefined);
  const images = plan.plan!.environments[0]!.services.map(({ name, digest: pin }) =>
    ({ service: name, repository: 'registry.fixture.test/artifacts/' + name, digest: pin }));
  const recipe = portableInstallRecipe(text, plan.plan!.environments[0]!, images,
    { name: 'fixture-web', version: '1.2.3', title: 'Fixture', summary: 'Fixture' });
  assert.deepEqual(recipe.inputs, [{ service: 'db', name: 'POSTGRES_PASSWORD', kind: 'secret', required: true }]);
  const acquired = marketplaceBundleManifest(approvedInstallBundle(recipe, images),
    images.map(({ repository, digest: pin }) => repository + '@' + pin), 'hosted-application', '1.2.3', true);
  const buyer = buildPlan(acquired.manifest, { instanceId: randomUUID(), teamId: 'buyer-team',
    provider: 'railway', environment: 'production', domains: 'generated-public', inventory: acquired.inventory });
  assert.deepEqual(planIssues(buyer), []);
  assert.deepEqual(buyer.environments[0]?.services[0]?.bundledPostgres, consumer?.bundledPostgres);
  assert.deepEqual(buyer.environments[0]?.services[1]?.secrets, [{ name: 'POSTGRES_PASSWORD', source: 'preserve' }]);


  environment.mappings.services[0]!.inputs.push({ input: 'DATABASE_URL', source: 'secret', name: 'DATABASE_URL' });
  const external = compileHostingPlan(app, environment).plan!.environments[0]!.services[0];
  assert.equal(external?.bundledPostgres, undefined);
  assert.deepEqual(external?.secrets, [{ name: 'DATABASE_URL', source: 'customer-held' }]);

  environment.mappings.services[0]!.inputs = [];
  environment.mappings.services[1]!.exposure = 'https';
  environment.mappings.services[1]!.containerPort = 5432;
  assert.equal(compileHostingPlan(app, environment).plan, undefined);
});


test('reviewed hosted defaults bind the Compose file and prefer saved workspace values', () => {
  const { app, environment } = fixture();
  const text = [
    'platform: { resources: { database: { name: db, kind: postgres } } }',
    'services:',
    '  web:',
    '    hosting:',
    '      public: true',
    '      healthPath: /readyz',
    '      references: [{ variable: DATABASE_URL, database: db }]',
    '      environmentValues: { staging: { SITE_NAME: Staged value } }',
    '    compose: { environment: { SITE_NAME: Maintainer value } }',
  ].join('\n');
  assert.equal(validateMaintainerHosting(text, source), undefined);
  const raw = { filename: 'hosting.yaml', text, digest: 'sha256:' + createHash('sha256').update(text).digest('hex') };
  const input = { filename: 'compose.yaml', text: source, hostingDefaults: raw, versioned: true as const };
  const digest = hashComposeDefinition(input);
  assert.notEqual(digest, definitionDigest);
  assert.notEqual(digest, hashComposeDefinition({ ...input, hostingDefaults: { ...raw, text: text + '\n' } }));
  app.compose = { ...input, digest };
  const target = (name: string, workspaceValue?: string) => {
    const settings = maintainerHosting(app, name)!;
    return compileHostingPlan(app, { ...environment, name, mappings: { ...environment.mappings, definitionDigest: digest,
      services: settings.services }, ...(workspaceValue ? { nonsecretValues: [{ name: 'SITE_NAME', value: workspaceValue }] } : {}) });
  };
  const stages = [target('production'), target('staging'), target('staging', 'Workspace value')];
  assert.deepEqual(stages.map(({ issues }) => issues), [[], [], []]);
  assert.deepEqual(stages.map(({ plan }) => plan?.environments[0]?.services[0]?.env.find(({ name }) => name === 'SITE_NAME')?.literal),
    ['Maintainer value', 'Staged value', 'Workspace value']);
  assert.equal(stages[0]?.plan?.environments[0]?.services[0]?.healthPath, '/readyz');
  assert.deepEqual(stages[0]?.plan?.environments[0]?.databases, [{ name: 'db', kind: 'postgres' }]);
  const credential = text.replace('SITE_NAME: Maintainer value', 'DATABASE_URL: postgres://fixture:unreviewed-value@db/work');
  const error = validateMaintainerHosting(credential, source);
  assert.match(error ?? '', /named Vault input/);
  assert.equal(error?.includes('unreviewed-value'), false);
});

test('a reviewed image update can add just the managed provisioner credential to its public service', () => {
  const before = samplePlan().environments[0]!;
  const service = before.services[0]!;
  const candidate = structuredClone(before);
  candidate.services[0]!.digest = 'sha256:' + 'ae'.repeat(32);
  candidate.services[0]!.secrets.push({ name: sharedCredentialProvisionerInput, source: 'customer-held' });
  assert.equal(credentialProviderUpgrade(before, candidate), service.name);
  assert.equal(credentialProviderUpgrade(candidate, candidate), undefined);
  const privateService = { ...candidate, domains: [] };
  assert.equal(credentialProviderUpgrade(before, privateService), undefined);
  const changedConfiguration = structuredClone(candidate);
  changedConfiguration.services[0]!.secrets.push({ name: 'UNREVIEWED_VALUE', source: 'customer-held' });
  assert.equal(credentialProviderUpgrade(before, changedConfiguration), undefined);
});

test('an acquired stable update can replace a retained prerelease through the normal release review', () => {
  assert.equal(isNewerPlatformVersion('0.1.0', '0.0.0-rehearsal.6f4f644.oci'), true);
  assert.equal(isNewerPlatformVersion('0.1.0', '0.1.0-rc.12'), true);
  assert.equal(isNewerPlatformVersion('0.1.0-rc.12', '0.1.0-rc.2'), true);
  assert.equal(isNewerPlatformVersion('0.1.0-rc.12', '0.1.0'), false);
  assert.equal(isNewerPlatformVersion('0.1.0+rebuilt', '0.1.0'), false);
  assert.equal(isNewerPlatformVersion('0.1.0', 'custom-version'), false);
});

test('a retained portable release adds only the managed credential to an already deployed service', () => {
  const { app, environment } = fixture();
  const compile = (version: string, digest: string, managed: boolean, publicService = true, optional = false) => {
    const extra = optional ? '    environment: { EXCHANGE_SECRET: "${EXCHANGE_SECRET:-}" }\n' : '';
    const compose = `services:\n  web:\n    image: ghcr.io/example/provider:${version}@${digest}\n    expose: [9090]\n${extra}    x-platfolio: { public: true, healthPath: /readyz }\n`;
    const definition = { filename: 'compose.yaml', text: compose };
    const composeApp = { ...app, compose: { ...definition, digest: hashComposeDefinition(definition) } };
    const mapping = { service: 'web', runtime: 'container' as const, exposure: 'https' as const, containerPort: 9090,
      volumes: [], inputs: [{ input: 'APP_SECRET', name: 'APP_SECRET', source: 'secret' as const },
        ...(managed ? [{ input: sharedCredentialProvisionerInput, name: sharedCredentialProvisionerInput, source: 'secret' as const }] : [])] };
    const raw = compileHostingPlan(composeApp, { ...environment,
      mappings: { definitionDigest: composeApp.compose.digest, services: [mapping] } }, undefined, false, 'railway');
    assert.deepEqual(raw.issues, []);
    const repository = 'registry.example.com/approved/provider/web';
    const images = [{ service: 'web', repository, digest }];
    const recipe = portableInstallRecipe(compose, raw.plan!.environments[0]!, images,
      { name: 'provider', title: 'Provider', version, summary: 'Sample provider' });
    const releaseId = 'fixture-' + version;
    const receiptId = 'receipt-' + version;
    const release = acquiredDeployment({
      receipt: { id: receiptId, releaseId, pin: { kind: 'release', digest, recipeDigest: recipe.digest, images } },
      acquisition: { variant: 'shared-service', release: { platformId: 'provider', version, installer: retainedPublicationInstaller,
        images: [repository + '@' + digest], bundle: approvedInstallBundle(recipe, images) } },
    } as Parameters<typeof acquiredDeployment>[0]);
    return compileAcquiredPlan({ ...app, acquisition: { releaseId, receiptId, recipeDigest: recipe.digest } }, { ...environment,
      mappings: { definitionDigest: recipe.digest, services: [{ ...mapping, inputs: [], exposure: publicService ? 'https' : 'private' }] } }, release, 'railway');
  };
  const previous = compile('0.1.0', imageDigest, false);
  const nextDigest = 'sha256:' + 'ad'.repeat(32);
  const next = compile('0.2.0', nextDigest, true);
  assert.deepEqual(previous.issues, []);
  assert.deepEqual(next.issues, []);
  assert.deepEqual(next.plan?.environments[0]?.services[0]?.secrets, [
    { name: sharedCredentialProvisionerInput, source: 'customer-held' }, { name: 'APP_SECRET', source: 'preserve' },
  ]);
  assert.equal(credentialProviderUpgrade(previous.plan?.environments[0], next.plan?.environments[0]), 'web');
  assert.equal(compile('0.2.0', nextDigest, true, false).plan, undefined);

  const optional = compile('0.3.0', nextDigest, false, true, true);
  assert.deepEqual(optional.issues, []);
  assert.ok(optional.plan);
  const placement = optional.plan.environments[0]!;
  assert.deepEqual(placement.services[0]?.secrets, [
    { name: 'EXCHANGE_SECRET', source: 'preserve', required: false }, { name: 'APP_SECRET', source: 'preserve' },
  ]);
  assert.deepEqual(optionalSecretUpgrade(previous.plan?.environments[0], placement), [{ service: 'web', name: 'EXCHANGE_SECRET' }]);
  assert.equal(optionalSecretUpgrade(placement, previous.plan?.environments[0]), undefined);
  delete placement.services[0]!.secrets[0]!.required;
  assert.equal(optionalSecretUpgrade(previous.plan?.environments[0], placement), undefined);
});
