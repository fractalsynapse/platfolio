import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { world } from '../../fixtures/entities/world.ts';
import { dispatch } from '../../fixtures/operations/product.ts';
import { createProductClient } from '../src/server/contracts.ts';

const origin = 'http://127.0.0.1:4328';
const params = { header: { 'Idempotency-Key': '12345678-1234-4234-8234-123456789abc' } };
function fixture(scenario: Parameters<typeof world>[0]) {
  const state = world(scenario, origin);
  return { state, client: createProductClient({ baseUrl: origin + '/api/v2', fetch: r => dispatch(state, r) }) };
}
test('creation updates only this directory, replays idempotently and rejects a conflicting address', async () => {
  const { client, state } = fixture('newcomer');
  const body = { displayName: 'Ink Lab', slug: 'ink-lab' };
  for (let i=0; i<2; i++) {
    const response = await client.POST('/teams', {params, body});
    assert.equal(response.data?.role, 'owner', JSON.stringify(state.traces));
  }
  assert.equal((await client.GET('/teams')).data?.items.length, 1);
  assert.equal((await fixture('newcomer').client.GET('/teams')).data?.items.length, 0);
  const conflict = await client.POST('/teams', { params: {header:{'Idempotency-Key':crypto.randomUUID()}}, body });
  assert.equal(conflict.response.status,409);
});
test('invitation grants only after acceptance and expired invitations cannot grant membership', async () => {
  for (const scenario of ['expired','continue-to-app'] as const) {
    const {client,state}=fixture(scenario);
    const team = () => client.GET('/team-addresses/{teamSlug}',{params:{path:{teamSlug:'fractalsynapse'}}});
    assert.equal((await team()).response.status,404);
    const accepted = await client.POST('/account/invitations/{invitationId}/acceptance', {params:{...params,path:{invitationId:'welcome'}}});
    assert.equal(accepted.response.status, scenario==='expired'?409:200, JSON.stringify(state.traces));
    assert.equal((await team()).data?.role, scenario==='expired'?undefined:'member');
  }
});
test('unknown operations have a local diagnostic', async () => {
  const {state}=fixture('member');
  assert.equal((await dispatch(state,new Request(origin+'/api/v2/unknown'))).status,501);
  assert.match(state.traces[0]!.issue!,/Unknown fixture/);
});
