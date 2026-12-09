import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { githubActionsIdentity, githubBuildAssignment, matchesGithubBuildRun } from '../src/github-actions-identity.ts';

test('GitHub build reports authenticate one fresh run and one spoke build attempt', async () => {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const key = { ...await exportJWK(publicKey), kid: 'build-fixture', alg: 'RS256', use: 'sig' };
  const identity = githubActionsIdentity(async (input) => {
    assert.equal(input instanceof Request ? input.url : String(input), 'https://token.actions.githubusercontent.com/.well-known/jwks');
    return Response.json({ keys: [key] });
  });
  const buildId = randomUUID();
  const endpoint = 'https://api.spoke.example/api/v2/worker/release-artifacts';
  const audience = endpoint + '#' + buildId + '-2';
  const intent = { repo: 'platfolio-fixtures/starter-web', repositoryId: '873', commit: 'a'.repeat(40), workflow: 'build.yaml', runId: 458 };
  const ref = 'refs/heads/main';
  const claims = { repository: intent.repo, repository_id: intent.repositoryId, sha: intent.commit, workflow_sha: intent.commit, ref,
    workflow_ref: intent.repo + '/.github/workflows/' + intent.workflow + '@' + ref,
    event_name: 'workflow_dispatch', run_id: '458', run_attempt: '1' };
  const token = (payload = claims, issued = Math.floor(Date.now() / 1000)) => new SignJWT(payload)
    .setProtectedHeader({ alg: 'RS256', kid: key.kid }).setIssuer('https://token.actions.githubusercontent.com')
    .setSubject('repo:' + intent.repo + ':ref:' + ref).setAudience(audience).setIssuedAt(issued).setExpirationTime('10m').sign(privateKey);
  const verified = await identity.verify(await token(), audience);
  assert(verified);
  assert.equal(matchesGithubBuildRun(verified, intent), true);
  assert.deepEqual(githubBuildAssignment(endpoint, audience), { buildId, attempt: 2 });
  assert.equal(githubBuildAssignment('https://other.example/api/v2/worker/release-artifacts', audience), undefined);
  assert.equal(githubBuildAssignment(endpoint, audience + '0000'), undefined);
  assert.equal(await identity.verify(await token(), 'another-installation'), undefined);
  assert.equal(await identity.verify(await token(claims, Math.floor(Date.now() / 1000) - 720), audience), undefined);
  for (const change of [{ repository_id: '882' }, { run_id: '459' }, { run_attempt: '2' },
    { sha: 'b'.repeat(40) }, { workflow_sha: 'b'.repeat(40) }, { event_name: 'pull_request' }]) {
    const other = await identity.verify(await token({ ...claims, ...change }), audience);
    assert(other);
    assert.equal(matchesGithubBuildRun(other, intent), false, JSON.stringify(change));
  }
});
