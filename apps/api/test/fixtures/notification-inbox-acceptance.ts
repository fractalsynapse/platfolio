import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { physicalServiceName } from '@platfolio/contracts';
import type { Store } from '@platfolio/contracts';
import type { createProductClient } from '@platfolio/ui/sdk';
import type { components } from '@platfolio/api-contract/product-types';
import type { Client } from '@modelcontextprotocol/client';
import { databaseObservationLabel } from '@platfolio/api-contract/database-observation';
import { observeAppliedAppAvailability } from '../../src/observe-app-availability.ts';

type Actor = { Authorization: string };
type SDK = ReturnType<typeof createProductClient>;
type Scope = { teamId: string; appId: string; environment: string };

export async function prepareInboxRules(client: SDK, headers: Actor, scope: Scope) {
  for (const event of ['deployment_failed', 'release_applied', 'incident_resolved'] as const) {
    const result = await client.POST('/account/notification-rules', { headers, params: { header: { 'Idempotency-Key': randomUUID() } },
      body: { source: { kind: 'managed', ...scope }, event, frequency: 'immediate', recipient: { kind: 'primary' }, paused: false } });
    assert.equal(result.response.status, 201, JSON.stringify(result.error));
  }
}

export async function verifyManagedDatabaseHealth(store: Parameters<typeof observeAppliedAppAvailability>[0],
  client: SDK, mcp: Client, owner: Actor, outsider: Actor, scope: Scope) {
  const applied = await store.latestAppDeployment(scope);
  const database = applied?.managedDatabases?.[0];
  assert.ok(applied?.projectId && database);
  const read = (headers = owner) => client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}', { headers, params: { path: scope } });
  const current = (await read()).data!;
  const latestWorkload = current.evidence.find(({ source, freshness, reference }) => source === 'provider' && freshness === 'current' && !reference);
  assert.ok(latestWorkload?.observedAt);
  assert.equal((await read(outsider)).response.status, 404);
  let at = Math.max(Date.now(), ...current.evidence.map(({ observedAt }) => observedAt ? Date.parse(observedAt) : 0));
  async function sample(status: 'live' | 'crashed', instanceId = database!.instanceId,
    environment = scope.environment, projectId = applied!.projectId!, replicas = 1) {
    const capturedAt = new Date(++at).toISOString();
    await observeAppliedAppAvailability(store, scope.teamId, async ({ id }) => id === scope.appId ? {
      instanceId: scope.appId, projectExternalId: projectId, capturedAt, domains: [], ceilings: [],
      services: [{ name: physicalServiceName(database!.name, scope.environment), environment,
        externalId: instanceId, image: 'postgres:17', status, numReplicas: status === 'live' ? replicas : 0 }],
    } : undefined, () => new Date(at));
    return capturedAt;
  }
  async function check(result: 'verified' | 'failed' | 'unknown', observedAt: string) {
    const response = await read();
    assert.equal(response.response.status, 200, JSON.stringify(response.error));
    assert.deepEqual(response.data?.applied, current.applied);
    assert.deepEqual(response.data?.evidence.find(({ source, freshness, reference }) => source === 'provider' && freshness === 'current' && !reference), latestWorkload);
    const proof = response.data?.evidence.find(databaseObservationLabel);
    assert.equal(proof && databaseObservationLabel(proof), 'PostgreSQL · app-db');
    assert.equal(proof?.result, result);
    assert.equal(proof?.observedAt, observedAt);
    assert.equal(JSON.stringify(response.data).includes(database!.instanceId), false);
    assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_environment', arguments: scope })).structuredContent, { ok: true, result: response.data });
  }
  const observed = await sample('live');
  await check('verified', observed);
  await sample('crashed', database.instanceId, scope.environment, 'sibling-project');
  await check('verified', observed);
  await check('unknown', await sample('live', database.instanceId, 'staging'));
  await check('unknown', await sample('live', 'replacement'));
  await check('unknown', await sample('live', database.instanceId, scope.environment, applied.projectId, 0));
  await check('failed', await sample('crashed'));
  await check('verified', await sample('live'));
}

export async function verifyNotificationInbox(store: Parameters<typeof observeAppliedAppAvailability>[0] & Pick<Store, 'putTeamMember'>,
  client: SDK, owner: Actor, outsider: Actor, scope: Scope) {
  const applied = await store.latestAppDeployment(scope);
  assert.ok(applied?.projectId && applied.observed?.length);
  const signals = (headers = owner, query: { view?: 'all' | 'unread' | 'critical'; limit?: number; cursor?: string;
    event?: components['schemas']['NotificationEventKind'] } = {}) => client.GET('/account/notifications', { headers, params: { query } });
  const environment = () => client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}', { headers: owner, params: { path: scope } });
  let at = Date.now() - 4000;
  const sample = (status: 'live' | 'crashed' | 'deploying', project = applied.projectId!) => {
    at += 1000;
    return observeAppliedAppAvailability(store, scope.teamId, async ({ id }) => id === scope.appId ? {
      instanceId: scope.appId, projectExternalId: project, capturedAt: new Date(at).toISOString(), domains: [], ceilings: [],
      services: applied.observed!.map(({ service, deploymentId, digest }) => ({ name: physicalServiceName(service, scope.environment), environment: scope.environment,
        externalId: service, status, deployedDigest: digest, deploymentId, image: 'fixture', numReplicas: status === 'live' ? 1 : 0 })),
    } : undefined, () => new Date(at));
  };
  const routine = await signals(owner, { event: 'deployment_failed' });
  assert.equal(routine.response.status, 200, JSON.stringify(routine.error));
  assert.equal(routine.data?.items.length, 1);
  assert.ok(routine.data?.items[0]?.event.link?.href.includes('/deployments/'));
  await sample('crashed', 'unrelated-provider-project');
  await sample('crashed');
  assert.deepEqual((await signals(owner, { view: 'critical' })).data?.items, []);
  await sample('crashed');
  const critical = await signals(owner, { view: 'critical' });
  assert.equal(critical.response.status, 200, JSON.stringify(critical.error));
  const outage = critical.data?.items[0];
  assert.ok(outage);
  assert.equal(critical.data?.items.length, 1);
  assert.equal(outage.alertState, 'open');
  assert.equal(outage.event.target.environment, scope.environment);
  assert.equal((await environment()).data?.state, 'degraded');
  assert.deepEqual((await signals(outsider)).data, { items: [], totalUnread: 0 });

  const notificationId = outage.id;
  const request = randomUUID();
  const mark = (read: boolean, headers = owner, requestKey = request) => client.PUT('/account/notifications/{notificationId}', {
    headers, params: { path: { notificationId }, header: { 'Idempotency-Key': requestKey } }, body: { read },
  });
  assert.equal((await mark(true, outsider)).response.status, 404);
  const member = await client.GET('/account/session', { headers: outsider });
  assert.ok(member.data);
  const memberId = member.data.subjectId;
  assert.ok((await store.putTeamMember({ teamId: scope.teamId, personId: memberId, role: 'member' })).ok);
  assert.equal((await signals(outsider, { view: 'critical' })).data?.items[0]?.id, notificationId);
  assert.equal((await mark(true, outsider, randomUUID())).data?.read, true);
  const path = { teamId: scope.teamId, memberId };
  const membership = await client.GET('/teams/{teamId}/members/{memberId}', { headers: owner, params: { path } });
  assert.equal(membership.response.status, 200);
  const revoke = await client.DELETE('/teams/{teamId}/members/{memberId}', { headers: owner,
    params: { path, header: { 'Idempotency-Key': randomUUID(), 'If-Match': membership.response.headers.get('ETag')! } } });
  assert.equal(revoke.response.status, 204, JSON.stringify(revoke.error));
  assert.deepEqual((await signals(outsider)).data, { items: [], totalUnread: 0 });
  assert.equal((await mark(false, outsider, randomUUID())).response.status, 404);
  assert.equal((await signals(owner, { view: 'critical' })).data?.items[0]?.read, false);
  assert.equal((await mark(true)).data?.read, true);
  assert.equal((await mark(false)).response.status, 409);
  const stillCritical = await signals(owner, { view: 'critical' });
  assert.equal(stillCritical.data?.items[0]?.id, notificationId);
  assert.equal(stillCritical.data?.items[0]?.read, true);
  assert.equal(stillCritical.data?.totalUnread, critical.data!.totalUnread - 1);
  assert.equal((await mark(false, owner, randomUUID())).data?.read, false);
  assert.equal((await mark(true)).data?.read, true);
  assert.equal((await signals(owner, { view: 'critical' })).data?.items[0]?.read, false);
  await sample('deploying');
  assert.equal((await signals(owner, { view: 'critical' })).data?.items[0]?.id, notificationId);
  await sample('live');
  assert.deepEqual((await signals(owner, { view: 'critical' })).data?.items, []);
  assert.equal((await environment()).data?.state, 'healthy');
  const all = await signals();
  assert.equal(all.data?.items.find(({ id }) => id === notificationId)?.alertState, 'resolved');
  assert.equal(all.data?.items.filter(({ event }) => event.type === 'incident_resolved').length, 1);
  const first = await signals(owner, { limit: 1 });
  assert.ok(first.data?.nextCursor);
  assert.equal((await signals(outsider, { cursor: first.data.nextCursor })).response.status, 400);
}
