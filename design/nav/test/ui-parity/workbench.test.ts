import assert from 'node:assert/strict';
import test from 'node:test';
import {enrollmentHistory} from './workbench.ts';
import {accepted} from './readiness.ts';
import {catalog} from '../../../viewer/catalog/index.ts';

test('Workbench verification keeps the invitation pending and requires a separate app-grant read on each gateway',()=>{
  const action=Object.values(catalog.screens).find(s=>s.scenario==='enroll-verify')!.actions![0]!;
  const visited=enrollmentHistory('verify','Verify email');
  assert.equal(visited.at(-1),'Pending acceptance');
  assert.equal(enrollmentHistory('accept','Accept invitation and open Workbench').at(-1),'Active');
  assert.equal(enrollmentHistory('projects','Sign out').at(-1),'Active');
  const grants='GET listAppAccessGrants 200  ';
  const read=['GET getAppAccess 200  ',grants];
  const contracts={web:[...read,...read],design:[grants,...read,grants,grants,grants,...read]};
  const proof={status:'reached',heading:'Configuration',path:visited[2]!,requests:[200,200,200],methods:['GET','GET','GET'],candidates:[]};
  const result={web:proof,design:proof,passed:true,differences:0,visited,examples:undefined,destinationAudit:undefined,
    handoff:{kind:'simulated-workbench',responses:[303,200,200]}};
  const edge={action,errors:[],contracts,result};
  assert.ok(accepted(edge));
  assert.ok(!accepted({...edge,result:{...result,visited:[...visited.slice(0,-1),'Active']}}));
  assert.ok(!accepted({...edge,result:{...result,handoff:{...result.handoff,responses:[303,200]}}}));
  for(const side of ['web','design'] as const) {
    assert.ok(!accepted({...edge,contracts:{...contracts,[side]:contracts[side].slice(0,-1)}}));
    assert.ok(!accepted({...edge,contracts:{...contracts,[side]:[...contracts[side],grants]}}));
  }
});
