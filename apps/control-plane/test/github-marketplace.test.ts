import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchesPublishingWorkflow } from '../src/github-marketplace.ts';

test('publishing job claims pin the selected repository identity, workflow path, event, and commit', () => {
  const intent = { repositoryId: '456', repo: 'platfolio-fixtures/web', ref: 'refs/heads/main', commit: 'a'.repeat(40) };
  const claims = {
    repository_id: intent.repositoryId, repository: intent.repo, ref: intent.ref, sha: intent.commit,
    workflow_sha: intent.commit, workflow_ref: intent.repo + '/.github/workflows/marketplace-release.yml@' + intent.ref,
    event_name: 'repository_dispatch',
  };
  assert.ok(matchesPublishingWorkflow(claims, intent));
  for (const key of Object.keys(claims)) {
    assert.equal(matchesPublishingWorkflow({ ...claims, [key]: 'other' }, intent), false, key);
  }
});
