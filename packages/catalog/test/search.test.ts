import assert from 'node:assert/strict';
import { test } from 'node:test';
import { InvalidCursor } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import { installationSearch } from '../src/search.ts';

test('search separates local scopes from published marketplace projection and scopes its continuation', async () => {
  const item: components['schemas']['Listing'] = {
    id: 'fixture-starter', slug: 'fixture-starter', title: 'Fixture Starter', kind: 'starter_template',
    status: 'published', summary: 'Starter web platform',
    publisher: { handle: 'fixture-publisher', displayName: 'Fixture Publisher', public: true },
  };
  const store = { readTeamDirectory: async () => [], listAppDrafts: async () => [], listAppEnvironments: async () => [],
    listAppWork: async () => [] };
  let requests = 0;
  const search = installationSearch(store, {
    includeApps: false, requireMarketplaceTeam: false, siteOrigin: 'https://hub.example.test', installationId: 'hub-fixture',
    marketplaceOrigin: async () => 'https://hub.example.test',
    async listPlatforms(query) {
      requests++;
      assert.equal(query.q, 'starter');
      assert.equal(query.limit, 2);
      return query.cursor === 'catalog-next' ? { items: [] } : {
        items: [item, { ...item, id: 'unlisted-starter', status: 'unlisted' }], nextCursor: 'catalog-next',
      };
    },
  });
  const local = await search('owner', { q: 'railway', scope: 'installation' });
  assert.equal(local.status, 200);
  assert.equal(requests, 0);
  const input = { q: ' Starter ', scope: 'marketplace', limit: 2 } as const;
  const listed = await search('owner', input);
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.body.items.map(({ id, link }) => [id, link.href]),
    [['fixture-starter', 'https://hub.example.test/marketplace/fixture-starter']]);
  const cursor = listed.body.nextCursor;
  assert.ok(cursor);
  await assert.rejects(search('another-owner', { ...input, cursor }), InvalidCursor);
  await assert.rejects(search('owner', { ...input, q: 'another', cursor }), InvalidCursor);
  assert.deepEqual(await search('owner', { ...input, cursor }), { status: 200, body: { items: [] } });
  assert.equal(requests, 2);
});
