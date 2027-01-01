import assert from 'node:assert/strict';
import test from 'node:test';
import {world} from '../../../fixtures/entities/world.ts';
import {registryMail,registryMessage} from '../../../fixtures/runtime/registry-mail.ts';

test('Registry mail cannot erase the current key or cross team, role or registry boundaries',()=>{
  const origin='http://127.0.0.1:4328';
  for (const kind of ['initial','repository'] as const) {
    const source=world('access-included',origin);
    const target=world(registryMail[kind].scenario,origin);
    const keys=structuredClone(source.access.keys);
    const send=()=>registryMessage(source,target,kind,origin).status;
    assert.equal(send(),200);
    assert.deepEqual(source.access.keys,keys);
    assert.equal(registryMessage(source,source,kind,origin).status,409);
    const team='product-engineering';
    const owner=target.teams.find(t=>t.id===team)!;
    owner.role='member';
    assert.equal(send(),409);
    owner.role='owner';
    const account=target.access.registries.get(team)!;
    account.origin='https://another.example';
    assert.equal(send(),409);
    account.origin='https://registry.studio.example';
    assert.equal(send(),200);
    source.access.keys.get(team)![0]!.repository='unrelated/web';
    assert.equal(send(),409);
  }
});
