import assert from 'node:assert/strict';
import test from 'node:test';
import {catalog} from '../../viewer/catalog/index.ts';
import {world} from '../../fixtures/entities/world.ts';
import {decisionMail,decisionReceipt,details,receiveDecision} from '../../fixtures/operations/decision-notice.ts';
import {decisionScenarios} from '../../fixtures/scenarios/decisions.ts';

const origin='http://127.0.0.1:4328';
test('team activity notifications are owner scoped and cannot overwrite or advance decisions',async()=>{
  for (const [id,s] of Object.entries(catalog.screens)) for (const action of s.actions??[]) {
    const key=action.decisionNotice;
    if (!key) continue;
    const w=world(s.scenario!,origin);
    const {event,path,job}=details(key);
    const team=w.teams.find(t=>t.id===(event.world==='hub'?'fractalsynapse':'product-engineering'))!;
    const current=w.change;
    assert.equal(decisionMail(w,key,'').status,409);
    team.role='member';
    assert.equal(receiveDecision(w,key),false);
    team.role='owner';
    assert.equal(receiveDecision(w,key),true,id+' '+key);
    assert.equal(receiveDecision(w,key),false);
    const record=w.incidentPlans.get(event.id)!;
    assert.equal(record.decision,decisionScenarios[key]);
    assert.equal(record.plan.scope.teamId,team.id);
    assert.equal(record.plan.scope.installationId,w.session.installationId);
    assert.equal(record.operation?.state,job?event.phase:undefined);
    const mail=decisionMail(w,key,'/preview/review');
    assert.equal(mail.status,200);
    assert.ok((await mail.text()).includes('href="/preview/review'+path+'"'));
    assert.equal(w.writes.size,0);
    assert.equal(w.change,current);
    team.role='member';
    assert.equal(decisionReceipt(w,key),undefined);
    team.role='owner';
    record.plan.digest+='stale';
    assert.equal(decisionReceipt(w,key),undefined);
  }
});
import {observations,observationDetails,observeOwner,ownerReceipt} from '../../fixtures/operations/owner-observation.ts';

test('worker diagnostics require the installation owner and retain the session and installed version',()=>{
  for (const key of Object.keys(observations) as (keyof typeof observations)[]) {
    const {source,path,update}=observationDetails(key);
    const w=world(source,origin);
    const other=world(source==='admin-private'?'admin-hub':'admin-private',origin);
    const before=structuredClone(w.session);
    const installed=w.admin.updates.installed;
    assert.equal(observeOwner(other,key),false);
    assert.equal(ownerReceipt(w,key),undefined);
    const owner=w.teams.find(t=>t.id===(source==='admin-hub'?'fractalsynapse':'product-engineering'))!;
    owner.role='member';
    assert.equal(observeOwner(w,key),false);
    owner.role='owner';
    assert.equal(observeOwner(w,key),true,key);
    assert.equal(observeOwner(w,key),false);
    assert.equal(ownerReceipt(w,key)?.path,path);
    if (update && w.admin.updates.installed) assert.deepEqual(w.admin.updates.installed,installed);
    assert.deepEqual(w.session,before);
    assert.equal(w.writes.size,0);
    owner.role='member';
    assert.equal(ownerReceipt(w,key),undefined);
  }
});

import {appConfiguration} from '../../fixtures/operations/apps.ts';
import {observeSetting,settingReceipt,settingNotices,settingDetails} from '../../fixtures/operations/configuration-notice.ts';

test('configuration notifications preserve pins, enforce membership and never replace an existing editor',()=>{
  for (const key of Object.keys(settingNotices) as (keyof typeof settingNotices)[]) {
    const w=world(settingDetails(key).source,origin);
    startApps(w);
    const {record,slug,path}=settingDetails(key);
    const workbench=w.apps.find(a=>a.id==='product-engineering-workbench')!;
    const current=appConfiguration('variables',workbench,'staging');
    const pin=structuredClone(w.deployments.environments);
    const team=w.teams.find(t=>t.id==='product-engineering')!;
    w.appRecords.settings.set(workbench.id+'/staging',current);
    team.role='member';
    assert.equal(observeSetting(w,key),false);
    team.role='owner';
    if (slug!=='workbench' || settingDetails(key).inspection) {
      w.appRecords.settings.set(record,current);
      assert.equal(observeSetting(w,key),false);
      w.appRecords.settings.delete(record);
    }
    assert.equal(observeSetting(w,key),true);
    assert.equal(settingReceipt(w,key)?.path,path);
    assert.equal(observeSetting(w,key),false);
    if (key==='hosting-running') {
      const id='product-engineering-studio-web';
      assert.equal(pin.get(id)![0]!.applied,undefined);
      const ready=world('source-running',origin).deployments.environments.get(id)!;
      assert.equal(ready[0]!.applied?.sourceCommit,'88db17a');
      pin.set(id,ready);
    }
    assert.deepEqual(w.deployments.environments,pin);
    assert.equal(w.appRecords.settings.get(workbench.id+'/staging'),current);
    assert.equal(w.writes.size,0);
    team.role='member';
    assert.equal(settingReceipt(w,key),undefined);
  }
});

import {startApps} from '../../fixtures/operations/apps.ts';
import {notifySource,sourceReceipt,sourceNotices} from '../../fixtures/operations/source-notice.ts';

test('Add app invitations bind one published release or exact team receipt without acquiring a new one',()=>{
  for (const key of Object.keys(sourceNotices) as (keyof typeof sourceNotices)[]) {
    const w=world('app-choose',origin);
    startApps(w);
    const before=structuredClone(w.editions.receipts);
    assert.equal(sourceReceipt(w,key),undefined);
    assert.equal(notifySource(w,key),true);
    assert.equal(notifySource(w,key),false);
    assert.equal(sourceReceipt(w,key)?.path,sourceNotices[key].path);
    assert.deepEqual(w.editions.receipts,before);
    if (key==='field-published') w.editions.releases.splice(0);
    else w.editions.receipts.splice(0);
    assert.equal(sourceReceipt(w,key),undefined);
  }
});

test('GitHub expiry is scoped to the importing owner and cannot be replayed',async()=>{
  const {expireImportGrant}=await import('../../fixtures/operations/apps.ts');
  const w=world('app-choose',origin);
  startApps(w);
  const team=w.teams.find(t=>t.id==='product-engineering')!;
  team.role='member';
  assert.equal(expireImportGrant(w),false);
  team.role='owner';
  assert.ok(expireImportGrant(w));
  assert.equal(expireImportGrant(w),false);
  assert.equal(w.access.byTeam.get(team.id)?.find(c=>c.id==='github')?.status,'expired');
  assert.equal(w.writes.size,0);
});

test('resource mail is owner-only and keeps existing connections and applied pins intact',async()=>{
  const {notifyProvider,providerReceipt,providerNotices,providerDetails}=await import('../../fixtures/operations/providers.ts');
  for(const key of Object.keys(providerNotices) as (keyof typeof providerNotices)[]) {
    const w=world(providerNotices[key],origin);
    startApps(w);
    const team=w.teams.find(t=>t.id==='product-engineering')!;
    const accounts=structuredClone(w.access.byTeam);
    const deployed=structuredClone(w.deployments.environments);
    team.role='member';
    assert.equal(notifyProvider(w,key),false);
    team.role='owner';
    assert.equal(notifyProvider(w,key),true,key);
    assert.equal(notifyProvider(w,key),false);
    const details=providerDetails(key);
    assert.equal(providerReceipt(w,key)?.path,details.path,key);
    assert.deepEqual(w.access.byTeam,accounts);
    assert.deepEqual(w.deployments.environments,deployed);
    team.role='member';
    assert.equal(providerReceipt(w,key),undefined);
    team.role='owner';
    w.taskConnections!.find(row=>row.id===details.provider)!.allowedResources=['wrong-resource'];
    assert.equal(providerReceipt(w,key),undefined);
  }
});
import {expectedStatement,sellerEvents,sellerReceipt,notifySeller,type SellerEvent} from '../../fixtures/operations/seller-notice.ts';

test('seller notices require the owner, original ledger, exact provider state and one delivery',()=>{
  const origin='http://127.0.0.1:4328';
  for (const event of Object.keys(sellerEvents) as SellerEvent[]) {
    const [source,destination,,reference]=sellerEvents[event];
    const initial=()=>world(source,origin);
    const w=initial();
    assert.equal(sellerReceipt(w,event),undefined);
    const orders=structuredClone(w.commerce.orders);
    assert.ok(notifySeller(w,event),event);
    assert.equal(notifySeller(w,event),false);
    assert.equal(sellerReceipt(w,event)?.reference,reference);
    assert.equal(sellerReceipt(w,event)?.digest,expectedStatement(event),event);
    const target=world(destination,origin).commerce;
    for (const key of ['seller','offers','settlements'] as const)
      assert.deepEqual(w.commerce[key],target[key],event+' '+key);
    assert.deepEqual(w.commerce.orders,orders);
    assert.equal(w.writes.size,0);
    w.commerce.offers[0]!.price.amountMinor++;
    assert.equal(sellerReceipt(w,event),undefined);
    const denied=initial();
    denied.teams.find(t=>t.id==='fractalsynapse')!.role='member';
    assert.equal(notifySeller(denied,event),false);
    const stale=initial();
    stale.commerce.offers[0]!.price.amountMinor++;
    assert.equal(notifySeller(stale,event),false);
    assert.equal(notifySeller(world('spoke',origin),event),false);
  }
});

test('Independent recovery keeps the verified inventory and production DNS unchanged',()=>{
  for (const key of ['checked','cutover'] as const) {
    const w=world('admin-inventory',origin);
    const points=structuredClone(w.admin.points);
    assert.ok(observeOwner(w,key));
    assert.equal(ownerReceipt(w,key)?.reference,'studio-recovery · 2026-12-26T15:24:00Z · verified');
    assert.deepEqual(w.admin.points,points);
    assert.equal(w.writes.size,0);
    const runner=w.admin.runner!;
    assert.equal(runner.serving,'studio.example');
    if (key==='cutover') runner.worker=false;
    else runner.owner='other';
    assert.equal(ownerReceipt(w,key),undefined);
  }
});

test('a local owner check cannot be exchanged for renewed Railway authorization',()=>{
  const verify='job-update-studio-sandbox-from-spoke-verify-local';
  const reconnect='job-update-studio-sandbox-from-spoke-reauthorize';
  for (const key of [verify,reconnect] as const) {
    const w=world('access-spoke',origin);
    assert.equal(receiveDecision(w,key),true);
    assert.equal(receiveDecision(w,key===verify?reconnect:verify),false);
    const op=w.incidentPlans.get('update-studio-sandbox-from-spoke')!.operation!;
    assert.equal(op.state,key===verify?'verifying':'waiting');
    assert.equal(op.workspaceUpdate?.phase,key===verify?'awaiting_owner_check':'awaiting_railway');
    assert.equal(!!op.workspaceUpdate?.reconnectRailway,key===reconnect);
    assert.equal(op.retryable,true);
    assert.equal(w.writes.size,0);
  }
});

import {studioMessage} from '../../fixtures/runtime/studio-mail.ts';

test('the owner invitation only opens the matching isolated pre-setup workspace',async()=>{
  const hub=world('hub',origin);
  const setup=world('setup-mail',origin);
  const invite=()=>studioMessage(hub,setup,'owner-invitation',origin);
  const mail=invite();
  assert.equal(mail.status,200);
  assert.ok((await mail.text()).includes('href="'+origin+'/setup/server-owner"'));
  assert.equal(studioMessage(hub,world('setup-ready',origin),'owner-invitation',origin).status,409);
  hub.teams.find(t=>t.id==='fractalsynapse')!.role='member';
  assert.equal(invite().status,409);
  hub.teams.find(t=>t.id==='fractalsynapse')!.role='owner';
  setup.spokes.find(s=>s.id==='fractal-studio')!.site='https://other.example';
  assert.equal(invite().status,409);
  assert.equal(setup.writes.size+hub.writes.size,0);
});

test('a blocked removal notice requires expired Railway consent for the same Sandbox',()=>{
  const w=world('hub',origin);
  const key='review-remove-studio-sandbox-reauthorize';
  const connection=w.access.byTeam.get('fractalsynapse')!.find(c=>c.id==='railway')!;
  const inventory=structuredClone(w.spokes);
  const scope=connection.usedBy![0]!;
  scope.spokeId='fractal-studio';
  assert.equal(receiveDecision(w,key),false);
  assert.equal(connection.status,'verified');
  scope.spokeId='studio-sandbox';
  assert.equal(receiveDecision(w,key),true);
  assert.equal(connection.status,'expired');
  assert.equal(connection.evidence?.result,'failed');
  assert.ok(decisionReceipt(w,key));
  assert.deepEqual(w.spokes,inventory);
  connection.status='verified';
  assert.equal(decisionReceipt(w,key),undefined);
});
