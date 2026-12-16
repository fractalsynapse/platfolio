import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IntegrationPackageUnavailable, officialIntegrations, selectIntegrationReleases } from '../src/index.ts';

const integrity = 'fixture-integrity';
const base = { versions: async () => [{ version: '0.11.0', integrity }], isAncestor: (tag: string) => tag === '0.11.0',
  directoryChanged: () => false };

test('changes only the package whose own tracked files differ since its publication', async () => {
  const changed: string[][] = [];
  const results = await selectIntegrationReleases('0.13.2', { ...base, directoryChanged: (...args) => {
    changed.push(args);
    return args[2] === 'integrations/cloudflare';
  } });
  assert.deepEqual(changed, officialIntegrations.map(name => ['0.11.0', '0.13.2', 'integrations/' + name]));
  assert.deepEqual(results.filter(row => row.action === 'publish').map(row => row.name + '@' + row.version), ['@platfolio/cloudflare@0.13.2']);
  const unchanged = await selectIntegrationReleases('0.13.2', base);
  assert(unchanged.every(row => row.action === 'skip'));
});

test('skips prereleases and build metadata without registry lookup', async () => {
  for (const tag of ['0.13.2-rc.1', '0.13.2+build', '0.0.0-staging-rehearsal.2']) {
    const results = await selectIntegrationReleases(tag, { ...base, versions: async () => { throw new Error('unexpected lookup'); } });
    assert(results.every(row => row.reason === 'non_stable_tag'));
  }
});

test('publishes first releases and verifies already published artifacts on retry', async () => {
  const results = await selectIntegrationReleases('0.13.2', { ...base, versions: async name => {
    if (name === '@platfolio/github') return [{ version: '0.13.2', integrity }];
    throw new IntegrationPackageUnavailable();
  } });
  assert.equal(results.filter(row => row.reason === 'first_release').length, 4);
  assert.deepEqual(results.find(row => row.action === 'check_published'), {
    integration: 'github', name: '@platfolio/github', version: '0.13.2', action: 'check_published', reason: 'version_already_exists',
    publishedIntegrity: integrity,
  });
});

test('refuses a missing published source baseline, a stale tag, or an unavailable registry', async () => {
  await assert.rejects(selectIntegrationReleases('0.13.2', { ...base, isAncestor: () => false }), /no reachable/);
  await assert.rejects(selectIntegrationReleases('0.10.0', base), /after published/);
  await assert.rejects(selectIntegrationReleases('0.13.2', { ...base, versions: async () => { throw new Error('Registry offline'); } }), /offline/);
});

test('rehearses stable-tag selection and partial registry publication against a local ledger and Git tree', async t => {
  const { execFileSync, spawnSync } = await import('node:child_process');
  const { createHash } = await import('node:crypto');
  const { mkdtemp, mkdir, rm, writeFile } = await import('node:fs/promises');
  const { createServer } = await import('node:http');
  const { tmpdir } = await import('node:os');
  const { dirname, join } = await import('node:path');
  const { readPublishedVersions } = await import('../src/package-intake.ts');
  const directory = await mkdtemp(join(tmpdir(), 'platfolio-integration-selection-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: directory, stdio: ['ignore', 'pipe', 'pipe'] });
  git('init', '-q');
  git('config', 'user.email', 'fixture@example.test');
  git('config', 'user.name', 'Integration release fixture');
  const registry = new Map<string, Record<string, object>>();
  function published(name: string, version: string) {
    const integrity = 'sha512-' + createHash('sha512').update(name + version).digest('base64');
    const versions = registry.get(name) ?? {};
    versions[version] = { name, version, dist: { integrity } };
    registry.set(name, versions);
  }
  let requests = 0;
  const server = createServer((request, response) => {
    requests++;
    const name = decodeURIComponent(request.url!.slice(1));
    const versions = registry.get(name);
    response.writeHead(versions ? 200 : 404, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(versions ? { name, versions } : {}));
  });
  await new Promise<void>(listen => server.listen(0, '127.0.0.1', listen));
  t.after(() => new Promise<void>(close => server.close(() => close())));
  const bound = server.address();
  assert.ok(bound && typeof bound === 'object');
  const local = new URL('http://127.0.0.1:' + bound.port);
  const request: typeof fetch = (input, init) => fetch(new URL(new URL(String(input)).pathname, local), init);
  function select(version: string) {
    return selectIntegrationReleases(version, {
      versions: name => readPublishedVersions(name, request),
      isAncestor: previous => spawnSync('git', ['merge-base', '--is-ancestor', 'refs/tags/' + previous, 'HEAD'], { cwd: directory }).status === 0,
      directoryChanged: (previous, candidate, path) => {
        const check = spawnSync('git', ['diff', '--quiet', 'refs/tags/' + previous, 'refs/tags/' + candidate, '--', path], { cwd: directory });
        assert.ok(check.status === 0 || check.status === 1);
        return check.status === 1;
      },
    });
  }
  async function tag(version: string, changed: string[], content: string) {
    for (const path of changed) {
      const target = join(directory, path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content);
    }
    git('add', '.');
    git('commit', '-qm', version);
    git('tag', version);
    return select(version);
  }
  const files = officialIntegrations.map(name => 'integrations/' + name + '/index.ts');
  const first = await tag('1.0.0', files, 'base');
  assert.equal(first.filter(row => row.reason === 'first_release').length, 5);
  for (const { name, version } of first) published(name, version);
  const sharedOnly = await tag('1.0.1', ['packages/plugin-sdk/index.ts'], 'SDK only');
  assert.ok(sharedOnly.every(row => row.action === 'skip'));
  const single = await tag('1.0.2', ['integrations/cloudflare/index.ts'], 'new DNS adapter');
  assert.deepEqual(single.filter(row => row.action === 'publish').map(row => row.integration), ['cloudflare']);
  published('@platfolio/cloudflare', '1.0.2');
  const multiple = await tag('1.0.3', ['integrations/railway/index.ts', 'integrations/server/index.ts'], 'new hosting adapters');
  assert.deepEqual(multiple.filter(row => row.action === 'publish').map(row => row.integration), ['railway', 'server']);
  published('@platfolio/railway', '1.0.3');
  const retry = await select('1.0.3');
  assert.deepEqual(retry.filter(row => row.action !== 'skip').map(row => [row.integration, row.action]),
    [['railway', 'check_published'], ['server', 'publish']]);
  const requestCount = requests;
  assert.ok((await tag('1.0.4-rc.1', ['integrations/codex/index.ts'], 'prerelease')).every(row => row.action === 'skip'));
  assert.equal(requests, requestCount);
  published('@platfolio/server', '1.0.3');
  const unchanged = await tag('1.0.4', ['integrations/codex/index.ts'], 'base');
  assert.ok(unchanged.every(row => row.action === 'skip'));
});
