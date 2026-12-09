import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { AppBuild } from '../../contracts/src/app-build.ts';
import type { AppDraft } from '../../contracts/src/app-draft.ts';
import { appSourcePin } from '../src/app-drafts.ts';
import { buildSourcePin, scopedBuildPin, verifiedBuildPin } from '../src/verified-build.ts';

test('identical build images at two commits have distinct deployment pins on the same saved definition', () => {
  const savedCommit = 'a1'.repeat(20);
  const candidate = 'b1'.repeat(20);
  const repository = 'platfolio-fixtures/approved-source';
  const composePath = 'infra/compose.yaml';
  const text = 'services:\n  web:\n    build: .\n';
  const composeDigest = 'sha256:' + createHash('sha256').update(text).digest('hex');
  const now = new Date().toISOString();
  const app: AppDraft = {
    id: randomUUID(), operationId: randomUUID(), teamId: 'local-team', authorId: 'local-owner',
    slug: 'fixture-web', displayName: 'Fixture web', kind: 'starter_template',
    requestDigest: composeDigest, inputDigest: composeDigest, createdAt: now,
    compose: { filename: composePath, text, digest: composeDigest, repositorySource: { repository, commit: savedCommit, composePath } },
  };
  const before = appSourcePin(app.compose)!;
  const build: AppBuild = {
    id: randomUUID(), appId: app.id, teamId: app.teamId, actorId: app.authorId, environment: 'staging', requestKey: 'a'.repeat(64),
    source: { repository, commit: savedCommit, workflow: 'build.yaml' }, definitionCommit: savedCommit, composeDigest, pinDigest: before.digest,
    createdAt: now, updatedAt: now, nextCheck: now, state: 'succeeded', attempt: 1, revision: 1,
    verifiedArtifacts: { verifiedAt: now, artifacts: [{
      service: 'web', repository: 'registry.fixture.test/platfolio/local-team/projects/fixture-web/web',
      digest: 'sha256:' + '9'.repeat(64), mediaType: 'application/vnd.oci.image.manifest.v1+json',
    }] },
  };
  const newer = { ...build, source: { ...build.source, commit: candidate } };

  assert.deepEqual(buildSourcePin(build), before);
  assert.equal(buildSourcePin(newer).sourceCommit, candidate);
  assert.notEqual(buildSourcePin(newer).digest, before.digest);
  assert.notEqual(verifiedBuildPin(newer)?.digest, verifiedBuildPin(build)?.digest);
  assert.deepEqual(scopedBuildPin(newer, app, 'staging'), verifiedBuildPin(newer));
  assert.equal(scopedBuildPin(newer, app, 'production'), undefined);
  assert.equal(scopedBuildPin({ ...newer, definitionCommit: candidate }, app, 'staging'), undefined);
  assert.equal(scopedBuildPin({ ...newer, source: { ...newer.source, repository: 'platfolio-fixtures/other' } }, app, 'staging'), undefined);
});
