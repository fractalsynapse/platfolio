import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { buildPlan } from '../src/build-plan.ts';
import { inspectComposeSource, parseCompose, renderProdOverlay } from '../src/compose.ts';
import { marketplaceBundleManifest } from '../src/marketplace-bundle.ts';
import { validateManifest } from '../src/validate.ts';

// Digests that look like registry output. buildPlan refuses a single repeated character as a template
// placeholder (issue #84), so a fixture built from '2'.repeat(64) would trip the guard it means to exercise.
const DIGEST_WORKER = 'd41d8cd98f00b204e9800998ecf8427e'.repeat(2);
const DIGEST_PIN = '2c26b46b68ffc68ff99b453c1d304134'.repeat(2);
const DIGEST_OTHER = 'fcde3b7251fbb14751e63238b5c125a0'.repeat(2);

const BASE = `
name: demo
services:
  web:
    build: { context: . }
    expose: ["8080"]
    environment: { LOG_LEVEL: info }
    healthcheck:
      test: ["CMD", "curl", "-fsS", "http://127.0.0.1:8080/healthz"]
    volumes:
      - "cache:/data"
    depends_on: [worker]
    x-platfolio:
      public: true
      domains: [app.example.com]
      secrets: [{ name: APP_SECRET, source: preserve }]
      references: [{ variable: DATABASE_URL, database: db }]
  worker:
    image: ghcr.io/acme/worker:1.0.0@sha256:${DIGEST_WORKER}
    expose: ["9000"]
  db:
    image: postgres:16
    x-platfolio: { managed: postgres }
x-platfolio:
  metadata: { name: demo, version: 1.0.0, title: Demo, summary: A demo platform, kind: web, mode: development }
  environments:
    production: { enabled: true, branch: main }
    staging: { enabled: true, branch: staging }
    preview: { enabled: false }
  release: { registryImage: ghcr.io/acme/demo, tagPattern: "v*" }
`;

const overlay = (name = 'web', image = 'ghcr.io/acme/demo') =>
  renderProdOverlay(BASE, { [name]: { image, tag: '1.0.0', digest: `sha256:${DIGEST_PIN}` } });

const codes = (docs: string[]) => parseCompose(docs).issues.map((i) => i.code);

test('a marketplace recipe pairs an archived third-party image tag with its approved digest', () => {
  const metadata = '{name: demo, version: 1.0.0, title: Demo, summary: A hosted service, kind: web, mode: hosted}';
  const compose = `
services:
  web:
    image: ghcr.io/acme/demo:1.0.0
    expose: ["8080"]
    x-platfolio: {public: true}
x-platfolio:
  metadata: ${metadata}
`;
  const image = `registry.example.test/demo/web:release@sha256:${DIGEST_PIN}`;
  const bundle = { compose, inventory: '[]', offer: 'free' as const,
    deployment: { services: { web: image }, configuration: `platform: {metadata: ${metadata}}` } };
  assert.deepEqual(codes([compose]), ['compose-image-unpinned']);
  const { manifest } = marketplaceBundleManifest(bundle, [image], 'shared-service', '1.0.0');
  assert.equal(manifest.spec.services.web?.image, 'registry.example.test/demo/web:release');
  assert.equal(manifest.spec.services.web?.digest, `sha256:${DIGEST_PIN}`);
  const different = `registry.example.test/demo/web:release@sha256:${DIGEST_OTHER}`;
  assert.throws(() => marketplaceBundleManifest(bundle, [different], 'shared-service', '1.0.0'), /exactly the released image pins/);
});

test('the authored file alone refuses, and now says which half is missing (D54)', () => {
  // The label changed from `compose-image-unpinned` to `no-artifact` for a BUILT service, because the two cases
  // need different answers: an upstream image with no digest is a document defect, while a build with no
  // reported artifact means "run your pipeline once". Same refusal, sharper reason -- the assertion moved
  // because the message improved, not because the rule weakened.
  assert.deepEqual(codes([BASE]), ['no-artifact']);
  assert.match(parseCompose([BASE]).issues[0]!.message, /publish one/, 'the reason must name the action');
});

test('the generated overlay supplies the pin and the merge is clean', () => {
  const parsed = parseCompose([BASE, overlay()]);
  assert.deepEqual(parsed.issues, [], JSON.stringify(parsed.issues));
  const svc = parsed.manifest!.spec.services.web!;
  assert.equal(svc.image, 'ghcr.io/acme/demo:1.0.0');
  assert.equal(svc.digest, `sha256:${DIGEST_PIN}`);
  assert.equal(svc.healthPath, '/healthz', 'healthcheck URL parsed into the model');
  assert.equal(svc.port, 8080);
  assert.equal(svc.public, true);
  assert.deepEqual(svc.domains, ['app.example.com']);
  assert.deepEqual(svc.dependsOn, ['worker']);
  assert.equal(svc.build, undefined, '!reset removed the dev build from the hosted model');
  assert.equal(parsed.manifest!.spec.services.db, undefined, 'a managed service becomes a resource, not a container');
  assert.deepEqual(parsed.manifest!.spec.resources.database, { name: 'db', kind: 'postgres' });
  assert.deepEqual(validateManifest(parsed.manifest!), [], JSON.stringify(validateManifest(parsed.manifest)));
});

test('the Compose adapter preserves an explicit health dependency', () => {
  const customer = 'services:\n  web:\n    depends_on:\n      worker:\n        condition: service_healthy\n';
  const { manifest, issues } = parseCompose([BASE, overlay(), customer]);
  assert.deepEqual(issues, []);
  assert.ok(manifest);
  assert.deepEqual(manifest.spec.services.web?.dependsOn, ['worker']);
  assert.deepEqual(manifest.spec.services.web?.dependencyConditions, { worker: 'service_healthy' });
});

test('Compose fragments preserve inherited inputs and explicit overrides', () => {
  const authored = BASE.replace('name: demo', 'name: demo\nx-env: &database\n  PGHOST: db\n  APP_PASSWORD: ${APP_PASSWORD}\n  LOG_LEVEL: warn')
    .replace('    environment: { LOG_LEVEL: info }', '    environment:\n      <<: *database\n      LOG_LEVEL: info');
  const inspected = inspectComposeSource(authored);
  assert.deepEqual(inspected.issues, []);
  assert.deepEqual(inspected.services.find(({ name }) => name === 'web')?.inputs.sort(), ['APP_PASSWORD', 'LOG_LEVEL', 'PGHOST']);
  const { manifest, issues } = parseCompose([authored, overlay()]);
  assert.deepEqual(issues, []);
  assert.deepEqual(manifest?.spec.services.web?.env, { PGHOST: 'db', APP_PASSWORD: '${APP_PASSWORD}', LOG_LEVEL: 'info' });

  const unsafe = inspectComposeSource(authored.replace('${APP_PASSWORD}', 'fixture-inline-value'));
  const credential = unsafe.issues.find(({ path }) => path === 'services.web.environment.APP_PASSWORD');
  assert.equal(credential?.code, 'compose-inline-credential');
  assert.doesNotMatch(credential!.message, /fixture-inline-value/);

  const databaseDefault = inspectComposeSource(authored.replace('APP_PASSWORD: ${APP_PASSWORD}', 'PGPASSWORD: ${PGPASSWORD:-fixture-inline-value}'));
  const password = databaseDefault.issues.find(({ path }) => path === 'services.web.environment.PGPASSWORD');
  assert.equal(password?.code, 'compose-inline-credential');
  assert.doesNotMatch(password!.message, /fixture-inline-value/);
});

test('hosted Compose preserves default resource limits and a numeric token cache lifetime', () => {
  const authored = BASE.replace('    environment: { LOG_LEVEL: info }', [
    '    cpus: ${APP_CPU_LIMIT:-4.0}',
    '    mem_limit: ${APP_MEMORY_LIMIT:-4g}',
    '    environment:',
    '      AUTH_TOKEN_CACHE_TTL_MS: ${AUTH_TOKEN_CACHE_TTL_MS:-5000}',
  ].join('\n'));
  assert.deepEqual(inspectComposeSource(authored).issues, []);
  const { manifest, issues } = parseCompose([authored, overlay()]);
  assert.deepEqual(issues, []);
  assert.deepEqual(manifest?.spec.services.web?.limits, { cpu: 4, memoryMB: 4096 });

  const unsafe = authored.replace('${AUTH_TOKEN_CACHE_TTL_MS:-5000}', 'fixture-inline-value');
  assert.ok(inspectComposeSource(unsafe).issues.some(({ code }) => code === 'compose-inline-credential'));
  const conflicting = authored.replace('    mem_limit:', '    deploy: { resources: { limits: { cpus: 2 } } }\n    mem_limit:');
  assert.ok(parseCompose([conflicting, overlay()]).issues.some(({ code }) => code === 'compose-cpu-conflict'));
});

test('the overlay pins tag AND digest, because a bare digest is accepted and never deploys (E26)', () => {
  const text = overlay();
    assert.ok(text.includes(`image: ghcr.io/acme/demo:1.0.0@sha256:${DIGEST_PIN}`), text);
  assert.match(text, /build: !reset null/);
  assert.match(text, /do not edit by hand/);
});

test('the handover overlay keeps dependencies between pinned workloads', () => {
  const pin = { image: 'ghcr.io/acme/demo', tag: '1.0.0', digest: 'sha256:' + DIGEST_PIN };
  const service = 'services:\n  web:\n    image: nginx\n';
  const dependencies = '  worker:\n    image: postgres\n  dev-db:\n    image: postgres\n';
  const render = (dependsOn: string) =>
    renderProdOverlay(service + dependsOn + dependencies, { web: pin, worker: pin }, { includeOnlyPinned: true });
  const mapping = render('    depends_on:\n      worker: { condition: service_healthy }\n      dev-db: { condition: service_started }\n');
  assert.match(mapping, /depends_on: !override \{"worker":\{"condition":"service_healthy"\}\}/);
  const sequence = render('    depends_on: [worker, dev-db]\n');
  assert.match(sequence, /depends_on: !override \["worker"\]/);
  const inherited = renderProdOverlay('x-base: &base\n  depends_on: [worker, dev-db]\n' + service +
    '    <<: *base\n' + dependencies, { web: pin, worker: pin }, { includeOnlyPinned: true });
  assert.match(inherited, /depends_on: !override \["worker"\]/);
});

test('fields that cannot be honoured are refused by name, not dropped', () => {
  const withBad = BASE.replace('    expose: ["8080"]', '    expose: ["8080"]\n    env_file: [.env]\n    privileged: true\n    network_mode: host');
  const got = parseCompose([withBad, overlay()]);
  const refused = got.issues.map((i) => `${i.code}:${i.path.split('.').pop()}`);
  assert.ok(refused.includes('compose-unsupported:env_file'), JSON.stringify(refused));
  assert.ok(refused.includes('compose-unsupported:privileged'), JSON.stringify(refused));
  assert.ok(refused.includes('compose-unsupported:network_mode'), JSON.stringify(refused));

  // env_file specifically: Compose's convenience is values arriving from a file, which is the one thing
  // the custody model forbids. The refusal message has to carry the alternative.
  const envIssue = got.issues.find((i) => i.path.endsWith('env_file'))!;
  assert.match(envIssue.message, /x-platfolio\.secrets/);
});

test('a bind mount is refused rather than silently turned into an empty volume', () => {
  const withBind = BASE.replace('"cache:/data"', '"./host-dir:/data"');
  const got = parseCompose([withBind, overlay()]);
  assert.ok(got.issues.some((i) => i.code === 'compose-bind-mount'), JSON.stringify(got.issues));
});

test('standard long-form named mounts inspect and render the same plan as short-form mounts', () => {
  const explicit = BASE.replace('"cache:/data"', '{ type: volume, source: cache, target: /data, read_only: false }');
  assert.deepEqual(inspectComposeSource(explicit), inspectComposeSource(BASE));
  const short = parseCompose([BASE, overlay()]);
  const long = parseCompose([explicit, overlay()]);
  assert.deepEqual(long.issues, []);
  assert.ok(long.manifest);
  const placement = { instanceId: 'i-1', teamId: 't-1' };
  assert.deepEqual(buildPlan(long.manifest, placement), buildPlan(short.manifest!, placement));
});

test('mount settings that would change storage behavior fail both inspection and plan parsing', () => {
  for (const declaration of [
    '"cache:/data:ro"', '{ type: volume, source: cache, target: /data, read_only: true }',
    '{ type: volume, source: cache, target: /data, volume: { subpath: data } }',
    '{ type: volume, source: cache, target: /data, volume: { nocopy: true } }',
    '{ type: bind, source: host-dir, target: /data }', '"/data"',
  ]) {
    const compose = BASE.replace('"cache:/data"', declaration);
    const inspected = inspectComposeSource(compose);
    assert.ok(inspected.issues.some(({ path }) => path === 'services.web.volumes.0'), declaration);
    const parsed = parseCompose([compose, overlay()]);
    assert.equal(parsed.manifest, undefined, declaration);
    assert.deepEqual(parsed.issues, inspected.issues, declaration);
  }
});

test('an unrecognised Compose field refuses instead of quietly vanishing', () => {
  const withUnknown = BASE.replace('    expose: ["8080"]', '    expose: ["8080"]\n    gpus: 4');
  const got = parseCompose([withUnknown, overlay()]);
  assert.ok(got.issues.some((i) => i.code === 'compose-unknown-field' && i.message.includes('gpus')), JSON.stringify(got.issues));
});

test('an unknown managed kind is refused, not provisioned as a plain container', () => {
  const withManaged = BASE.replace('managed: postgres', 'managed: cockroachdb');
  const got = parseCompose([withManaged, overlay()]);
  assert.ok(got.issues.some((i) => i.code === 'compose-managed-unknown'), JSON.stringify(got.issues));
});

test('a Compose document reaches the same plan the manifest format does', () => {
  const parsed = parseCompose([BASE, overlay()]);
  const plan = buildPlan(parsed.manifest!, { instanceId: 'i-1', teamId: 't-1' });
  assert.equal(plan.provider, 'railway');
  assert.deepEqual(plan.environments[0]!.services.map((s) => s.name), ['web', 'worker']);
  assert.deepEqual(plan.environments[0]!.databases, [{ name: 'db', kind: 'postgres' }]);
  assert.deepEqual(plan.environments[0]!.volumes, [{ name: 'cache', service: 'web', mountPath: '/data' }]);
  assert.deepEqual(plan.environments[0]!.services[0]!.references, [{ variable: 'DATABASE_URL', database: 'db' }]);
});

test('platfolio can describe and plan its own deployment (step 7, #172)', () => {
  const root = path.resolve('.');
  // The platform files sit at the repository root now (D50): platfolio is described the way a
  // tenant is, which is the point -- this test reads the same paths the deploy tool reads.
  const dir = root;
  if (!fs.existsSync(path.join(dir, 'compose.yaml'))) {
    assert.fail('compose.yaml is the reference case for D29; it must stay in the tree');
  }
  const base = fs.readFileSync(path.join(dir, 'compose.yaml'), 'utf8');
  const parsed = parseCompose(base, {
    resolveArtifact: (service) => `ghcr.io/platfolio-fixtures/${service}:ci@sha256:${DIGEST_PIN}`,
  });
  assert.deepEqual(parsed.issues.map((x) => x.code), [], JSON.stringify(parsed.issues.map((x) => x.code)));
  assert.ok(parsed.manifest, 'the self-host composition must produce a manifest');
  assert.equal(parsed.manifest.metadata.name, 'platfolio-control-plane');
  assert.equal(validateManifest(parsed.manifest).length, 0, JSON.stringify(validateManifest(parsed.manifest)));

  const services = Object.keys(parsed.manifest.spec.services).sort();
  assert.deepEqual(services, ['api', 'artifact-backend', 'artifact-gateway', 'identity', 'openbao', 'site']);

  // 'selfhost' here is the INSTANCE id, which the provider turns into the Railway project name
  // `platfolio-selfhost` (measured, and the live project carries that name). It is not a path: renaming it
  // would look for a different project rather than move a directory.
  const plan = buildPlan(parsed.manifest, { instanceId: 'selfhost', teamId: 'platfolio' });
  const production = plan.environments.find((e) => e.name === 'production');
  assert.ok(production, 'the composition enables production');
  const byName = new Map(production.services.map((s) => [s.name, s]));

  // Every planned service is pinned by digest -- the rule that refused a placeholder for a tenant (#84) is
  // applied to ourselves, which is the only way to know it is a rule and not a tenant-facing formality.
  for (const name of services) {
    const s = byName.get(name);
    assert.ok(s, `${name} missing from the plan`);
    assert.match(s.digest, /^sha256:[0-9a-f]{64}$/, `${name} has no digest pin`);
    assert.ok(s.healthPath?.length, `${name} has no health path, so the provider cannot tell live from present`);
  }
  // The command finding from #172: Keycloak is pointless without its start command, and the renderer had been
  // dropping every list-valued Compose `command` on the floor.
  assert.equal(byName.get('identity')?.command, '/opt/keycloak/bin/kc.sh start', 'a list-valued command must survive to the plan, joined with quoting where needed');
  assert.equal(byName.get('api')?.command, undefined, 'the api service has no command override');

  const hosted = production.domains.map((d) => d.host).sort();
  assert.deepEqual(hosted, ['api.platfolio.dev', 'auth.platfolio.dev', 'platfolio.dev']);
  const staging = plan.environments.find((e) => e.name === 'staging');
  assert.ok(staging);
  assert.deepEqual(staging.domains.map((d) => d.host).sort(), ['preview.platfolio.dev', 'staging-api.platfolio.dev']);
  for (const environment of [production, staging]) {
    const apiService = environment.services.find((s) => s.name === 'api')!;
    const siteService = environment.services.find((s) => s.name === 'site')!;
    assert.equal(apiService.healthPath, '/status');
    assert.equal(siteService.healthPath, '/status');
    const api = Object.fromEntries(apiService.env.map((v) => [v.name, v.literal]));
    const site = Object.fromEntries(siteService.env.map((v) => [v.name, v.literal]));
    assert.equal(site.PORT, String(siteService.port));
    const domainFor = (service: string) => environment.domains.find((d) => d.service === service)?.host;
    assert.equal(site.PLATFOLIO_SITE_ORIGIN, `https://${domainFor('site')}`);
    assert.equal(site.PLATFOLIO_SITE_ORIGIN, api.PLATFOLIO_ALLOWED_ORIGINS);
    assert.equal(site.PLATFOLIO_URL, `https://${domainFor('api')}`);
    assert.equal(site.PLATFOLIO_IDENTITY_ISSUER, api.PLATFOLIO_IDENTITY_ISSUER);
  }

  // The API and Keycloak use separate schemas in the same production database.
  assert.deepEqual(production.databases.map((d) => `${d.name}:${d.kind}`), ['main:postgres']);
  for (const [service, variable] of [['api', 'PLATFOLIO_DB_URL'], ['identity', 'KC_DB_URL_HOST'], ['identity', 'KC_DB_PASSWORD']] as const) {
    const refs = byName.get(service)?.references ?? [];
    assert.ok(refs.some((r) => r.variable === variable && r.database === 'main'), `${service} is not wired to the shared database`);
    // #198, asserted rather than commented: a driver that needs components gets components, each naming a
    // SOURCE variable on the database service, and nothing is handed a postgres:// URL it cannot parse.
    if (service === 'identity') {
      assert.ok(refs.every((r) => typeof r.output === 'string' && r.output.length > 0), 'every identity reference must name its source variable');
      assert.equal(refs.find((r) => r.variable === 'KC_DB_URL'), undefined, 'a postgres:// URL must not be handed to a JDBC consumer');
    }
  }
});

test('the generated prod overlay is deterministic, which is what makes drift detectable', () => {
  const pins = { web: { image: 'ghcr.io/acme/demo', tag: '1.0.0', digest: `sha256:${DIGEST_OTHER}` } };
  assert.equal(overlay('web'), overlay('web'));
  assert.notEqual(overlay('web'), renderProdOverlay(BASE, pins), 'a different pin produces a different file');
});

test('x-platfolio carries volume retention from the Compose document', async () => {
  // The hibernate pattern has to be authorable where everything else is authored, or it stays a provider
  // capability nobody can declare. A mount is the identity that survives its service, so retention is
  // declared on the volume entry and reaches the plan unchanged.
  const { parseCompose } = await import('../src/compose.ts');
  const { applyInventory } = await import('../src/index.ts');
  const base = `
name: hibernate-demo
services:
  worker:
    image: ghcr.io/acme/worker@sha256:` + 'a'.repeat(64) + `
    expose: ["8080"]
x-platfolio:
  resources:
    volumes:
      - { name: state, service: worker, mountPath: /var/lib/state, retention: survive }
  metadata: { name: hibernate-demo, version: 0.1.0, title: Hibernate demo, summary: s, kind: web, mode: hosted }
  environments: { production: { enabled: true }, staging: { enabled: false }, preview: { enabled: false } }
`;
  const parsed = parseCompose(base);
  assert.deepEqual(parsed.issues.map((i) => i.code), [], JSON.stringify(parsed.issues));
  const declared = parsed.manifest!.spec.resources.volumes;
  assert.equal(declared.length, 1);
  assert.equal(declared[0]!.retention, 'survive');
  void applyInventory;
});

test('mergeVolumes collapses a declaration and a mount that describe the same disk', async () => {
  const { mergeVolumes } = await import('../src/compose.ts');
  const declared = [{ name: 'job-state', service: 'queue', mountPath: '/var/lib/state', sizeGB: 5, retention: 'survive' }];
  const mounts = [{ name: 'job-state', service: 'queue', mountPath: '/var/lib/state' }];
  const merged = mergeVolumes({ volumes: declared }, mounts);
  assert.equal(merged.length, 1, 'two views of one disk must not become two plan entries -- the second carried no retention and teardown could delete it');
  assert.equal(merged[0]!.retention, 'survive', 'the declaration wins every field it states');

  // The aliasing that made this a real bug: mutating the mount list must not touch the declared array.
  const resources = { volumes: [...declared] };
  mergeVolumes(resources, mounts);
  assert.equal(resources.volumes.length, 1, 'the merge must not mutate the caller array');

  // A mount nobody declared is still a volume -- created with the default retention, not dropped.
  const onlyMount = mergeVolumes({ volumes: [] }, [{ name: 'scratch', service: 'queue', mountPath: '/tmp/scratch' }]);
  assert.equal(onlyMount.length, 1);
  assert.equal(onlyMount[0]!.retention, undefined, 'undeclared means the default, and the default is deletion with the instance');
});

/**
 * Docker appends `command` to the image ENTRYPOINT. Railway's `startCommand` replaces both and runs in a
 * shell. Measured on 2026-11-13 by running one description on each: the full path in `command` worked on
 * Railway and exited instantly locally; the bare argument worked locally and produced `Unknown option:
 * '/opt/keycloak/bin/kc.sh'`. Composing both halves is the only form with one meaning in two runtimes,
 * which is what "the same specification for all four platforms" (D50) has to mean to be true.
 */
test('entrypoint and command compose into one provider start command, in the order a shell would run them', () => {
  const compose = [
    'name: composed',
    'services:',
    '  app:',
    '    image: example/app:1.0.0@sha256:' + DIGEST_PIN,  // a real-shaped digest: #84 refuses a placeholder, and it correctly refused this fixture
    "    entrypoint: ['/usr/local/bin/app']",
    "    command: ['serve', '--config', '/etc/app.conf']",
    '    expose: ["8080"]',
    '    x-platfolio: { public: true, domains: [app.example.com] }',
    'x-platfolio:',
    '  metadata: { name: composed, version: 1.0.0, title: Composed, summary: s, kind: web, mode: hosted }',
    '  environments:',
    '    production: { enabled: true, branch: main }',
    '    staging: { enabled: false }',
    '    preview: { enabled: false }',
    '  release: { registryImage: example/app, tagPattern: "v*" }',
  ].join('\n');
  const parsed = parseCompose(compose);
  assert.ok(parsed.manifest, JSON.stringify(parsed.issues));
  const service = buildPlan(parsed.manifest!, { instanceId: 'i', teamId: 't' }).environments[0]!.services[0]!;
  assert.equal(service.command, '/usr/local/bin/app serve --config /etc/app.conf');

  // Entrypoint with no command is still a start command: Docker would run the entrypoint alone, and the
  // provider needs the same process spelled out.
  const entryOnly = compose.replace("    command: ['serve', '--config', '/etc/app.conf']\n", '');
  const parsed2 = parseCompose(entryOnly);
  assert.ok(parsed2.manifest, JSON.stringify(parsed2.issues));
  assert.equal(buildPlan(parsed2.manifest!, { instanceId: 'i', teamId: 't' }).environments[0]!.services[0]!.command, '/usr/local/bin/app');
});

test('plain development Compose and separate settings produce a pinned hosted manifest', () => {
  const compose = `
services:
  api:
    build: .
    env_file: .env
    ports: ["127.0.0.1:8080:8080"]
    volumes: [".:/app"]
  debugger:
    image: debugger:latest
`;
  const { manifest, issues } = parseCompose(compose, {
    configuration: {
      platform: { metadata: { name: 'plain-compose', version: '1.0.0', title: 'Plain Compose', summary: 'Example project.', kind: 'web', mode: 'hosted' } },
      omitServices: ['debugger'],
      services: { api: { unset: ['env_file', 'volumes'], hosting: { public: true, domains: ['api.example.com'] } } },
    },
    resolveArtifact: () => `ghcr.io/platfolio-fixtures/api:1.0.0@sha256:${DIGEST_PIN}`,
  });
  assert.deepEqual(issues, []);
  assert.ok(manifest);
  assert.deepEqual(validateManifest(manifest), []);
  assert.deepEqual(Object.keys(manifest.spec.services), ['api']);
  assert.equal(manifest.spec.services.api?.digest, 'sha256:' + DIGEST_PIN);
  assert.equal(manifest.spec.services.api?.port, 8080);
  assert.equal(buildPlan(manifest, { instanceId: 'test', teamId: 'test' }).environments[0]?.domains[0]?.host, 'api.example.com');
  assert.match(compose, /env_file: .env/);
});
