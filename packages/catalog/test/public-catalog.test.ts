import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MarketplaceCatalogPublication } from '@platfolio/contracts';
import { InvalidCursor } from '@platfolio/api-contract';
import { publicCatalog } from '../src/index.ts';

function published(id: string, visibility: MarketplaceCatalogPublication['visibility'] = 'published'): MarketplaceCatalogPublication {
  return {
    platform: { id, slug: id, title: 'Starter ' + id, publisherTeamId: 'publisher-fixture', variant: 'starter-template' },
    descriptor: { platformId: id, version: '0.1.0', source: { repo: 'platfolio-fixtures/starter', revision: 'a'.repeat(40) }, images: [], installer: 'starter-web@1' },
    delivery: 'source', composeDigest: 'sha256:' + 'b'.repeat(64), releaseId: 'fixture-release',
    publisher: 'fixture-publisher', visibility, summary: 'A web application',
    firstPublishedAt: '2026-12-01T00:00:00.000Z', publishedAt: '2026-12-01T00:00:00.000Z', acquisitions: 0,
    presentation: { topics: ['web-development'], technologies: ['typescript'] },
  };
}

test('filters approved publications and keeps direct unlisted and retired access', () => {
  const catalog = publicCatalog([published('web'), published('hidden', 'unlisted'), published('retired', 'retired')]);
  const found = catalog.listPlatforms({ q: 'application', topic: 'web-development', technology: 'typescript', price: 'free' });
  assert.deepEqual(found.items.map(({ id }) => id), ['web']);
  assert.deepEqual(catalog.listPlatforms({ technology: 'go' }), { items: [] });
  assert.equal(catalog.getPlatform('hidden')?.status, 'unlisted');
  assert.equal(catalog.getPlatform('retired')?.status, 'retired');
  assert.equal(catalog.getPlatform('missing'), undefined);
});

test('sorts using distinct acquisition counts and refuses a cursor from a different filter', () => {
  const popular = { ...published('zulu'), acquisitions: 10 };
  const catalog = publicCatalog([published('alpha'), popular, published('beta')]);
  const first = catalog.listPlatforms({ sort: 'popular', limit: 1 });
  assert.deepEqual(first.items.map(({ id }) => id), ['zulu']);
  const cursor = first.nextCursor;
  assert.ok(cursor);
  const second = catalog.listPlatforms({ sort: 'popular', cursor, limit: 2 });
  assert.deepEqual(second.items.map(({ id }) => id), ['alpha', 'beta']);
  assert.throws(() => catalog.listPlatforms({ cursor, q: 'application' }), InvalidCursor);
});

test('returns the exact source pin and excludes repository and delivery credentials from public metadata', () => {
  const input = published('web');
  const catalog = publicCatalog([input]);
  const release = catalog.getPlatformRelease('web', input.releaseId);
  assert.equal(release?.pin.composeDigest, input.composeDigest);
  assert.equal(release?.pin.sourceCommit, input.descriptor.source?.revision);
  assert.doesNotMatch(JSON.stringify(release), /platfolio-fixtures|installer/);
  assert.equal(catalog.getPlatformRelease('web', 'missing'), undefined);
});

test('an OCI pin commits to Compose, deployment configuration, and inventory', () => {
  const input = published('web');
  const image = 'registry.example.test/private/web@sha256:' + 'c'.repeat(64);
  const bundle = {
    compose: 'services: {}', inventory: 'variables: []', offer: 'free' as const,
    deployment: { configuration: 'services: {}', services: { web: image, worker: image } },
  };
  function pin(value: typeof bundle) {
    return publicCatalog([{
      ...input, delivery: 'hub_registry', platform: { ...input.platform, variant: 'hosted-application' },
      descriptor: { platformId: 'web', version: '0.1.0', installer: 'starter-web@1', images: [image], bundle: value },
    }]).getPlatformRelease('web', input.releaseId)?.pin;
  }
  const result = pin(bundle);
  assert.match(result?.recipeDigest ?? '', /^sha256:[0-9a-f]{64}$/);
  assert.deepEqual(result?.images?.map(({ service }) => service), ['web', 'worker']);
  assert.doesNotMatch(JSON.stringify(result), /registry\.example/);
  assert.notEqual(pin({ ...bundle, inventory: 'variables: {}' })?.recipeDigest, result?.recipeDigest);
  assert.notEqual(pin({ ...bundle, deployment: { ...bundle.deployment, configuration: 'services: []' } })?.recipeDigest, result?.recipeDigest);
  assert.equal(pin({ ...bundle, deployment: { ...bundle.deployment, services: { worker: image, web: image } } })?.recipeDigest, result?.recipeDigest);
});
