import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { InstallationProvider } from '../../contracts/src/installation-provider.ts';
import { workspaceConnections } from '../src/connections.ts';

const first = { teamId: 'team-1', personId: 'person-1' };
const other = { teamId: 'team-1', personId: 'person-2' };
const foreign = { teamId: 'team-2', personId: 'person-1' };
const path = '/dashboard/teams/first/spokes/new';

test('a verified Railway grant returns to the initiating action and exposes only the selected workspace', async () => {
  let time = Date.parse('2026-07-01T00:00:00.000Z');
  let requests = 0;
  let exchanges = 0;
  const provider: InstallationProvider = {
    id: 'railway', revision: 'a'.repeat(40),
    authorize() {
      const state = 'fixture-state-' + ++requests;
      return { state, url: 'https://railway.example.test/authorize?state=' + state, async complete(input) {
        exchanges++;
        assert.equal(input.state, state);
        if (input.error || !input.code) throw new Error('consent denied');
        return { expires: time + 120_000, workspaces: [
          { id: 'workspace-1', name: 'Target workspace' }, { id: 'workspace-2', name: 'Other workspace' },
        ], async launch() {}, async maintain() {} };
      } };
    },
  };
  const flows = workspaceConnections(provider, () => time);
  const start = { key: 'fixture-once', label: 'Connect Railway', path, resource: 'workspace-1' };
  const begun = flows.begin(first, start);
  assert.equal(begun.status, 200);
  assert.deepEqual(flows.begin(first, start), begun);
  assert.equal(flows.begin(first, { ...start, resource: 'workspace-2' }).status, 409);
  assert.equal(requests, 1);
  assert.deepEqual(flows.list(first), []);
  const waiting = { code: 'fixture-code', state: 'fixture-state-1', issuer: 'https://railway.example.test', error: '' };
  assert.equal(await flows.complete({ ...waiting, state: 'unrelated' }, async () => true), undefined);
  const simultaneous = await Promise.all([flows.complete(waiting, async () => true), flows.complete(waiting, async () => true)]);
  assert.deepEqual(simultaneous, [path, undefined]);
  assert.equal(exchanges, 1);
  const [connection] = flows.list(first);
  assert.ok(connection);
  assert.equal(connection.status, 'verified');
  assert.equal(connection.label, 'Target workspace');
  assert.deepEqual(connection.allowedResources, ['workspace-1']);
  assert.deepEqual(flows.list(other), []);
  assert.deepEqual(flows.list(foreign), []);
  assert.equal(flows.grant(other, connection.id, 'workspace-1'), undefined);
  assert.equal(flows.grant(first, connection.id, 'workspace-2'), undefined);
  assert.ok(flows.grant(first, connection.id, 'workspace-1'));
  const target = { id: 'spoke-fixture', projectId: 'project-fixture', name: 'fixture', workspaceId: 'workspace-1', requested: ['production'] as const };
  assert.equal(flows.updateConnection(first, target)?.maintain, flows.grant(first, connection.id, 'workspace-1')?.maintain);
  assert.equal(flows.updateConnection(other, target), undefined);
  assert.equal(flows.updateConnection(foreign, target), undefined);
  assert.equal(flows.updateConnection(first, { ...target, workspaceId: 'workspace-2' }), undefined);
  const initial = flows.revision(first, connection.id)!;
  assert.equal(flows.begin(first, { label: start.label, path, key: 'fixture-pending-disconnect' }).status, 200);
  assert.equal(flows.disconnect(other, connection.id, initial, 'plan'), false);
  assert.equal(flows.disconnect(first, connection.id, initial, 'plan'), true);
  assert.equal(flows.disconnect(first, connection.id, initial, 'plan'), true);
  assert.equal(flows.disconnect(first, connection.id, initial, 'other-plan'), false);
  assert.equal(flows.grant(first, connection.id, 'workspace-1'), undefined);
  assert.equal(flows.updateConnection(first, target), undefined);
  assert.equal(await flows.complete({ ...waiting, state: 'fixture-state-2' }, async () => true), path);
  assert.equal(flows.list(first).find(({ id }) => id === connection.id)?.status, 'revoked');
  assert.equal(flows.grant(first, connection.id, 'workspace-1'), undefined);
  assert.equal(flows.list(first).find(({ allowedResources }) => allowedResources?.includes('workspace-2'))?.status, 'verified');
  assert.equal(flows.begin(first, { ...start, key: 'fixture-fresh-consent' }).status, 200);
  await flows.complete({ ...waiting, state: 'fixture-state-3' }, async () => true);
  assert.equal(flows.disconnect(first, connection.id, initial, 'plan'), false);
  assert.ok(flows.grant(first, connection.id, 'workspace-1'));
  time += 121_000;
  assert.equal(flows.grant(first, connection.id, 'workspace-1'), undefined);
  assert.equal(flows.list(first)[0]?.status, 'expired');

  flows.begin(first, { ...start, key: 'fixture-after-expiry' });
  assert.equal(await flows.complete({ ...waiting, state: 'fixture-state-4' }, async () => false), path);
  assert.equal(exchanges, 3, 'a former owner cannot complete the handoff');
  flows.begin(first, { ...start, key: 'fixture-on-refusal' });
  assert.equal(await flows.complete({ ...waiting, state: 'fixture-state-5', error: 'access_denied' }, async () => true), path);
  assert.equal(flows.list(first).filter(({ status }) => status === 'verified').length, 0);

  const expired = flows.begin(first, { ...start, key: 'fixture-expired-callback' });
  assert.ok('body' in expired);
  time = Date.parse(expired.body.expiresAt) + 1;
  const fresh = flows.begin(first, { ...start, key: 'fixture-fresh-callback' });
  assert.equal(fresh.status, 200);
  const late = { ...waiting, state: 'fixture-state-6' };
  assert.equal(await flows.complete(late, async () => true), path + '?railway=expired');
  assert.equal(await flows.complete(late, async () => true), undefined);
  assert.equal(exchanges, 4, 'the expired callback never exchanges its code');
  assert.equal(await flows.complete({ ...waiting, state: 'fixture-state-7' }, async () => true), path);
  assert.equal(exchanges, 5, 'the fresh consent can still be exchanged');
});
