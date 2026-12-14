import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseComposeDeploymentConfiguration } from '@platfolio/manifest';
import {
  stagingCatalogRecovery, starterWebRecoveryConfiguration, starterWebStagingRecovery, starterWebStagingRecoveryProbes, restoreStarterWebCatalog,
} from '../src/catalog-recovery.ts';
import type { ArtifactConfig } from '../../../packages/deployments/src/artifacts/marketplace-artifacts.ts';

const artifacts: ArtifactConfig = {
  backend: 'http://registry.fixture.test', origin: 'https://oci.fixture.test', key: 'fixture-key',
  r2: { origin: 'https://storage.fixture.test', bucket: 'fixture-bucket' },
};

test('catalog recovery is disabled unless explicitly enabled for the staging hub and its configured registry', () => {
  const config = { PLATFOLIO_STAGING_RECOVERY_SPOKE: '22222222-2222-4222-8222-222222222222',
    PLATFOLIO_INSTALLATION_ID: 'platfolio-hub', PLATFOLIO_DB_SCHEMA: 'platfolio_product' };
  assert.deepEqual(stagingCatalogRecovery(true, artifacts, {}), []);
  assert.throws(() => stagingCatalogRecovery(false, artifacts, config), /existing staging hub/);
  assert.throws(() => stagingCatalogRecovery(true, artifacts, { ...config, PLATFOLIO_INSTALLATION_ID: 'platfolio-hub-production' }),
    /existing staging hub/);
  assert.throws(() => stagingCatalogRecovery(true, undefined, config), /existing staging hub/);
  const identity = { PLATFOLIO_STAGING_SHARED_IDENTITY: 'on' };
  assert.throws(() => stagingCatalogRecovery(true, artifacts, identity), /approved staging spoke/);
  assert.throws(() => stagingCatalogRecovery(true, artifacts, { ...config, ...identity, PLATFOLIO_DB_SCHEMA: 'platfolio' }),
    /existing staging hub/);
  assert.equal(stagingCatalogRecovery(true, artifacts, config)[0]?.id, 'staging-catalog-recovery');
  assert.equal(stagingCatalogRecovery(true, artifacts, { ...config, ...identity })[0]?.id, 'staging-catalog-recovery');
});

test('a changed recipe cannot make a catalog entry available', async () => {
  const probes: string[] = [];
  const request: typeof fetch = async (target) => {
    const url = new URL(String(target));
    assert.equal(url.origin, 'https://raw.githubusercontent.com');
    assert.ok(url.pathname.includes(starterWebStagingRecovery.sourceCommit));
    probes.push(url.pathname.split('/').at(-1)!);
    return new Response('changed recipe');
  };
  await assert.rejects(restoreStarterWebCatalog({ recoverMarketplaceCatalogRelease: async () => assert.fail('must stay unpublished') },
    'team-fixture', artifacts, request), /recipe has changed/);
  assert.deepEqual(probes.sort(), Object.keys(starterWebStagingRecovery.files).sort());
});

test('recovery replays the publisher version overlay and preserves the original recipe', () => {
  const original = 'platform:\n  metadata:\n    name: starter-web\n    version: 0.1.1\nservices: {}\n';
  assert.equal(starterWebRecoveryConfiguration(original, starterWebStagingRecovery), original);
  for (const [fixture, expected] of [
    [starterWebStagingRecoveryProbes[0], { schema: 'starter-web-1', service: 'web', path: '/api/recovery-probe' }],
    [starterWebStagingRecoveryProbes[1], { schema: 'starter-web-2', previousSchema: 'starter-web-1', service: 'web', path: '/api/recovery-probe' }],
  ] as const) {
    const { platform } = parseComposeDeploymentConfiguration(starterWebRecoveryConfiguration(original, fixture));
    assert.deepEqual(platform.metadata, { name: 'starter-web', version: fixture.version });
    assert.deepEqual(platform.dataRecovery, expected);
  }
});
