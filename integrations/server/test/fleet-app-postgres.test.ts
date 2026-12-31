import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID, randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { samplePlan } from '../../../packages/contracts/src/conformance.ts';
import { fleetPostgresImage, fleetPostgresVolume } from '../../../packages/contracts/src/fleet-postgres.ts';
import { fleetAppRecipe } from '../src/fleet/app-recipe.ts';
import { runnerDocumentDigest, type RunnerSchemas as Model } from '../src/fleet/server-runner-wire.ts';
import { emptyFleetAppPlacement, executeFleetApp, readActiveFleetApps, reconcileFleetApp, removeFleetApp } from '../src/runner/app-execution.ts';

const scope = { installationRole: 'spoke', installationId: 'fixture-spoke', teamId: 'fixture-team' } as const;
const digest = 'sha256:c126f032d43b941ed7c5ccca7d6571596d8eab84d748afd7c86989e48ef07b8f';
const keycloak = 'keycloak/keycloak:26.8.2@' + digest;

test('only an absent placement with no matching containers, volumes or networks is empty', async () => {
  const root = await mkdtemp(join(tmpdir(), 'platfolio-fleet-empty-'));
  const lease = { placementId: randomUUID(), mode: 'reconcile' } as Model['ServerFabricAssignment'];
  const signal = new AbortController().signal;
  const filter = ['--quiet', '--filter', 'label=com.docker.compose.project=platfolio-app-' + lease.placementId];
  const checked: string[][] = [];
  try {
    assert.equal(await emptyFleetAppPlacement(root, lease, signal, async args => { checked.push(args); return ''; }), true);
    assert.deepEqual(checked, [['ps', '--all', ...filter], ['volume', 'ls', ...filter], ['network', 'ls', ...filter]]);
    for (const part of ['ps', 'volume', 'network']) {
      assert.equal(await emptyFleetAppPlacement(root, lease, signal, async ([command]) => command === part ? 'retained-resource\n' : ''), false);
    }
    await assert.rejects(emptyFleetAppPlacement(root, lease, signal, async () => { throw new Error('Docker unavailable'); }), /Docker unavailable/);
    await mkdir(join(root, lease.placementId));
    assert.equal(await emptyFleetAppPlacement(root, lease, signal, async () => assert.fail('existing directory is not empty evidence')), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

function sharedIdentityPlan(image: string) {
  const plan = samplePlan({ provider: 'server', teamId: scope.teamId, instanceId: randomUUID() });
  const env = plan.environments[0]!;
  const original = env.services[0]!;
  plan.environments = [{ ...env, databases: [{ name: 'keycloak-db', kind: 'postgres' }], buckets: [], volumes: [],
    domains: [], services: [{ ...original, name: 'keycloak', image, digest, replicas: 1, port: 8080, healthPath: '/realms/master',
      limits: { ...original.limits, cpu: 1, memoryMB: 1536 }, command: '/opt/keycloak/bin/kc.sh start',
      env: Object.entries({ KC_DB: 'postgres', KC_HTTP_ENABLED: 'true', KC_HOSTNAME_STRICT: 'false',
        KC_BOOTSTRAP_ADMIN_USERNAME: 'admin', JAVA_OPTS_KC_HEAP: '-Xms128m -Xmx768m' }).map(([name, literal]) => ({ name, literal })),
      secrets: [{ name: 'KC_BOOTSTRAP_ADMIN_PASSWORD', source: 'preserve', required: false }],
      references: [
        ['KC_DB_URL_HOST', 'PGHOST'], ['KC_DB_URL_PORT', 'PGPORT'], ['KC_DB_URL_DATABASE', 'POSTGRES_DB'],
        ['KC_DB_USERNAME', 'POSTGRES_USER'], ['KC_DB_PASSWORD', 'POSTGRES_PASSWORD'],
      ].map(([variable, output]) => ({ variable: variable!, output: output!, database: 'keycloak-db' })),
    }] }];
  return plan;
}

test('Fleet compiles the retained Keycloak pin and only known managed PostgreSQL outputs', () => {
  const image = 'registry.example.test/platfolio/fixture/upstream/keycloak@' + digest;
  const plan = sharedIdentityPlan(image);
  const recipe = fleetAppRecipe(scope, 'fixture-release', plan);
  assert.ok(recipe?.managedPostgres);
  assert.equal(recipe.services[0]?.image, image);
  assert.deepEqual(recipe.services[1]?.volumes, [fleetPostgresVolume]);
  assert.equal(recipe.services[1]?.image, fleetPostgresImage);
  assert.equal(recipe.services[1]?.privatePort, undefined);
  assert.deepEqual(recipe.managedPostgres.bindings.map(({ output }) => output),
    ['PGHOST', 'PGPORT', 'POSTGRES_DB', 'POSTGRES_USER', 'POSTGRES_PASSWORD']);
  assert.equal(recipe.inputs.find(input => input.variable === 'KC_BOOTSTRAP_ADMIN_PASSWORD')?.required, false);
  assert.ok(recipe.inputs.some(input => input.service === 'keycloak-db' && input.variable === 'POSTGRES_PASSWORD'));
  const malformed = structuredClone(plan);
  malformed.environments[0]!.services[0]!.references![0]!.output = 'unreviewed';
  assert.equal(fleetAppRecipe(scope, 'fixture-release', malformed), undefined);
  malformed.environments[0]!.services[0]!.references = [{ database: 'foreign-db', variable: 'KC_DB_URL_HOST', output: 'PGHOST' }];
  assert.equal(fleetAppRecipe(scope, 'fixture-release', malformed), undefined);
});

test('Fleet removal refuses foreign resources and resumes an interrupted cleanup on the exact placement', async () => {
  const recipe = fleetAppRecipe(scope, 'fixture-release', sharedIdentityPlan(keycloak))!;
  const placementId = randomUUID();
  const previousId = randomUUID();
  const servicePlanDigest = runnerDocumentDigest(recipe);
  const lease = { placementId, operationId: randomUUID(), mode: 'execute', scope,
    removePredecessor: previousId, servicePlanDigest,
    subject: { kind: 'app_environment', appId: recipe.appId, environment: recipe.environment, releaseId: recipe.releaseId },
  } as Model['ServerFabricAssignment'];
  const root = await mkdtemp(join(tmpdir(), 'platfolio-fleet-remove-'));
  const directory = join(root, placementId);
  const project = 'platfolio-app-' + placementId;
  const database = recipe.services.find(service => service.name === 'keycloak-db')!;
  const containerId = 'a'.repeat(64);
  const foreignId = 'b'.repeat(64);
  const disk = project + '_' + fleetPostgresVolume.name;
  const network = project + '_default';
  let container = true;
  let volume = true;
  let bridge = true;
  let foreign = true;
  let interrupt = true;
  let withdrawals = 0;
  const writes: string[][] = [];
  const signal = new AbortController().signal;
  const docker = async (args: string[]) => {
    const [category, command] = args;
    if (category === 'ps') return args.includes('volume=' + disk)
      ? [container && containerId, foreign && foreignId].filter(Boolean).join('\n') : container ? containerId : '';
    if (category === 'inspect') return [
      database.image, { 'com.docker.compose.project': project, 'com.docker.compose.service': database.name },
      [{ Type: 'volume', Name: disk, Destination: fleetPostgresVolume.target }],
    ].map(value => JSON.stringify(value)).join('\t');
    if (category === 'volume' && command === 'ls') return volume ? disk : '';
    if (category === 'network' && command === 'ls') return bridge ? network : '';
    if (category === 'network' && command === 'inspect') return JSON.stringify(container ? { [containerId]: {} } : {});
    writes.push(args);
    if (category === 'container' && command === 'stop') return '';
    if (category === 'container' && command === 'rm') container = false;
    else if (category === 'volume' && command === 'rm') {
      if (interrupt) throw new Error('interrupted');
      volume = false;
    } else if (category === 'network' && command === 'rm') bridge = false;
    else assert.fail('unexpected Docker command ' + args.join(' '));
    return '';
  };
  const withdraw = async () => { withdrawals++; };
  try {
    await mkdir(directory);
    await writeFile(join(directory, 'active.json'), JSON.stringify({ operationId: previousId, recipe, digest: servicePlanDigest,
      compose: join(directory, servicePlanDigest.slice(7) + '.json') }));
    await assert.rejects(removeFleetApp(root, { ...lease, removePredecessor: 'wrong' }, signal, withdraw, docker), /no longer matches/);
    await assert.rejects(removeFleetApp(root, lease, signal, withdraw, docker), /outside the Fleet removal scope/);
    assert.equal(withdrawals, 0);
    assert.deepEqual(writes, []);
    foreign = false;
    await assert.rejects(removeFleetApp(root, lease, signal, withdraw, docker), /interrupted/);
    assert.equal(container, false);
    assert.equal(volume, true);
    assert.equal(await readFile(join(directory, 'removing.json'), 'utf8').then(() => true), true);
    interrupt = false;
    const retry = { ...lease, mode: 'reconcile' } as const;
    await removeFleetApp(root, retry, signal, withdraw, docker);
    assert.equal(withdrawals, 2);
    assert.equal(volume, false);
    assert.equal(bridge, false);
    assert.equal(await emptyFleetAppPlacement(root, retry, signal, docker), true);
    await removeFleetApp(root, retry, signal, withdraw, docker);
    assert.equal(withdrawals, 2);
    assert.deepEqual(writes, [['container', 'stop', '--time', '10', containerId],
      ['container', 'rm', containerId], ['volume', 'rm', disk], ['volume', 'rm', disk], ['network', 'rm', network]]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('the native runner starts Shared Identity with PostgreSQL and recovers data without a hub', {
  skip: process.env.PLATFOLIO_TEST_FLEET_POSTGRES_DOCKER !== '1', timeout: 360_000,
}, async () => {
  const plan = sharedIdentityPlan(keycloak);
  const env = plan.environments[0]!;
  env.domains = [{ ...samplePlan().environments[0]!.domains[0]!, service: 'keycloak', port: 8080 }];
  const releaseId = 'fixture-release';
  const recipe = fleetAppRecipe(scope, releaseId, plan);
  assert.ok(recipe?.managedPostgres);
  const placementId = randomUUID();
  const root = await mkdtemp(join(tmpdir(), 'platfolio-fleet-postgres-'));
  const project = 'platfolio-app-' + placementId;
  const servicePlanDigest = runnerDocumentDigest(recipe);
  const lease = { placementId, operationId: randomUUID(), mode: 'execute', scope,
    servicePlanDigest, subject: { kind: 'app_environment', appId: plan.instanceId, environment: env.name, releaseId },
  } as Model['ServerFabricAssignment'];
  const password = randomBytes(32).toString('base64url');
  const passwordRef = recipe.inputs.find(input => input.service === 'keycloak-db')!.ref;
  const bootstrap = randomBytes(24).toString('hex');
  const bootstrapRef = recipe.inputs.find(input => input.variable === 'KC_BOOTSTRAP_ADMIN_PASSWORD')!.ref;
  const signal = AbortSignal.timeout(330_000);
  const docker = (args: string[]) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000 }).trim();
  const byService = (service: string) => docker(['ps', '--quiet', '--filter', 'label=com.docker.compose.project=' + project,
    '--filter', 'label=com.docker.compose.service=' + service]);
  const sql = (command: string) => docker(['exec', byService('keycloak-db'), 'psql', '-U', 'postgres', '-Atqc', command]);
  const ready = async (port: number) => {
    const url = 'http://127.0.0.1:' + port + '/realms/master/protocol/openid-connect/certs';
    for (let attempt = 0; attempt < 145; attempt++) {
      const response = await fetch(url, { signal: AbortSignal.timeout(1000) }).catch(() => undefined);
      if (response?.ok) {
        const body = await response.json() as { keys?: Array<{ kid: string }> };
        if (body.keys?.length) return body.keys.map(key => key.kid).sort();
      }
      await delay(1000, undefined, { signal });
    }
    assert.fail('The Keycloak signing keys did not become ready.');
  };
  try {
    const applied = await executeFleetApp(root, lease, recipe, { [passwordRef]: password, [bootstrapRef]: bootstrap }, signal);
    const keys = await ready(applied.ports.keycloak!);
    const file = await readFile(join(root, placementId, 'active.json'), 'utf8');
    assert.ok(!file.includes(password) && !file.includes(bootstrap));
    const compose = JSON.parse(file).compose as string;
    assert.ok(!(await readFile(compose, 'utf8')).includes(password));
    sql('CREATE TABLE retained_record (id integer PRIMARY KEY); INSERT INTO retained_record VALUES (7)');
    const appId = byService('keycloak');
    const databaseId = byService('keycloak-db');
    const volume = docker(['inspect', '--format', '{{range .Mounts}}{{println .Name}}{{end}}', databaseId]);
    // The engine restarts the retained containers without resolving another offer or pull grant.
    docker(['stop', appId, databaseId]);
    docker(['start', databaseId, appId]);
    // Docker can assign a different host port on restart. Recover the route from read-back.
    let retained = await readActiveFleetApps(root);
    for (let attempt = 0; !retained.length && attempt < 30; attempt++) {
      await delay(1000, undefined, { signal });
      retained = await readActiveFleetApps(root);
    }
    assert.equal(retained.length, 1);
    assert.deepEqual(retained[0]!.recipe, recipe);
    assert.deepEqual(await ready(retained[0]!.ports.keycloak!), keys);
    const recovered = await reconcileFleetApp(root, { ...lease, mode: 'reconcile' }, signal);
    assert.equal(recovered?.servicePlanDigest, servicePlanDigest);
    assert.deepEqual(recovered.ports, retained[0]!.ports);
    assert.equal(sql('SELECT id FROM retained_record'), '7');
    assert.equal(docker(['inspect', '--format', '{{range .Mounts}}{{println .Name}}{{end}}', databaseId]), volume);
    await removeFleetApp(root, { ...lease, operationId: randomUUID(), removePredecessor: lease.operationId }, signal, async () => {});
    assert.equal(await emptyFleetAppPlacement(root, { ...lease, mode: 'reconcile' }, signal), true);
    assert.deepEqual(await readActiveFleetApps(root), []);
  } finally {
    const containers = docker(['ps', '--all', '--quiet', '--filter', 'label=com.docker.compose.project=' + project]).split('\n').filter(Boolean);
    if (containers.length) docker(['rm', '--force', ...containers]);
    const volumes = docker(['volume', 'ls', '--quiet', '--filter', 'label=com.docker.compose.project=' + project]).split('\n').filter(Boolean);
    if (volumes.length) docker(['volume', 'rm', ...volumes]);
    const networks = docker(['network', 'ls', '--quiet', '--filter', 'label=com.docker.compose.project=' + project]).split('\n').filter(Boolean);
    if (networks.length) docker(['network', 'rm', ...networks]);
    await rm(root, { recursive: true, force: true });
  }
});
