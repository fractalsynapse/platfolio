import {world} from '../../fixtures/entities/world.ts';
import {installedApp} from '../../fixtures/managed/access.ts';
import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {id,screens} from '../../fixtures/managed/states.ts';
import {draft,edit,materialize} from '../../fixtures/managed/draft.ts';

test('skipping the optional first administrator omits the invitation from progress and the receipt',()=>{
  const record=draft(id('install'));
  const input=new FormData();
  for (const [key,value] of Object.entries({intent:'draft',target:id('review'),platform:'app',administrator:'','app-name':'Library $&'})) input.set(key,value);
  assert.equal(edit(record,input),id('review'));
  const screen=(name:string)=>screens.find(row=>row.id===id(name))!;
  const ready=materialize(screen('ready'),record,'app');
  assert.equal(ready.notice?.title,'Library $& is ready');
  assert.equal(ready.sections.some(section=>section.title==='First administrator'),false);
  for (const stage of [ready,materialize(screen('progress'),record,'app')]) {
    const progress=stage.sections.flatMap(section=>section.children).find(block=>block.kind==='progress');
    assert.ok(progress && progress.stages.length===4);
    assert.equal(progress.stages.some(([label])=>label.includes('invitation')),false);
  }
  assert.equal(screen('ready').sections.length,2);
});

test('a managed deployment contributes a single app and linked access records to the team',()=>{
  const w=world('managed','http://127.0.0.1:4328');
  const record=draft(id('install'));
  record.fields['app:app-name']={value:'Studio library',label:'Studio library'};
  record.fields['app:environment']={value:'production-staging',label:'Staging and Production'};
  const settings=installedApp(w,record,id('ready'));
  assert.equal(installedApp(w,record,id('access')),settings);
  const apps=w.apps.filter(app=>app.displayName==='Studio library');
  assert.equal(apps.length,1);
  const app=apps[0]!;
  assert.equal(settings.access.scope.appId,app.id);
  assert.equal(settings.access.scope.teamId,app.teamId);
  assert.deepEqual(w.deployments.environments.get(app.id)?.map(row=>row.name),['production','staging']);
  assert.equal(settings.grants.length,2);
});
