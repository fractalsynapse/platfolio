import assert from 'node:assert/strict';
import test from 'node:test';
import {world} from '../../fixtures/entities/world.ts';
import {observeAgent,agentMessage,notices} from '../../fixtures/operations/agent-notices.ts';
const origin='http://127.0.0.1:4328';

test('an active private grant is required to notify about a stale Studio Web plan',()=>{
  const w=world('redeploy-verified',origin);
  assert.equal(agentMessage(w,'stale','').status,409);
  assert.equal(observeAgent(w,'stale'),true);
  const incident=w.incidentPlans.get('mcp-redeploy-studio-web-staging')!;
  assert.equal(incident.plan.blockers[0]?.code,'precondition_failed');
  assert.equal(incident.approval,undefined);
  assert.equal(incident.operation,undefined);
  assert.equal(w.change!.operation!.state,'succeeded');
  assert.equal(observeAgent(w,'stale'),false);
  assert.equal(agentMessage(w,'stale','').status,200);
  w.admin.grants[0]!.state='revoked';
  assert.equal(agentMessage(w,'stale','').status,409);
  const other=world('redeploy-verified',origin);
  other.admin.grants[0]!.scope.environment='production';
  assert.equal(observeAgent(other,'stale'),false);
  assert.equal(other.incidentPlans.size,0);
});

test('ownership transfer preserves the pending digest and removes the approval role',()=>{
  const w=world('review-mcp-redeploy-studio-web-staging',origin);
  const plan=structuredClone(w.change!.plan);
  assert.ok(observeAgent(w,'member'));
  assert.deepEqual(w.change!.plan,plan);
  assert.equal(w.change!.approval,undefined);
  assert.equal(w.teams.find(t=>t.id===plan.scope.teamId)!.role,'member');
  assert.equal(w.members.get(plan.scope.teamId!)!.find(m=>m.id==='sam')!.role,'owner');
  assert.equal(observeAgent(w,'member'),false);
  assert.equal(observeAgent(world('review-mcp-redeploy-studio-web-staging-approved',origin),'member'),false);
});

test('Activity and MCP receipts preserve the verified operation and require its human approval',async()=>{
  for(const event of ['activity','references'] as const) {
    const w=world('job-mcp-redeploy-studio-web-staging-verified',origin);
    const {plan,approval,operation}=w.change!;
    const provider=structuredClone(operation!.evidence.filter(e=>e.source==='provider'));
    assert.ok(observeAgent(w,event));
    assert.equal(w.change!.operation,operation);
    assert.equal(w.change!.approval,approval);
    assert.equal(approval!.digest,plan.digest);
    assert.deepEqual(operation!.evidence.filter(e=>e.source==='provider'),provider);
    assert.equal(observeAgent(w,event),false);
    const message=agentMessage(w,event,'/local');
    assert.ok((await message.text()).includes('href="/local'+notices[event].path+'"'));
    approval!.digest+='wrong';
    assert.equal(agentMessage(w,event,'').status,409);
    assert.equal(observeAgent(world('job-mcp-redeploy-studio-web-staging-blocked',origin),event),false);
  }
});
