import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AppDraft } from './app-draft.ts';
import type { Store } from './persistence.ts';

export async function proveAppWorkHistory(store: Store, draft: AppDraft, outsiderTeam: string) {
  const { id: appId, teamId, authorId: personId } = draft;
  const compose = draft.compose!;
  const { repository, commit } = compose.repositorySource!;
  const reserve = (requestKey: string, createdAt: string) => store.reserveAppBuild({ id: randomUUID(), teamId, appId,
    actorId: personId, environment: 'production', source: { repository, commit, workflow: 'build.yaml' },
    definitionCommit: commit, composeDigest: compose.digest, pinDigest: compose.digest, requestKey, createdAt });
  const first = await reserve('1'.repeat(64), '2026-01-01T00:00:00.000Z');
  assert.ok(first);
  assert.ok(await store.writeAppBuild({ ...first, state: 'failed', revision: 1 }));
  const second = await reserve('2'.repeat(64), '2026-01-01T00:00:01.000Z');
  assert.ok(second);
  const scope = { teamId, appId, personId, environment: 'production', limit: 1 };
  const page = await store.listAppWork(scope);
  assert.deepEqual(page, [{ id: second.id, appId, environment: 'production', createdAt: second.createdAt, kind: 'build' }]);
  assert.deepEqual((await store.listAppWork({ ...scope, before: page[0]! })).map(({ id }) => id), [first.id]);
  assert.deepEqual(await store.listAppWork({ ...scope, environment: 'staging' }), []);
  assert.deepEqual(await store.listAppWork({ ...scope, teamId: outsiderTeam }), []);
  const [environment] = await store.listAppEnvironments(teamId, appId);
  assert.ok(environment);
  const deployment = { id: randomUUID(), teamId, appId, environment: environment.name, actorId: personId,
    action: 'deploy' as const, mappingRevision: environment.revision, createdAt: '2026-01-01T00:00:02.000Z' };
  const expiresAt = '2099-01-01T00:00:00.000Z';
  const reviews = { installationId: 'fixture-spoke', now: '2026-12-01T00:00:00.000Z' };
  assert.ok(await store.reserveWorkspaceReview({ id: deployment.id, teamId, actorId: personId, requestKey: randomUUID(),
    intentDigest: 'a'.repeat(64), digest: 'b'.repeat(64), expiresAt,
    document: { kind: 'deployment', mappingRevision: environment.revision,
      plan: { action: deployment.action, scope: { installationId: reviews.installationId, teamId, appId, environment: environment.name } } } }));
  const attention = { ...scope, states: ['failed', 'uncertain'] as const, reviews };
  const [review] = await store.listAppWork(attention);
  assert.equal(review?.id, deployment.id);
  assert.equal(review.kind, 'review');
  assert.deepEqual((await store.listAppWork({ ...attention, before: review })).map(({ id }) => id), [first.id]);
  const scopedOut = [{ ...reviews, installationId: 'other-spoke' }, { ...reviews, now: expiresAt }];
  for (const reviews of scopedOut) assert.deepEqual((await store.listAppWork({ ...attention, reviews })).map(({ id }) => id), [first.id]);
  const approvalId = randomUUID();
  assert.ok(await store.approveWorkspaceReview(deployment.id, personId, 'b'.repeat(64), approvalId, deployment.createdAt));
  const queued = await store.reserveAppDeployment({ ...deployment, approvalId });
  assert.ok(queued);
  assert.deepEqual((await store.listAppWork({ ...scope, limit: 10, reviews })).filter(({ id }) => id === deployment.id)
    .map(({ kind }) => kind), ['deployment']);
  const failedDeployment = await store.writeAppDeployment({ ...queued, state: 'failed', reason: 'runtime', attempts: 1, revision: 1 });
  assert.ok(failedDeployment);
  const failed = { ...scope, states: ['failed'] as const };
  const [latestFailed] = await store.listAppWork(failed);
  assert.equal(latestFailed?.kind, 'deployment');
  assert.equal(latestFailed.id, deployment.id);
  assert.deepEqual((await store.listAppWork({ ...failed, before: latestFailed })).map(({ id }) => id), [first.id]);
  assert.deepEqual((await store.listAppWork({ ...scope, states: ['queued'] })).map(({ id }) => id), [second.id]);
  assert.deepEqual(await store.listAppWork({ ...scope, states: [] }), []);
  assert.deepEqual(await store.listAppWork({ ...failed, teamId: outsiderTeam }), []);
  const activity = { teamId, personId, types: ['build_requested', 'build_blocked'] as const, limit: 3 };
  const events = await store.listTeamActivity(activity);
  assert.deepEqual(events.map(({ action }) => action), ['activity.build_requested', 'activity.build_blocked', 'activity.build_requested']);
  assert.deepEqual((await store.listTeamActivity({ ...activity, types: ['build_blocked'], before: events[1]!.id })).map(({ id }) => id), []);
  assert.deepEqual((await store.listTeamActivity({ ...activity, before: events[0]!.id })).map(({ id }) => id), events.slice(1).map(({ id }) => id));
  assert.deepEqual(await store.listTeamActivity({ ...activity, teamId: outsiderTeam }), []);

  const reserveReviewedReplacement = async () => {
    const replacement = { ...deployment, id: randomUUID(), createdAt: '2026-01-01T00:00:03.000Z' };
    assert.ok(await store.reserveWorkspaceReview({ id: replacement.id, teamId, actorId: personId, requestKey: randomUUID(),
      intentDigest: 'c'.repeat(64), digest: 'd'.repeat(64), expiresAt,
      document: { kind: 'deployment', mappingRevision: environment.revision,
        plan: { action: replacement.action, scope: { installationId: reviews.installationId, teamId, appId, environment: environment.name } } } }));
    const approvalId = randomUUID();
    assert.ok(await store.approveWorkspaceReview(replacement.id, personId, 'd'.repeat(64), approvalId, replacement.createdAt));
    return store.reserveAppDeployment({ ...replacement, approvalId });
  };
  const competing = await Promise.all([reserveReviewedReplacement(), reserveReviewedReplacement()]);
  assert.equal(competing.filter(Boolean).length, 1);
  const replacement = competing.find(Boolean);
  assert.ok(replacement);
  const retry = { ...failedDeployment, state: 'queued' as const, revision: 2 };
  assert.equal(await store.writeAppDeployment(retry), undefined);
  const unconfirmed = await store.writeAppDeployment({ ...replacement, state: 'uncertain', attempts: 1, revision: 1 });
  assert.ok(unconfirmed);
  assert.equal(await reserveReviewedReplacement(), undefined);
  assert.ok(await store.writeAppDeployment({ ...unconfirmed, state: 'succeeded', revision: 2 }));
  assert.equal(await reserveReviewedReplacement(), undefined);
  assert.equal(await store.writeAppDeployment(retry), undefined);
  assert.deepEqual(await store.readAppDeployment(deployment.id), failedDeployment);
}
