import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { customerGithubBuilds } from '../../../packages/deployments/src/hosting/customer-github-builds.ts';
import { githubConnectionFixture, githubFixtureCommit, githubFixtureTag, githubFixtureRepo } from './fixtures-github-connection.ts';

test('source builds scope GitHub tokens, reject a moved tag, and recover a lost dispatch by exact run identity', async () => {
  const fixture = githubConnectionFixture('http://127.0.0.1:6102', () => 'fixture');
  const conn = customerGithubBuilds(async (repository) => repository === githubFixtureRepo ? {
    id: 123, fullName: repository, appId: 27, installationId: 42, privateKeyPem: fixture.pem,
  } : undefined, (input, init) => fixture.fetcher(input, { ...init, redirect: 'error' }));
  const build = { repository: githubFixtureRepo, commit: githubFixtureCommit, tag: githubFixtureTag, workflow: 'build.yaml', buildId: randomUUID(), attempt: 1 };
  assert.deepEqual(await conn.dispatch({ ...build, repository: 'platfolio-fixtures/different' }), { state: 'blocked', reason: 'connection' });
  fixture.buildBehavior.head = 'b'.repeat(40);
  assert.deepEqual(await conn.dispatch(build), { state: 'blocked', reason: 'source' });
  assert.equal(fixture.builds.size, 0);
  fixture.buildBehavior.head = githubFixtureCommit;
  fixture.buildBehavior.dropDispatchResponse = true;
  assert.deepEqual(await conn.dispatch(build), { state: 'unconfirmed' });
  assert.deepEqual(await conn.observe({ ...build, buildId: randomUUID() }), { state: 'unconfirmed' });
  assert.deepEqual(await conn.observe(build), { state: 'failed', runId: 1, repositoryId: 123 });
  fixture.buildBehavior.dropDispatchResponse = false;
  const retry = { ...build, attempt: 2 };
  assert.deepEqual(await conn.dispatch(retry), { state: 'running', runId: 2, repositoryId: 123 });
  fixture.buildBehavior.wrongHead = true;
  assert.deepEqual(await conn.observe({ ...retry, runId: 2 }), { state: 'blocked', reason: 'source' });
  fixture.buildBehavior.wrongHead = false;
  assert.deepEqual(await conn.observe({ ...retry, runId: 2 }), { state: 'built', runId: 2, repositoryId: 123 });
  assert.equal(fixture.calls.revoked, fixture.calls.tokens);
});
