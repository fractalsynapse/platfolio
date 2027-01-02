import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../fixtures/entities/world.ts';
import {workerPublicKey} from '../../fixtures/operations/railway-review.ts';
import {connectionOperation} from '../../fixtures/operations/connections.ts';
import {encryptRegistryHandoff} from '../../../packages/workspaces/src/recovery-crypto.ts';

test('registry handoffs bind the reviewed pin to the local worker and team',async()=>{
  const create=()=>world('access-upstream-new','http://127.0.0.1:4328');
  const w=create();
  const other=create();
  const team='product-engineering';
  const pin={origin:'https://registry.example',repository:'workbench/web',digest:'sha256:'+'5'.repeat(64)};
  const encryptedHandoff=await encryptRegistryHandoff(workerPublicKey(w),{
    ...pin,username:'example-reader',password:'synthetic-pull-only',
  });
  const send=(state:typeof w,changes:Record<string,string>={})=>
    connectionOperation(state,'attachExistingRegistry',{teamId:team},{...pin,encryptedHandoff,...changes});
  workerPublicKey(other);
  assert.equal(send(other)?.status,409);
  assert.equal(send(w,{encryptedHandoff:'example-registry'})?.status,409);
  assert.equal(send(w,{repository:'other/web'})?.status,409);
  assert.equal(send(w,{digest:'sha256:'+'4'.repeat(64)})?.status,409);
  assert.equal(w.access.registries.get(team)?.mode,'included');
  assert.equal(send(w)?.status,202);
  const registry=w.access.registries.get(team)!;
  assert.equal(registry.mode,'existing');
  assert.equal(registry.upstream?.digest,pin.digest);
  assert.equal(other.access.registries.get(team)?.mode,'included');
});
