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

test('the update review binds both pins and the original production placement', () => {
  const previous = { ...release.pin, releaseId: 'prior-release', digest: hex('e'), recipeDigest: hex('e'),
    images: [{ service: 'site', digest: hex('d'), repository: 'ghcr.io/platfolio-fixtures/site' }] };
  const update = {
    id: base.id, actorId: base.actorId, teamId: base.teamId, installationId: base.installationId,
    createdAt: base.createdAt, release, workspaceName: base.workspaceName, hostingConnectionId: 'saved-connection',
    intent: { action: 'update', spokeId: 'saved-spoke', expectedReleaseId: 'prior-release', packageReleaseId: release.id },
    target: { id: 'saved-spoke', projectId: 'saved-project', workspaceId: 'saved-workspace', name: 'studio', requested: ['production'] },
    expected: previous,
  } as const;
  const reviewed = createWorkspaceReview(update);
  const plan = presentWorkspaceReview(reviewed, 'https://preview.example.test');
  assert.equal(plan.action, 'update_private_workspace');
  assert.equal(plan.scope.spokeId, 'saved-spoke');
  assert.deepEqual(plan.expected, previous);
  assert.deepEqual(plan.proposed, release.pin);
  assert.equal(plan.services?.[0]?.change, 'update');
  const addition = createWorkspaceReview({ ...update, release: { ...release, pin: { ...release.pin,
    images: [...release.pin.images!, { service: 'auxiliary-worker', digest: hex('c') }] } } });
  const changed = presentWorkspaceReview(addition, 'https://preview.example.test');
  assert.equal(changed.services?.find(({ service }) => service === 'auxiliary-worker')?.change, 'create');
  assert.ok(changed.changes.includes('Add auxiliary-worker as a private service.'));
  assert.notEqual(addition.digest, reviewed.digest);
  assert.notEqual(reviewed.digest, createWorkspaceReview({ ...update, target: { ...update.target, projectId: 'other-project' } }).digest);
  assert.throws(() => createWorkspaceReview({ ...update, intent: { ...update.intent, expectedReleaseId: 'other-release' } }));
});
