import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createProductClient } from '@platfolio/ui/sdk';
import { readActivityPage } from '../src/server/team-activity.ts';

test('Activity page cursors stay with the team, app, environment, and event type', async () => {
  const queries: Array<string | null> = [];
  const upstream = 'upstream-cursor';
  const client = createProductClient({ baseUrl: 'https://workspace.example/api/v2', fetch: async (request) => {
    const cursor = new URL(request.url).searchParams.get('cursor');
    queries.push(cursor);
    return Response.json({
      items: Array.from({ length: 30 }, (_, i) => ({ id: String(i), target: { appId: 'app', environment: 'staging' } })),
      ...(cursor ? {} : { nextCursor: upstream }),
    });
  } });
  const scope = { appId: 'app', environment: 'staging', type: 'deployment' };
  const first = await readActivityPage(client, 'team-one', scope);
  assert.ok('nextCursor' in first && first.nextCursor);
  assert.notEqual(first.nextCursor, upstream);
  assert.equal((await readActivityPage(client, 'team-one', { ...scope }, first.nextCursor)).status, 200);
  assert.deepEqual(queries, [null, upstream]);
  for (const changed of [{ ...scope, appId: 'other' }, { ...scope, environment: 'production' }, { ...scope, type: 'build' }]) {
    assert.deepEqual(await readActivityPage(client, 'team-one', changed, first.nextCursor), { status: 400 });
  }
  assert.deepEqual(await readActivityPage(client, 'team-two', scope, first.nextCursor), { status: 400 });
  assert.deepEqual(await readActivityPage(client, 'team-one', scope, upstream), { status: 400 });
  assert.deepEqual(queries, [null, upstream]);
});
