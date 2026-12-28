import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { readProductContract } from '@platfolio/api-contract/product';
import type { RankedProposal } from '@platfolio/contracts';
import { bindPublicReader, toolArguments } from '../src/public-operations.ts';
import { publicProposalReaders } from '../src/public-proposals.ts';

const read = (name: string) => readFileSync(new URL('../../../design/' + name + '.yaml', import.meta.url), 'utf8');
const contract = readProductContract({ openapi: read('openapi'), sitemap: read('sitemap'), mcp: read('mcp') });

test('proposal lists apply delivery and voting filters before paging and exclude rehearsal release details', async () => {
  const publishedAt = '2026-04-01T00:00:00Z';
  const proposals: RankedProposal[] = Array.from({ length: 286 }, (_, index) => ({
    id: 'proposal-' + index, title: 'Proposal ' + index, status: 'proposed', summary: 'Public summary',
    publishedAt, credits: index, supporters: index > 0 ? 1 : 0,
  }));
  proposals[0]!.reviewStatus = { revision: 1, decision: 'accepted', explanation: 'Private review rationale' };
  proposals[1]!.milestone = {
    id: 'event-1', state: 'delivered', at: publishedAt,
    release: { kind: 'published', version: '1.2.3', notesUrl: 'https://example.test/verified-release' },
  };
  proposals[2]!.milestone = {
    id: 'event-2', state: 'delivered', at: publishedAt,
    release: { kind: 'rehearsal', version: '1.2.3', notesUrl: 'https://example.test/internal-rehearsal' },
  };
  const { operations } = publicProposalReaders({
    async listLatestPublicProposalEditions() { return []; },
    async listPublicProposalEditions() { return []; },
    async listTeamProposalRanking(project, cycle) {
      assert.equal(project, 'project-fixture');
      assert.equal(cycle, '2026-12-01T00:00:00.000Z');
      return proposals;
    },
  }, 'project-fixture', () => new Date('2026-12-09T00:00:00Z'));

  const list = bindPublicReader(contract, 'listProposals', operations.listProposals);
  const get = bindPublicReader(contract, 'getProposal', operations.getProposal);
  const active = await list.call({ path: {}, query: { delivery: 'active', limit: '1', votable: 'false' } });
  assert.equal(active.status, 200);
  assert.ok('items' in active.body && 'nextCursor' in active.body);
  const mcp = await list.call(toolArguments({ delivery: 'query:delivery', limit: 'query:limit', votable: 'query:votable' },
    { delivery: 'active', limit: 1, votable: false }));
  assert.deepEqual(mcp, active);
  assert.deepEqual(await list.call({ path: {}, query: { delivery: 'active', state: 'delivered' } }),
    { status: 200, body: { items: [] } });
  const next = await list.call({ path: {}, query: { delivery: 'active', limit: '1', votable: 'false', cursor: active.body.nextCursor } });
  assert.equal(next.status, 200);
  assert.equal((await list.call({ path: {}, query: { delivery: 'delivered', cursor: active.body.nextCursor } })).status, 400);
  const delivered = await list.call({ path: {}, query: { delivery: 'delivered' } });
  assert.ok(JSON.stringify(delivered).includes('verified-release'));
  assert.ok(!JSON.stringify(delivered).includes('internal-rehearsal'));
  assert.ok(!JSON.stringify(active).includes('Private review rationale'));
  assert.equal((await get.call({ path: { proposalId: 'proposal-285' }, query: {} })).status, 200);
  const archived = await list.call({ path: {}, query: { q: 'Proposal 285' } });
  assert.ok(JSON.stringify(archived).includes('proposal-285'));
});
