import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { world } from '../../../fixtures/entities/world.ts';
import { observeAppDomain } from '../../../fixtures/operations/domains.ts';
import { domainMatches,domainResult,domainTrace } from './domain.ts';

test('workspace probes need one accepted write, operation result and two subsequent reads',()=>{
  const list='GET listSpokeDomains 200  ';
  const submit='POST probeSpokeDomain 202 domainId ';
  const operation='GET getOperation 202  ';
  const trace=[list,list,submit,operation,list,list];
  assert.ok(domainTrace(true,trace));
  for (let i=0;i<trace.length;i++) assert.ok(!domainTrace(true,trace.filter((_,j)=>j!==i)));
  assert.ok(!domainTrace(true,[...trace,submit]));
  assert.ok(!domainTrace(false,trace));
  assert.ok(!domainTrace(true,[list,list,operation,submit,list,list]));
});

test('app DNS needs a real phase change and the exact verified surface shared with Feedback',()=>{
  const origin='http://127.0.0.1:4328';
  const app=world('domains-records',origin);
  assert.ok(!observeAppDomain(world('domains-workspace-manual',origin),'issuing'));
  assert.ok(!observeAppDomain(app,'ready'));
  assert.ok(observeAppDomain(app,'issuing'));
  assert.ok(domainResult(app,'issuing'));
  assert.ok(!observeAppDomain(app,'issuing'));
  assert.ok(observeAppDomain(app,'ready'));
  assert.ok(domainResult(app,'ready'));
  assert.ok(!observeAppDomain(app,'ready'));
  const host='dashboard-teams-fractalsynapse-apps-workbench-environments-staging-domains-feedback-draft-79fffe72';
  const target='dashboard-teams-product-engineering-apps-studio-workbench-environments-staging-domains-verified-ff0e257a';
  assert.ok(domainMatches(target,[host,target]));
  assert.ok(!domainMatches(target,[host]));
  assert.ok(!domainMatches(target,[target]));
  assert.ok(!domainMatches(target,[host,target,'unexpected']));
  assert.ok(!domainMatches(host,[host,target]));
});

import {domainMail,domainMessage} from '../../../fixtures/runtime/domain-mail.ts';

test('team DNS histories keep their environment, owner, record state and provider scope',()=>{
  const origin='http://127.0.0.1:4328';
  for (const key of Object.keys(domainMail) as (keyof typeof domainMail)[]) {
    const source=world('spoke',origin);
    const target=world(domainMail[key].scenario,origin);
    const team=source.teams.find(t=>t.id==='product-engineering')!;
    const deliver=()=>domainMessage(source,target,key,origin).status;
    assert.equal(deliver(),200,key);
    team.role='member';
    assert.equal(deliver(),409);
    team.role='owner';
    const row=target.domains.items[0];
    if (row) row.records[0]!.value='other.example';
    else target.domains.hostname='other.example';
    assert.equal(deliver(),409);
    assert.equal(source.writes.size+target.writes.size,0);
  }
});
