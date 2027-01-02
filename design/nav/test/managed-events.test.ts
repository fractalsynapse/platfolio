import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../fixtures/entities/world.ts';
import {observeService} from '../../fixtures/managed/events.ts';
import {startManaged} from '../../fixtures/managed/install.ts';

function setup(source:string) {
  const w=world('managed','http://127.0.0.1');
  startManaged(w,'managed-app-'+source);
  return w;
}

test('another storage provider cannot grant or discard the pending Archives request',()=>{
  const w=setup('storage-wait');
  const pending=w.services.bindings.find(b=>b.serviceId==='archives')!;
  const before=structuredClone(pending);
  assert.equal(pending.state,'requested');
  assert.ok(observeService(w,'alternative-connected'));
  assert.deepEqual(w.services.bindings.find(b=>b.serviceId==='archives'),before);
  assert.equal(w.services.bindings.find(b=>b.serviceId==='treedx')?.state,'ready');
  assert.equal(w.services.catalog.find(s=>s.id==='archives')?.publicationState,'retired');
  assert.ok(!observeService(w,'alternative-connected'));
});

test('service observations refuse the wrong grant state, deployment or role',()=>{
  const w=setup('install');
  assert.ok(!observeService(w,'grant-restored'));
  assert.ok(!observeService(setup('ready'),'storage-withdrawn'));
  w.teams.find(t=>t.id==='product-engineering')!.role='member';
  assert.ok(!observeService(w,'archives-published'));
  assert.equal(w.services.bindings.find(b=>b.serviceId==='treedx')?.state,'ready');
});

test('a failed replacement credential is reported only on the approved verification poll',async()=>{
  const {approve,expectCredentialFailure,tick,transition}=await import('../../fixtures/operations/lifecycle.ts');
  const change=setup('rotation-review').change!;
  assert.ok(!expectCredentialFailure(setup('resize-review').change));
  assert.ok(expectCredentialFailure(change));
  assert.ok(!expectCredentialFailure(change));
  assert.equal(change.operation,undefined);
  approve(change);
  transition(change,'queued');
  const state=()=>change.operation?.state;
  for(const step of ['applying','verifying','failed']) {
    tick(change,change.plan.id);
    assert.equal(state(),step);
  }
  assert.ok(!expectCredentialFailure(change));
  assert.equal(change.failCredentialCheck,undefined);
  tick(change,change.plan.id);
  assert.equal(state(),'failed');
});

test('renaming the live identity service preserves its deployment and consumer bindings',()=>{
  const w=setup('dependencies');
  const id='product-engineering-team-keycloak';
  const deployment=structuredClone(w.deployments.environments.get(id));
  const bindings=structuredClone(w.services.bindings);
  const label=w.appRecords.settings.get(id+'/production')!.config.nonsecretValues.find(v=>v.name==='UI_BRAND')!;
  label.value='Custom label';
  assert.equal(observeService(w,'identity-renamed'),false);
  assert.equal(label.value,'Custom label');
  label.value='Team Keycloak';
  assert.ok(observeService(w,'identity-renamed'));
  assert.equal(label.value,'Shared Identity Smoke');
  assert.equal(w.apps.find(app=>app.id===id)?.displayName,label.value);
  assert.deepEqual(w.deployments.environments.get(id),deployment);
  assert.deepEqual(w.services.bindings,bindings);
  assert.equal(observeService(w,'identity-renamed'),false);
});

test('realm setup verifies the deployment and restores only an existing offer',async()=>{
  const {serviceOperation}=await import('../../fixtures/operations/services.ts');
  const w=setup('install');
  const offer=structuredClone(w.services.catalog.find(c=>c.id==='team-keycloak'));
  assert.ok(offer);
  assert.ok(observeService(w,'identity-withdrawn'));
  assert.ok(observeService(w,'realm-unconfigured'));
  assert.ok(!observeService(w,'realm-unconfigured'));
  const path={teamId:'product-engineering',appId:'product-engineering-team-keycloak',environment:'production'};
  const team=w.teams.find(t=>t.id===path.teamId)!;
  const deploymentId=w.services.realm!.deploymentId!;
  const provision=(id:string)=>serviceOperation(w,'configureIdentityProvider',path,
    JSON.parse(JSON.stringify({realm:'applications',deploymentId:id,provision:true})),new URLSearchParams())?.status;
  team.role='member';
  assert.equal(provision(deploymentId),403);
  team.role='owner';
  assert.equal(provision('stale'),409);
  assert.ok(!w.services.catalog.some(c=>c.id===offer.id));
  assert.equal(provision(deploymentId),200);
  assert.equal(provision(deploymentId),409);
  assert.deepEqual(w.services.catalog.filter(c=>c.id===offer.id),[offer]);
  assert.equal(w.services.bindings.some(b=>b.serviceId===offer.id),false);
});

test('Starter Web review prepares a team import without creating a deployment',()=>{
  const w=setup('starter-review');
  const id='product-engineering-starter-web';
  const app=w.apps.find(row=>row.id===id);
  assert.equal(app?.teamId,'product-engineering');
  assert.equal(app?.kind,'starter_template');
  assert.deepEqual(w.appRecords.sources.get(id),{
    kind:'starter',connectionId:'github',repository:'platfolio-fixtures/research-web',releaseId:'0.1.0',
  });
  assert.deepEqual(w.deployments.environments.get(id),[]);
  assert.deepEqual([...w.deployments.operations.values()].filter(op=>op.scope.appId===id)
    .map(op=>[op.action,op.state]),[['prepare_app','succeeded']]);
});
