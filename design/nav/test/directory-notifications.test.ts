import assert from 'node:assert/strict';
import test from 'node:test';
import {world} from '../../fixtures/entities/world.ts';
import {studioMail,studioMessage} from '../../fixtures/runtime/studio-mail.ts';

const origin='http://127.0.0.1:4328';
for (const event of ['removed-directory','publisher-directory','publication'] as const) {
  test(event+' requires the original account, installation and team permissions',async()=>{
    const source=world(event==='removed-directory'?'team-after-removal':'edition-list',origin);
    const {scenario,path}=studioMail[event];
    const target=world(scenario,'http://127.0.0.1:4329');
    const owner=target.teams.find(t=>t.id===(event==='publication'?'product-engineering':'fractalsynapse'))!;
    const original=structuredClone(source.spokes);
    const read=()=>studioMessage(source,target,event,'/preview');
    owner.role='member';
    assert.equal(read().status,409);
    owner.role='owner';
    target.session.subjectId='someone-else';
    assert.equal(read().status,409);
    target.session.subjectId='adrian';
    target.session.installationId='other';
    assert.equal(read().status,409);
    target.session.installationId=target.installation.id;
    const result=read();
    assert.equal(result.status,200);
    assert.ok((await result.text()).includes('href="/preview'+path+'"'));
    if (event==='publication') {
      target.deployments.entries.find(d=>d.id==='field-notes-staging')!.applied!.sourceCommit='0000000';
      assert.equal(read().status,409);
    } else if (event==='removed-directory') {
      assert.equal(source.owner,undefined);
      source.change!.approval!.digest='changed';
      assert.equal(read().status,409);
    } else {
      target.editions.releases=target.editions.releases.filter(r=>r.id!=='0.2.1');
      assert.equal(read().status,409);
    }
    assert.deepEqual(source.spokes,original);
    assert.equal(source.writes.size+target.writes.size,0);
  });
}

test('Workbench backup notice requires both verified pins and the team owner',()=>{
  const source=world('spoke',origin);
  const target=world('admin-backups',origin);
  const open=()=>studioMessage(source,target,'team-backups','/preview').status;
  assert.equal(open(),200);
  const team=source.teams.find(t=>t.id==='product-engineering')!;
  team.role='member';
  assert.equal(open(),409);
  team.role='owner';
  target.backups.points.pop();
  assert.equal(open(),409);
});
