import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { test } from 'node:test';
import { CONTRACT_VERSION } from '../../contracts/src/infra.ts';
import { withHosting } from '../src/hosting.ts';
import { createKernel, disposeKernel } from '../src/app.ts';
import { assertPluginProfile, digestBytes, digestJson, loadPlugins, readPluginSnapshot, type PluginSnapshot } from '../src/plugin-loader.ts';
import type { PluginLock } from '../../contracts/src/plugin-profile.ts';

const root = process.cwd();

function initializeProfile(directory: string) {
  const profile = { schemaVersion: 1, plugins: [] };
  const dependencies = "lockfileVersion: '9.0'\nimporters:\n  .: {}\n";
  const records = resolve(directory, '.platfolio/plugins');
  mkdirSync(records, { recursive: true });
  writeFileSync(resolve(records, 'profile.json'), JSON.stringify(profile));
  writeFileSync(resolve(records, 'pnpm-lock.yaml'), dependencies);
  writeFileSync(resolve(records, 'profile.lock.json'), JSON.stringify({
    ...profile, selectionDigest: digestJson(profile), dependencyDigest: digestBytes(dependencies),
  }));
}
const moduleCode = `export default ({ config }) => ({
  async start(_context, signal) {
    const events = globalThis.platfolioFixtureEvents;
    events.push(config.message);
    signal.addEventListener('abort', () => events.push('aborted'));
    return () => events.push('disposed');
  },
});`;

function snapshot(source = moduleCode): PluginSnapshot {
  const moduleDigest = digestBytes(source);
  const plugins: PluginLock['plugins'] = [{
    selection: { package: 'platfolio-fixture-plugin', source: './fixture', roles: ['spoke'], processes: ['api'], config: { message: 'opened' } },
    manifest: { name: 'platfolio-fixture-plugin', version: '1.0.0', platfolio: {
      id: 'fixture-plugin', sdk: '^1.0.0', entry: './index.mjs', roles: ['spoke'], processes: ['api'],
      capabilities: ['extension'], config: { message: 'string' },
    } },
    moduleDigest,
  }];
  const lock = { schemaVersion: 1 as const, plugins, selectionDigest: digestJson(plugins), dependencyDigest: digestBytes('') };
  return { lock, modules: { [moduleDigest]: Buffer.from(source).toString('base64') } };
}

test('the same lock selects exact role and process and disposes the Cordis extension', async () => {
  const input = snapshot();
  const events: string[] = [];
  Object.defineProperty(globalThis, 'platfolioFixtureEvents', { value: events, configurable: true });
  try {
    const hub = await loadPlugins('hub', 'api', input);
    const worker = await loadPlugins('spoke', 'installation-worker', input);
    const api = await loadPlugins('spoke', 'api', input);
    assert.deepEqual(hub.extensions, []);
    assert.deepEqual(worker.extensions, []);
    assertPluginProfile(api.digest, hub.digest);
    assertPluginProfile(api.digest, worker.digest);
    assert.throws(() => assertPluginProfile(api.digest, undefined), /candidate does not match/);
    const kernel = await createKernel({ extensions: [...api.extensions, { id: 'fixture-health', routes: [{
      method: 'GET', path: '/status', operationId: 'getFixtureStatus',
      handle: async () => ({ status: 200, body: { status: 'ok' } }),
    }] }], server: { host: '127.0.0.1', port: 0 } });
    assert.deepEqual(events, ['opened']);
    await disposeKernel(kernel);
    assert.deepEqual(events, ['opened', 'aborted', 'disposed']);
  } finally {
    Reflect.deleteProperty(globalThis, 'platfolioFixtureEvents');
  }
});

test('profile validation refuses changed bytes, unknown capabilities, incompatible SDKs and duplicate IDs', async () => {
  const tampered = snapshot();
  tampered.modules[tampered.lock.plugins[0]!.moduleDigest] = Buffer.from('throw new Error("executed")').toString('base64');
  await assert.rejects(loadPlugins('spoke', 'api', tampered), /module does not match/);
  const mismatch = snapshot('export default () => ({})');
  await assert.rejects(loadPlugins('spoke', 'api', mismatch), /do not match the manifest/);
  const incompatible = snapshot();
  incompatible.lock.plugins[0]!.manifest.platfolio.sdk = '^2.0.0';
  await assert.rejects(loadPlugins('spoke', 'api', incompatible), /Incompatible plugin SDK/);
  const duplicate = snapshot();
  duplicate.lock.plugins.push(duplicate.lock.plugins[0]!);
  await assert.rejects(loadPlugins('spoke', 'api', duplicate), /Duplicate plugin/);
});

test('a locked external adapter registers through the same hosting service in CI', async () => {
  const input = snapshot(`export default () => ({
    installation: (reconciler) => ({
      id: 'fixture-installation',
      contract: '${CONTRACT_VERSION}',
      deployHub: async () => typeof reconciler.run === 'function' ? [] : undefined,
    }),
  });`);
  const { selection, manifest } = input.lock.plugins[0]!;
  selection.roles = manifest.platfolio.roles = ['hub'];
  selection.processes = manifest.platfolio.processes = ['ci'];
  manifest.platfolio.capabilities = ['installation'];
  const plugins = await loadPlugins('hub', 'ci', input);
  await withHosting({ installationDeployment: { providers: plugins.installation } }, async ({ infra }) => {
    const adapter = infra.installation('fixture-installation');
    assert.equal(adapter?.id, 'fixture-installation');
  });
  selection.processes = manifest.platfolio.processes = ['managed-action'];
  await assert.rejects(loadPlugins('hub', 'ci', input), /unsupported in hub/);
});

test('a locked spoke plugin contributes typed deployment inputs through Cordis', async () => {
  const input = snapshot(`export default () => ({
    deploymentDependencies: [{
      capability: 'fixture-queue@1', modes: ['managed'],
      outputs: { endpoint: 'value', credential: 'secret' },
    }],
  });`);
  const { selection, manifest } = input.lock.plugins[0]!;
  selection.processes = manifest.platfolio.processes = ['api', 'installation-worker'];
  manifest.platfolio.capabilities = ['deployment-dependencies'];
  const api = await loadPlugins('spoke', 'api', input);
  const worker = await loadPlugins('spoke', 'installation-worker', input);
  assert.deepEqual(api.deploymentDependencies, worker.deploymentDependencies);
  assert.deepEqual((await loadPlugins('hub', 'api', input)).deploymentDependencies, []);

  const declared = new Map([['app', new Set(['QUEUE_ENDPOINT', 'QUEUE_CREDENTIAL'])]]);
  const endpoint = { service: 'app', input: 'QUEUE_ENDPOINT', output: 'endpoint' };
  const credential = { service: 'app', input: 'QUEUE_CREDENTIAL', output: 'credential' };
  await withHosting({ deploymentDependencies: worker.deploymentDependencies }, async ({ deploymentDependencies }) => {
    const map = deploymentDependencies.inputs.bind(deploymentDependencies, 'fixture-queue@1');
    assert.deepEqual(map('managed', [endpoint, credential], declared), [
      { ...endpoint, kind: 'value' }, { ...credential, kind: 'secret' },
    ]);
    assert.throws(() => map('shared', [endpoint], declared), /Unavailable deployment dependency/);
    assert.throws(() => map('managed', [{ ...endpoint, output: 'constructor' }], declared), /Unsupported dependency output/);
    assert.throws(() => map('managed', [{ ...endpoint, input: 'UNDECLARED' }], declared), /declared dependency input/);
    assert.throws(() => map('managed', [endpoint, endpoint], declared), /declared dependency input once/);
  });

  const duplicate = [...api.deploymentDependencies, ...worker.deploymentDependencies];
  await assert.rejects(withHosting({ deploymentDependencies: duplicate }, async () => {}), /Duplicate deployment dependency/);
});

test('command line packs a local package, verifies the lock offline and rejects moved Git tags', async (t) => {
  const directory = mkdtempSync(resolve(tmpdir(), 'platfolio-plugin-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  initializeProfile(directory);
  const fixture = resolve(directory, 'fixture');
  mkdirSync(fixture);
  const manifest = snapshot().lock.plugins[0]!.manifest;
  writeFileSync(resolve(fixture, 'package.json'), JSON.stringify({
    ...manifest, type: 'module', scripts: { prepack: 'node -e "process.exit(13)"', install: 'node -e "process.exit(13)"' },
  }));
  writeFileSync(resolve(fixture, 'index.mjs'), moduleCode);
  const cli = (args: string[], env = process.env) => execFileSync(process.execPath, [
    '--import', import.meta.resolve('tsx'), resolve(root, 'scripts/plugins.ts'), 'plugin', ...args,
  ], { cwd: directory, env: { ...env, CI: 'false' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const add = (source: string, env = process.env) => cli(['add', source, '--profile', 'spoke', '--config', '{"message":"hello"}'], env).trim();
  const profile = resolve(directory, '.platfolio/plugins');
  const check = (flags: string[] = []) => cli(['check', '--digest', ...flags]).trim();
  const digest = add('./fixture');
  assert.equal(check(), digest);
  assert.throws(() => check(['--portable']), /cannot use an unpacked local/);
  const artifact = readPluginSnapshot(profile);
  assert.equal((await loadPlugins('spoke', 'api', artifact)).extensions.length, 1);
  const bundle = resolve(profile, 'modules', artifact.lock.plugins[0]!.moduleDigest.slice(7) + '.mjs');
  const contents = readFileSync(bundle);
  writeFileSync(bundle, 'modified');
  assert.throws(() => check(), /module does not match/);
  writeFileSync(bundle, contents);
  cli(['remove', manifest.name, '--profile', 'spoke']);
  assert.equal(readPluginSnapshot(profile).lock.plugins.length, 0);

  const git = (...args: string[]) => execFileSync('git', args, { cwd: fixture, encoding: 'utf8' }).trim();
  git('init', '--quiet');
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '--quiet', '-m', 'Fixture');
  git('tag', 'v1.0.0');
  const uri = 'https://platfolio-fixtures.example/plugin';
  const env = { ...process.env, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'url.file://' + fixture + '.insteadOf', GIT_CONFIG_VALUE_0: uri };
  assert.equal(add('git+' + uri + '#v1.0.0', env), check(['--portable']));
  assert.equal(readPluginSnapshot(profile).lock.plugins[0]?.sourceCommit, git('rev-parse', 'HEAD'));
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '--quiet', '--allow-empty', '-m', 'Move tag');
  git('tag', '--force', 'v1.0.0');
  const reviewed = check();
  assert.throws(() => cli(['build'], env), /Plugin tag moved/);
  assert.equal(check(), reviewed);
});

test('an exact npm source records registry integrity and runs from the locked bundle', async (t) => {
  const directory = mkdtempSync(resolve(tmpdir(), 'platfolio-npm-plugin-test-'));
  const fixture = resolve(directory, 'fixture');
  mkdirSync(fixture);
  initializeProfile(directory);
  const manifest = snapshot().lock.plugins[0]!.manifest;
  writeFileSync(resolve(fixture, 'package.json'), JSON.stringify({ ...manifest, type: 'module' }));
  writeFileSync(resolve(fixture, 'index.mjs'), moduleCode);
  const packed = JSON.parse(execFileSync('npm', ['pack', '--ignore-scripts', '--json', fixture], { cwd: directory, encoding: 'utf8' })) as { filename: string }[];
  const tarballPath = '/' + packed[0]!.filename;
  const tarball = readFileSync(resolve(directory, packed[0]!.filename));
  const integrity = 'sha512-' + createHash('sha512').update(tarball).digest('base64');
  let origin: string;
  const registry = createServer((request, response) => {
    if (request.url === tarballPath) { response.end(tarball); return; }
    if (request.url !== '/' + manifest.name) { response.writeHead(404).end(); return; }
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({
      name: manifest.name, 'dist-tags': { latest: manifest.version },
      versions: { [manifest.version]: { ...manifest, dist: { integrity, tarball: origin + tarballPath } } },
      time: { [manifest.version]: '2020-01-01T00:00:00.000Z' },
    }));
  });
  t.after(() => {
    registry.closeAllConnections();
    registry.close();
    rmSync(directory, { recursive: true, force: true });
  });
  await new Promise<void>((ready, reject) => registry.once('error', reject).listen(0, '127.0.0.1', ready));
  const address = registry.address();
  assert.ok(address && typeof address === 'object');
  origin = 'http://127.0.0.1:' + String(address.port);
  const cli = (args: string[]) => promisify(execFile)(process.execPath, [
    '--import', import.meta.resolve('tsx'), resolve(root, 'scripts/plugins.ts'), 'plugin', ...args,
  ], { cwd: directory, env: { ...process.env, CI: 'false', pnpm_config_registry: origin } });
  await cli(['add', manifest.name + '@' + manifest.version, '--profile', 'spoke', '--config', '{"message":"fixture"}']);
  const profile = resolve(directory, '.platfolio/plugins');
  assert.ok(readFileSync(resolve(profile, 'pnpm-lock.yaml'), 'utf8').includes(integrity));
  registry.closeAllConnections();
  registry.close();
  const { stdout } = await cli(['check', '--portable', '--digest']);
  assert.equal((await loadPlugins('spoke', 'api', readPluginSnapshot(profile))).digest, stdout.trim());
});
