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
