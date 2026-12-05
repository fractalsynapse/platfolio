import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { components } from '@platfolio/api-contract/product-types';
import { createWorkspaceReview, presentWorkspaceReview } from '../src/plan-review.ts';

const hex = (value: string) => 'sha256:' + value.repeat(64);
const release: components['schemas']['SpokePackage'] = {
  id: 'release-abc', version: '1.1.0', pin: {
    digest: hex('a'), kind: 'release', releaseId: 'release-abc', recipeDigest: hex('a'), sourceCommit: 'c'.repeat(40),
    images: [{ service: 'site', digest: hex('b'), repository: 'ghcr.io/platfolio-fixtures/site' }],
  },
};
const base = {
  id: 'f7da5a14-afd0-407f-8031-d2212d260175', installationId: 'hub', teamId: 'team-fixture', actorId: 'owner-fixture',
  intent: { action: 'launch', name: 'studio', packageReleaseId: release.id, hostingConnectionId: 'connection', providerWorkspace: 'workspace-id' },
  release, workspaceName: 'Engineering workspace', ownerAddressFingerprint: hex('f'), createdAt: '2026-06-01T00:00:00.000Z',
} as const;

test('a workspace review binds the package and target and shows a single production environment', () => {
  const record = createWorkspaceReview(base);
  const result = presentWorkspaceReview(record, 'https://preview.example.test');
  assert.equal(result.scope.environment, 'production');
  assert.equal(result.targetConnection, 'connection');
  assert.deepEqual(result.proposed, release.pin);
  assert.deepEqual(result.blockers, []);
  assert.match(result.changes.join(' '), /Engineering workspace/);
  assert.match(result.review?.href ?? '', /\/dashboard\/changes\//);
  assert.doesNotMatch(JSON.stringify(result), new RegExp(`owner-fixture|${base.ownerAddressFingerprint}`));
  const alternate = createWorkspaceReview({ ...base, intent: { ...base.intent, providerWorkspace: 'different' } });
  assert.notEqual(alternate.digest, record.digest);
  const replacement = createWorkspaceReview({ ...base, release: { ...release, pin: { ...release.pin, recipeDigest: hex('f') } } });
  assert.notEqual(replacement.digest, record.digest);
  assert.notEqual(createWorkspaceReview({ ...base, ownerAddressFingerprint: hex('e') }).digest, record.digest);
});
