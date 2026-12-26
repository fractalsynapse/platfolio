import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { githubConnectionFixture } from '../../../control-plane/test/fixtures-github-connection.ts';

const site = new URL(process.env.PLATFOLIO_SITE_ORIGIN!);
const path = process.env.PLATFOLIO_TEST_GITHUB_STATE!;
assert.equal(site.hostname, '127.0.0.1');
assert.ok(path.endsWith('/github-fixture.json'));
const before = globalThis.fetch;
const read = () => JSON.parse(readFileSync(path, 'utf8')) as { state: string; installation: 'none' | 'selected' };
const fixture = githubConnectionFixture(site.origin, () => read().state);
fixture.buildBehavior.advanceSource = true;
fixture.scope.repositoryCreation = true;

globalThis.fetch = async (input, init) => {
  const target = new URL(input instanceof Request ? input.url : input);
  if (target.origin !== 'https://api.github.com') return before(input, init);
  const current = read();
  fixture.scope.installation = current.installation;
  const reply = await fixture.fetcher(input, init);
  if (target.pathname === '/app/installations/42' && init?.method === 'DELETE') {
    assert.equal(reply.status, 202);
    writeFileSync(path, JSON.stringify({ ...current, installation: 'none' }));
  }
  return reply;
};
