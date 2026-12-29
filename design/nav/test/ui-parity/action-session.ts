// Exercise the real loopback dispatcher and its lane lifecycle after building web.
import assert from 'node:assert/strict';
import { catalog } from '../../../viewer/catalog/index.ts';
import { lane } from './host.ts';

const service = await lane();
try {
  const id = catalog.landings.workspace.screen;
  const screen = catalog.screens[id]!;
  const open = () => service.prepare(id, screen.scenario!, screen.url!);
  const create = () =>
    fetch(service.apiOrigin + '/api/v2/teams', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'synthetic-test-1234567890' },
      body: JSON.stringify({ slug: 'interface-review', displayName: 'Interface review' }),
    });
  const first = await open();
  assert.equal((await create()).status, 405);
  first.beginInteraction();
  const response = await create();
  assert.equal(response.status, 201, await response.text());
  assert.ok(first.run.state.teams.some((t) => t.slug === 'interface-review'));
  const second = await open();
  assert.throws(first.beginInteraction, /Inactive interaction session/);
  assert.equal((await create()).status, 405);
  assert.ok(!second.run.state.teams.some((t) => t.slug === 'interface-review'));
  console.log('Fixture writes confined to the active interaction session');
} finally {
  service.stop();
}
