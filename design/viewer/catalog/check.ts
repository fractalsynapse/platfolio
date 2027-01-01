import {sandboxMail,sandboxNotice} from '../../fixtures/runtime/sandbox-mail.ts';
import {harborMail,harborNotice} from '../../fixtures/runtime/harbor-mail.ts';
import {releaseMail,releaseNotice} from '../../fixtures/runtime/release-mail.ts';
import {acquisitionMail,acquisitionNotice} from '../../fixtures/runtime/acquisition-mail.ts';
import {launchNotice} from '../../fixtures/runtime/launch-mail.ts';
import {fleetNotice} from '../../fixtures/runtime/fleet-mail.ts';
import {buyerNotice} from '../../fixtures/runtime/buyer-mail.ts';
import {eligibilityNotice} from '../../fixtures/runtime/eligibility-mail.ts';
import {sellerHistoryNotice} from '../../fixtures/runtime/seller-history.ts';
import {billingNotice} from '../../fixtures/runtime/billing-mail.ts';
import {domainNotice,domainSource} from '../../fixtures/runtime/domain-mail.ts';
import {reviewerNotice} from '../../fixtures/runtime/reviewer-mail.ts';
import {supportNotice} from '../../fixtures/runtime/support-mail.ts';
import {connectionNotice,connectionSource} from '../../fixtures/runtime/connection-mail.ts';
import {packageNotice,packageContext} from '../../fixtures/runtime/integration-mail.ts';
import {blockedPlacement} from './index.ts';
import {supportVisits,workerEvents} from '../../fixtures/operations/triage.ts';
import {savedLink,merger,ownerLink,ballotMail} from '../../fixtures/runtime/ballot-mail.ts';
import {studioMail} from '../../fixtures/runtime/studio-mail.ts';
import {outcomes} from '../../fixtures/operations/report-settlement.ts';
import {blockedBuild,domainVisits,editionLinks,uploadTargets} from './index.ts';
import {workbenchEntries} from '../../fixtures/operations/enrollment.ts';
import {providerNotices,providerDetails} from '../../fixtures/operations/providers.ts';
import {orderEvents} from '../../fixtures/operations/commerce.ts';
import {publisherMail,hubPath} from '../../fixtures/runtime/publisher-mail.ts';
import {sellerEvents,sellerPath,statementPath} from '../../fixtures/operations/seller-notice.ts';
import {sourceNotices} from '../../fixtures/operations/source-notice.ts';
import {settingDetails} from '../../fixtures/operations/configuration-notice.ts';
import {observationDetails} from '../../fixtures/operations/owner-observation.ts';
import {details as decisionNoticeDetails} from '../../fixtures/operations/decision-notice.ts';
import {teamScopeMoves} from './team-scope-migrations.ts';
import {reportMoves} from './report-migrations.ts';
import {accessMoves} from './access-migrations.ts';
import {scopeMoves} from './scope-migrations.ts';
import {launchMoves} from './launch-migrations.ts';
import {dnsMoves,choices} from './dns.ts';
import {historyMoves} from './history-migrations.ts';
import {subscriptionMoves} from './subscription-migrations.ts';
import {packageHistory} from './npm.ts';
import {enrollmentStep,operator as workbenchGateway} from './enrollment.ts';
import {notices,noticePath} from '../../fixtures/runtime/issuer-notices.ts';
import {backupMail} from '../../fixtures/runtime/backup-mail.ts';
import {dependencyVisits} from '../../fixtures/runtime/dependency-events.ts';
import {transfers,receiptPath} from '../../fixtures/operations/registry-observation.ts';
import {buyerSource,receiptEvents} from '../../fixtures/operations/editions.ts';
import {notices as agentNotices} from '../../fixtures/operations/agent-notices.ts';
import {alertSource,recoveryAlerts} from '../../fixtures/operations/rollback-alert.ts';
import {dockConditions,creditDrafts,dockEntries,dockSteps} from './dock.ts';
import {teamEvents} from '../../fixtures/operations/team-events.ts';
import {serviceEvents} from '../../fixtures/managed/events.ts';
import {identityMoves, issuerRestarts} from './identity-migrations.ts';
import { localMoves } from './local-migrations.ts';
import { workspaceMoves } from './workspace-migrations.ts';
import { marketMoves } from './marketplace-migrations.ts';
import { reviewObservations } from '../../fixtures/operations/decisions.ts';
import { ballotMigrations } from './ballot-migrations.ts';
import { pageDifferences } from '../../nav/pages.mjs';
import { applicationHost,routePattern,specificity } from './targets.ts';
import { strict as assert } from 'node:assert';
import { existsSync, readFileSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { identityExample, identityStudies, initialIdentity } from '../../fixtures/scenarios/identity.ts';
import { templates } from '../../nav/src/server/identity.ts';
import { adapters } from '../../nav/routes.mjs';
import { decisionScenarios } from '../../fixtures/scenarios/decisions.ts';
import { scenarios } from '../../fixtures/scenarios/index.ts';
import { buildScreens, integrationPlan, catalog, contract, order, readDesign, type Screen } from './index.ts';

const root = fileURLToPath(new URL('../../../',import.meta.url));
const web = resolve(root,'apps/web/src/pages');
const ui = resolve(root,'packages/ui/src');
const archive = resolve(root,'design/mockups');
const output = resolve(root,'test-results/design');
const historical = JSON.parse(readDesign('reference/archive.json'));
const identities = parse(readDesign('sitemap.yaml')).identityProvider.views;
const guide = new Set([...readDesign('workflows.md').matchAll(/^#+ (.+)$/gm)].map(([,title])=>
  'workflows.md#'+title!.toLowerCase().replace(/[^\w -]/g,'').replaceAll(' ','-')));
const { screens, workflows, pages, landings, aliases } = catalog;
const has = (map: object,key: string) => assert.ok(Object.hasOwn(map,key),'Unknown reference ' + key);
const asset = (file:string) => assert.ok(resolve(archive,file).startsWith(archive+'/') && existsSync(resolve(archive,file)),file);
assert.equal(catalog.contract,'platfolio.design');
assert.equal(catalog.version,'1.0.0');
// Preserve the investigation of previously indistinguishable screens. A group
// may include both aliases of a state and other states that must be distinct.
const compared=new Set<string>();
const comparisons=['# Screen comparisons','',
  'Each row links to the design viewer. Screens on the same line can share the same rendered state.',
  'Separate lines within a group must remain distinguishable in browser replay.',''];
for (const {reason,states} of catalog.comparisons) {
  assert.ok(reason.trim() && states.length && states.flat().length>=2,reason);
  comparisons.push(reason,'');
  for (const state of states) {
    assert.ok(state.length,reason);
    comparisons.push('- '+state.map(id=>{
      has(screens,id);
      assert.ok(!compared.has(id),'Duplicate comparison '+id);
      compared.add(id);
      return '['+screens[id]!.title+'](http://127.0.0.1:4328/viewer#reviewed/'+id+')';
    }).join(' · '));
  }
  comparisons.push('');
}
assert.equal(compared.size,193,'Keep the original 190 comparison screens, both team allocation states and the verified runner');
assert.deepEqual([...order].sort(),Object.keys(workflows).sort());
for (const {workflow,screen} of Object.values(landings)) assert.ok(workflows[workflow]?.screens.includes(screen),screen);
const byPage: Record<string,string[]> = {};
for (const [id,page] of Object.entries(pages)) {
  assert.ok(['public','workspace','documentation','identity','embedded','handoff'].includes(page.layout),id);
  assert.ok(Object.values(workflows).some(w=>w.pages.includes(id)), 'Missing workflow for page '+id);
  const direct = Object.keys(screens).filter(key=>screens[key]!.page===id);
  if (page.handoff) has(screens,page.handoff);
  byPage[id] = page.handoff ? [...direct,page.handoff] : direct;
  assert.ok(byPage[id].length,'No screen or handoff for '+id);
  if (page.route) {
    assert.equal(id,page.route);
    has(contract.routes,page.route);
  }
  else if (page.identity) has(identities,page.identity);
  else assert.ok(page.surface,id);
}
for (const id of Object.keys(contract.routes)) has(pages,id);
for (const [id,w] of Object.entries(workflows)) {
  assert.ok(w.title && w.acceptance && w.actors.length && w.screens.includes(w.entry),id);
  assert.ok(['hub','spoke','both'].includes(w.installation) && w.objective?.trim() && w.start?.trim() &&
    w.recovery?.length && w.recovery.every(step=>step.trim()),'Incomplete workflow '+id);
  assert.ok(guide.has(w.guide),'Unknown workflow guide '+w.guide);
  assert.equal(new Set(w.screens).size,w.screens.length,'Duplicate screen in '+id);
  for (const page of w.pages) has(pages,page);
  assert.ok(w.operations.length && w.pages.length,id);
  for (const key of w.screens) {
    has(screens,key);
    assert.ok(w.pages.includes(screens[key]!.page),id+' missing page for '+key);
  }
  for (const op of w.operations) assert.ok(contract.operations.has(op),op);
  for (const tool of w.tools) {
    has(contract.tools,tool);
    assert.ok(w.operations.includes(contract.tools[tool]!.operationId),tool+' missing HTTP operation in '+id);
  }
  for (const group of Object.values(w.groups ?? {})) for (const key of Object.keys(group)) assert.ok(w.screens.includes(key),id+' '+key);
  for (const handoff of w.handoffs ?? []) assert.ok(w.screens.includes(handoff),handoff);
  const prior = historical.journeys[w.anchor];
  if (prior) assert.deepEqual(w.screens.filter(s=>prior.includes(s)),prior,id+' historical order');
}
function owners(field:'operations'|'tools',ids:Iterable<string>) {
  return Object.fromEntries(Array.from(ids,id=>{
    const flows=order.filter(key=>workflows[key]![field].includes(id));
    assert.ok(flows.length,'Unindexed '+field+' entry '+id);
    return [id,flows];
  }));
}
const byOperation=owners('operations',contract.operations.keys());
const byTool=owners('tools',Object.keys(contract.tools));
for (const a of Object.keys(historical.journeys)) assert.ok(order.some(k=>workflows[k]!.anchor===a),a);
for (const id of Object.keys(historical.screens)) has(screens,id);
for (const {file,page,screen} of catalog.previews) {
  assert.equal(screens[screen]?.page,page,file);
  asset(file);
  has(pages,page);
}
for (const to of Object.values(aliases)) has(screens,to);
for (const [key,id] of Object.entries(historical.aliases)) assert.equal(aliases[key],id,key);

const anchors = Object.values(workflows).map(w=>w.anchor);
assert.equal(new Set(anchors).size, anchors.length,'Workflow links must be unique');
for (const group of Object.values(catalog.groups)) assert.ok(group.title && group.workflows.length);
const routes = ['index',...adapters].sort(specificity).map(page => {
  const file = resolve(web,page+'.astro');
  assert.ok(existsSync(file),file);
  return {file,pattern:routePattern(page)};
});
const imports = new Map<string,string[]>();
function dependencies(file:string, seen = new Set<string>()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  if (!imports.has(file)) {
    const code = readFileSync(file,'utf8');
    const files: string[] = [];
    for (const [,spec] of code.matchAll(/(?:from\s*|(?:@?import)\s*\(?\s*|url\()['"]([^'"]+)['"]/g)) {
      if (!spec?.startsWith('.') && !spec?.startsWith('@platfolio/ui/')) continue;
      const target = resolve(dirname(file),spec.replace('@platfolio/ui/',ui+'/').split('?')[0]!);
      assert.ok(file.startsWith(resolve(root,'design')+'/') || !target.startsWith(resolve(root,'design')+'/') || ['openapi','mcp','sitemap'].some(name=>target===resolve(root,'design',name+'.yaml')),'Production imports '+target);
      if (existsSync(target) && /\.(css|astro|[cm]?[jt]sx?)$/.test(target)) files.push(target);
      else if (target.startsWith(ui+'/')) seen.add(target);
    }
    imports.set(file,files);
  }
  for (const target of imports.get(file)!) dependencies(target,seen);
  return seen;
}
const impact: Record<string,string[]> = {};
const coverage: Record<string,string[]> = {interactive:[],reference:[]};
assert.equal(new Set(historical.reviewed).size,185);
for (const id of historical.reviewed) assert.equal(screens[id]?.review,'reviewed',id);
for (const [id,action] of ballotMigrations) {
  assert.equal(screens[id]?.page,'proposal',id);
  assert.equal(screens[action.migratedFrom.destination]?.page,'proposal',id);
  assert.equal(screens[action.destination]?.page,'team-proposal-priorities',id);
  assert.ok(screens[id]?.actions?.some(a=>a.teamBallot===action.teamBallot),id);
}
for (const [key,{previous,destination}] of teamScopeMoves) {
  const source=screens[key.split('/')[0]!]!;
  if (source.actions?.some(a=>a.quantityReview || a.reporterConsent || a.approvedOrigin || a.creditRequest || a.creditReturn || a.dockStep==='feedback')) {
    const action=source.actions.find(a=>a.label===key.split('/')[1])!;
    assert.equal(action.previousDestination,previous.destination);
    assert.equal(action.destination,destination);
    assert.equal(action.kind,previous.kind);
    continue;
  }
  if (source.scenario==='commerce-development-scheduled' || source.scenario==='edition-preview') {
    const label=key.split('/')[1]!;
    assert.deepEqual(source.actions?.find(a=>a.label===label),{
      label,destination,previousDestination:previous.destination,kind:previous.kind,
      ...(source.scenario==='edition-preview'?{control:{role:'link',name:'0.2.1'}}:
        {scheduledReview:'plan',control:{role:'button',name:'Review renewal'}})
    },key);
    continue;
  }
  if (source.actions?.some(a=>a.recoveryLink)) {
    const label=key.split('/')[1]!;
    assert.deepEqual(source.actions.find(a=>a.label===label),{
      label,destination,previousDestination:previous.destination,kind:'recovery',recoveryLink:true,control:{role:'link',name:label}
    },key);
    continue;
  }
  if (destination===key.split('/')[0]) {
    const payment=source.scenario==='commerce-orders-pf-1059-renewed';
    if (!payment) assert.equal(source.scenario,'domains-workspace-verified');
    const label=key.split('/')[1]!;
    assert.deepEqual(source.actions?.find(a=>a.label===label),{
      label,destination,previousDestination:previous.destination,kind:previous.kind,
      ...(payment?{retainRecord:'payment',control:{role:'button',name:label}}:{retainRecord:'hostname'}),
    },key);
    continue;
  }
  const extra=destination==='support-worker-reconnected'?{supportConsent:'reconnect'}:
    destination==='northstar-domain-proposal'?{shortlistLink:true,control:{role:'link',name:previous.label}}:
    destination==='studio-marketplace-approved'?{pairingApproval:true,control:{role:'button',name:previous.label}}:
    destination==='restore-comparison-delivered'?{control:{role:'link',name:'Compare backups before restoring'}}:{};
  assert.deepEqual(source.actions?.find(a=>a.label===previous.label),
    {...previous,destination,previousDestination:previous.destination,...extra},key);
}
for (const [key,{previous,destination}] of scopeMoves) {
  const source=screens[key.split('/')[0]!]!;
  if (source.scenario==='admin-backups') {
    assert.equal(source.url,'/dashboard/teams/product-engineering/backups');
    assert.equal(screens[destination]?.url,'/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle');
  } else {
    assert.ok(['launch-verified','launch-launched','launch-updated','launch-resume'].includes(source.scenario!));
    assert.equal(screens[destination]?.url,'/dashboard/teams/fractalsynapse/spokes/studio-sandbox');
  }
  assert.equal(screens[destination]?.scenario,source.scenario==='launch-verified'?'launch-launched':source.scenario);
  assert.deepEqual(source.actions?.find(a=>a.label===previous.label),
    {...previous,destination,previousDestination:previous.destination});
}
for (const [key,{previous,destination}] of launchMoves) {
  const source=screens[key.split('/')[0]!]!;
  if (destination==='studio-sandbox-previous-review') {
    assert.equal(source.scenario,'launch-current');
    assert.equal(screens[destination]?.scenario,'launch-previous-review');
    assert.deepEqual(source.actions?.find(a=>a.label===previous.label),
      {...previous,destination,previousDestination:previous.destination,pinReview:'inspect',control:{role:'button',name:'Review update'}});
    continue;
  }
  assert.equal(source.url,screens[destination]!.url+'?credential=owner');
  assert.equal(screens[destination]!.scenario,'launch-ready');
  assert.deepEqual(source.actions?.find(a=>a.label===previous.label),
    {...previous,destination,previousDestination:previous.destination,credentialReturn:'railway'});
}
for (const [key,{previous,destination}] of historyMoves) {
  const id=key.split('/')[0]!;
  const source=screens[id]!;
  const arrival=screens[destination]!;
  const billing=destination==='fractal-development-november-refund' || destination==='fractal-development-january-unpaid';
  const workbench=destination==='workbench-hosting-from-file' || destination==='workbench-hosting-from-repository';
  assert.deepEqual(source.actions?.find(a=>a.label===previous.label),
    {...previous,destination,previousDestination:previous.destination,
      ...(workbench && {control:{role:'link',name:'Configure staging'}}),
      ...(billing && {control:{role:'link',name:'Priority credits',region:'content'}})},id);
  const saved=destination==='fractal-saved-release-draft' || destination==='fractal-saved-service-draft';
  if (saved) {
    assert.equal(source.page,'seller');
    assert.equal(arrival.scenario,destination==='fractal-saved-release-draft'?'commerce-seller-saved-release':'commerce-seller-saved-service');
  } else assert.equal(arrival.scenario,source.scenario,id);
  if (workbench) {
    assert.equal(source.url,'/dashboard/teams/product-engineering/apps/new?draft=product-engineering-workbench');
    assert.equal(arrival.url,'/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration?hosting=edit');
  } else if (destination==='starter-web-production-add-domain') {
    assert.equal(source.url,'/dashboard/teams/product-engineering/apps/starter-web/environments/production/domains');
    assert.equal(arrival.url,source.url+'?add=1',id);
  } else assert.equal(arrival.url,screens[previous.destination]?.url,id);
  assert.equal(arrival.page,source.page,id);
  const back=workbench?'config-apps-with-identity':saved || billing?'dashboard-teams-fractalsynapse-c58a1a61':id;
  assert.ok(arrival.actions?.some(a=>a.destination===back),id);
}
for (const [key,{previous,destination}] of subscriptionMoves) {
  const id=key.split('/')[0]!;
  const action=screens[id]?.actions?.find(a=>a.label===previous.label);
  assert.equal(action?.previousDestination,previous.destination,id);
  assert.equal(action?.destination,destination,id);
  assert.equal(action?.kind,previous.kind,id);
  if (previous.label==='Review purchase') assert.ok(action?.monthlyCredits,id);
  else assert.ok(action?.resumeSubscription,id);
}
for (const [key,{previous,destination}] of identityMoves) {
  const id=key.split('/')[0]!;
  const screen=screens[id]!;
  const state=issuerRestarts.get(id);
  if (state) {
    assert.equal(screen.scenario,'identity-hub');
    assert.equal(screen.state,state);
    assert.equal(screen.url,({error:'/identity/auth-error',timeout:'/identity/session-expired',updated:'/identity/action-result'} as Record<string,string>)[state]+'?step='+state);
  } else {
    assert.equal(screen.scenario,'identity');
    assert.equal(screen.page,id);
  }
  assert.equal(screens[destination]?.url,'/sign-in');
  assert.equal(screens[previous.destination]?.url,'/sign-in?step=resume');
  assert.deepEqual(screen.actions?.find(action=>action.label===previous.label),
      {...previous,destination,previousDestination:previous.destination,
      ...(state?{control:{role:'link',name:state==='timeout'?'Resume sign-in':'Back to sign in'}}:{})},key);
}
for (const [event,[source,target,link]] of Object.entries(serviceEvents)) {
  const matches=screens['managed-app-'+source]!.actions!.filter(a=>a.serviceEvent===event);
  assert.equal(matches.length,1,event);
  assert.equal(matches[0]!.destination,'managed-app-'+target);
  assert.deepEqual(matches[0]!.control,{role:'link',name:link});
}
for (const [key,{replacement}] of localMoves) {
  const source=screens[key.split('/')[0]!]!;
  assert.deepEqual(source.actions?.find(a=>a.label===replacement.label),replacement,key);
  if (replacement.privateLogin) {
    assert.equal(source.scenario,'identity-private');
    assert.equal(source.url,'/sign-in?step='+replacement.privateLogin);
    assert.equal(screens[replacement.destination]!.scenario,'spoke');
    assert.equal(screens[replacement.destination]!.url,'/dashboard');
  }
  if (replacement.configurationApp) {
    const slug=replacement.configurationApp;
    const env=slug==='shared-identity'?'production':'staging';
    const route=contract.routes.configuration!.path.replace('{teamSlug}','product-engineering')
      .replace('{appSlug}',slug).replace('{environment}',env);
    assert.equal(screens[replacement.destination]?.url,route,key);
    assert.ok(source.url!.startsWith(route.slice(0,-'/configuration'.length)) ||
      source.url==='/dashboard/operations/provider-'+(slug==='starter-worker'?'server':'signin'));
  }
  if (replacement.localJourney==='administration') {
    assert.equal(source.page,'installation-admin');
    assert.equal(source.url,source.scenario!.startsWith('admin-relay-')?'/dashboard/administration?view=mail':'/dashboard/administration');
    assert.equal(source.parity?.exception,'synthetic-password');
  }
}
for (const [key,{previous,destination}] of workspaceMoves) {
  const id=key.split('/')[0]!;
  const screen=screens[id]!;
  const action=screen.actions?.find(a=>a.label===previous.label);
  assert.ok(scenarios[screen.scenario!].world.startsWith('spoke'),key);
  assert.deepEqual(action,{...previous,previousDestination:previous.destination,destination,expectedState:'privateDashboard'},key);
  assert.equal(screens[destination]?.scenario,'spoke');
  assert.equal(screens[destination]?.url,screens[previous.destination]?.url);
}
for (const [key,{previous,destination}] of marketMoves) {
  const id=key.split('/')[0]!;
  const action=screens[id]?.actions?.find(a=>a.label===previous.label);
  assert.equal(action?.previousDestination,previous.destination,key);
  assert.equal(action?.kind,previous.kind,key);
  assert.equal(action?.destination,destination,key);
  assert.equal(screens[id]?.scenario,screens[destination]?.scenario,key);
  has(screens,previous.destination);
}
let variants = 0;
for (const [id,s] of Object.entries(screens)) {
  has(pages,s.page);
  assert.ok(s.state?.trim() && s.evidence?.length && s.evidence.every(line=>line.trim()),'Missing state or acceptance for '+id);
  assert.ok(s.title && ['draft','reviewed','historical'].includes(s.review) && ['interactive','reference'].includes(s.implementation),id);
  assert.ok(s.actions?.length,'Missing workflow transition for '+id);
  coverage[s.implementation]!.push(id);
  assert.equal(s.railwayReceipt,id==='managed-app-hosting-restored'?'replace':
    id==='dashboard-teams-workspace-connections-railway-token-discovery-connected-eed969d3'?'connect':undefined,id);
  const edges = new Set<string>();
  for (const action of s.actions ?? []) {
    assert.ok(action.label.trim() && ['open','submit','recovery'].includes(action.kind),id);
    if (action.control) assert.ok(['summary','link','button','tab','menuitem'].includes(action.control.role) && action.control.name.trim(),id);
    if (action.control?.capturedAt!==undefined) {
      const saved=action.label==='Review the latest point after policy verification';
      assert.equal(id,saved?'dashboard-administration-recovery-backup-saved-d40f6439':'dashboard-administration-recovery-9fed4866');
      assert.equal(screens[action.destination]?.scenario,saved?'admin-point':'admin-details');
      assert.equal(screens[action.destination]?.url,'/dashboard/administration/recovery?point=latest');
      assert.deepEqual(action.control,{role:'link',name:'Review point',capturedAt:'2026-12-26T15:24:00Z'});
    }
    if (action.control?.role==='summary' && action.grantAccess!=='audit') {
      assert.equal(s.page,'marketplace-release',id);
      assert.equal(action.control.name,'Release verification details',id);
      const base=s.url!.split('?')[0]!;
      assert.equal(screens[action.destination]?.url,s.url===base?base+'?verification=1':base,id);
    }
    if (action.reviewDraft!==undefined) {
      const source={decision:['triage-technical','triage-priority'],link:['triage-accepted'],return:['triage-first'],candidate:['triage-first']};
      assert.ok(source[action.reviewDraft].includes(s.scenario!),id);
      assert.equal(screens[action.destination]?.scenario,'triage-'+action.reviewDraft,id);
      assert.equal(screens[action.destination]?.parity?.journey,'support',id);
      assert.equal(action.kind,'open',id);
      if (action.reviewDraft==='decision') assert.equal(action.control?.name,'Guide custom domain setup',id);
      else assert.ok(!action.control && s.url===screens[action.destination]?.url,id);
    }
    if (action.grantTask) {
      const [target,name]={
        invite:['invited','Send invitation'],recover:['reset-review','Review sign-in recovery'],
        remove:['remove-review','Review removal'],send:['reset-sent','Send recovery email']
      }[action.grantTask];
      assert.equal(s.scenario,'managed',id);
      assert.equal(action.destination,'managed-app-'+target,id);
      assert.deepEqual(action.control,{role:'button',name},id);
      assert.ok(action.grantTask==='invite' ? id==='managed-app-invite' : action.grantTask==='send' ?
        id==='managed-app-reset-review' : ['access','invite','invited','reset-sent'].includes(id.slice(12)),id);
    }
    if(action.setupReturn!==undefined) {
      assert.equal(s.scenario,'managed',id);
      assert.equal(s.page,'configuration',id);
      assert.equal(action.label,'Back to Platforms',id);
      assert.equal(action.destination,'managed-app-catalog',id);
      assert.deepEqual(action.control,{role:'link',name:'Marketplace',region:'sidebar'},id);
    }
    if (action.previousDestination!==undefined) assert.equal((localMoves.get(id+'/'+action.label) ?? marketMoves.get(id+'/'+action.label) ?? workspaceMoves.get(id+'/'+action.label) ?? launchMoves.get(id+'/'+action.label) ?? accessMoves.get(id+'/'+action.label) ?? reportMoves.get(id+'/'+action.label) ?? teamScopeMoves.get(id+'/'+action.label) ?? scopeMoves.get(id+'/'+action.label) ?? dnsMoves.get(id+'/'+action.label) ?? historyMoves.get(id+'/'+action.label) ?? subscriptionMoves.get(id+'/'+action.label) ?? identityMoves.get(id+'/'+action.label))?.previous.destination,action.previousDestination,id);
    if (action.reviewObservation!==undefined) {
      assert.equal(action.reviewObservation,reviewObservations[s.scenario as keyof typeof reviewObservations],id);
      assert.equal(action.kind,'recovery',id);
      assert.equal(s.url,screens[action.destination]?.url,id);
      assert.equal(action.label,s.scenario==='resume-blocked'?'Review after reconnecting identity':'Review after resolving the blocker',id);
      if (s.scenario==='resume-blocked') assert.equal(screens[action.destination]?.scenario,'resume-workloads');
      assert.ok(s.url?.startsWith('/dashboard/changes/') && s.state!==screens[action.destination]?.state && !action.control,id);
    }
    if (action.teamBallot || action.migratedFrom) assert.deepEqual(action,ballotMigrations.get(id),id);
    if (action.feedbackTask!==undefined) {
      const [from,to]={
        clarify:['triage-thread','triage-waiting'],
        acknowledge:['triage-general','triage-acknowledged'],
        reopen:['triage-acknowledged','triage-general'],
        inspect:['triage-queue','triage-general'],
      }[action.feedbackTask];
      assert.equal(s.scenario,from,id);
      assert.equal(screens[action.destination]?.scenario,to,id);
      assert.equal(action.kind,action.feedbackTask==='inspect'?'open':'submit',id);
      if (action.feedbackTask!=='inspect') {
        assert.equal(action.control?.role,'button',id);
        assert.equal(action.control.name,action.feedbackTask==='clarify'?'Send response':'Save decision',id);
        assert.equal(s.url,screens[action.destination]?.url,id);
      }
    }
    if (action.monthlyCredits!==undefined && !s.url?.includes('/harbor-studio/')) {
      const team=s.url?.split('/')[3];
      assert.equal(team,'fractalsynapse');
      assert.equal(action.kind,'submit');
      assert.equal(action.label,'Review purchase');
      assert.equal(action.monthlyCredits,s.url?.endsWith('?quantity=50')?25:50);
      assert.equal(screens[action.destination]?.url,'/dashboard/teams/'+team+'/development?quantity='+action.monthlyCredits);
    }
    if (action.resumeSubscription) {
      assert.equal(action.label,'Review renewal');
      assert.equal(s.url,'/dashboard/teams/'+action.resumeSubscription+'/development');
      assert.equal(action.destination,action.resumeSubscription==='harbor-studio'?
        'harbor-resume-renewal':'dashboard-changes-resume-development-renewal-1e39be99');
      assert.equal(screens[action.destination]?.url,'/dashboard/changes/resume-development-renewal');
    }
    if (action.monthlyCredits!==undefined && s.url?.includes('/harbor-studio/') || s.scenario==='commerce-development-credits-quantity' && action.label==='Review purchase') {
      assert.equal(action.monthlyCredits,50);
      assert.equal(s.url,'/dashboard/teams/harbor-studio/development?quantity=25');
      assert.equal(action.kind,'submit');
      assert.equal(action.label,'Review purchase');
      assert.equal(screens[action.destination]?.url,'/dashboard/teams/harbor-studio/development?quantity=50');
    }
    if (action.cancelLaunchGrant!==undefined) {
      assert.equal(s.scenario,'launch-connect');
      assert.equal(screens[action.destination]?.scenario,'launch-grant');
      assert.deepEqual(action,{label:'Cancel Railway consent and keep the grant required',destination:action.destination,
        kind:'open',control:{role:'button',name:'Connect Railway'},cancelLaunchGrant:true});
    }
    if (action.launchConsent!==undefined || action.label==='Configure workspace' && ['launch-connect','launch-grant'].includes(s.scenario!)) {
      assert.equal(action.launchConsent,true);
      assert.ok(['launch-connect','launch-grant'].includes(s.scenario!));
      assert.equal(action.label,'Configure workspace');
      assert.equal(action.kind,'open');
      assert.equal(screens[action.destination]?.scenario,'launch-configure');
      assert.deepEqual(action.control,{role:'button',name:'Connect Railway'});
    }
    if (action.accessStep==='deny' || action.accessStep==='queue') {
      const deny=action.accessStep==='deny';
      assert.equal(s.scenario,deny?'service-review':'service-requested');
      assert.equal(screens[action.destination]?.scenario,deny?'service-decline':'service-queue');
      assert.equal(action.kind,deny?'submit':'open');
      assert.deepEqual(action.control,deny?{role:'button',name:'Decline access'}:{role:'link',name:'Review the Northline access queue'});
      assert.equal(action.label,action.control!.name);
    } else if (action.accessStep) {
      const submit=action.accessStep==='approve';
      assert.ok(submit || action.accessStep==='notify');
      assert.equal(s.scenario,submit?'service-review':'service-approve');
      assert.equal(screens[action.destination]?.scenario,submit?'service-approve':'service-approved');
      assert.equal(action.kind,submit?'submit':'open');
      assert.equal(action.destination,accessMoves.get(id+'/'+action.label)?.destination);
      assert.deepEqual(action.control,submit?{role:'button',name:'Approve Workbench · Staging'}:
        {role:'link',name:'Review Workbench access'});
    }
    if (action.notification) {
      assert.equal(action.notification,'saved-platforms');
      assert.equal(s.scenario,'private-marketplace');
      assert.equal(s.url,'/dashboard/teams/product-engineering/marketplace');
      assert.equal(screens[action.destination]?.scenario,'browse-releases');
      assert.equal(screens[action.destination]?.url,s.url+'?view=platforms');
      assert.deepEqual(action.control,{role:'link',name:'Open saved Platforms view'});
    }
    if (action.quantityReview) {
      assert.equal(action.label,'Review renewal');
      assert.equal(action.kind,'submit');
      const team=id.includes('harbor-studio')?'harbor':'fractal';
      assert.equal(screens[action.destination]?.scenario,'commerce-development-'+team+'-review-'+action.quantityReview);
    }
    if (action.reporterConsent) {
      const grant=action.reporterConsent==='grant';
      assert.equal(s.scenario,grant?'connect-feedback':'report-external');
      assert.equal(action.label,grant?'Connect feedback':'Connect to Platfolio');
      assert.equal(screens[action.destination]?.scenario,grant?'report-external':'connect-feedback');
    }
    if (action.approvedOrigin) {
      assert.equal(s.scenario,'report-rejected');
      assert.equal(screens[action.destination]?.scenario,'report-dock');
    }
    if (action.settlement!==undefined) {
      assert.ok(Object.hasOwn(outcomes,action.settlement));
      const [from,to,label]=outcomes[action.settlement];
      assert.deepEqual([s.scenario,screens[action.destination]?.scenario,action.label,action.kind],
        ['report-'+from,'report-'+to,label,'open']);
    }
    if (action.creditReturn) {
      assert.equal(action.label,'Reopen report');
      assert.equal(s.scenario,'report-'+action.creditReturn);
      assert.equal(screens[action.destination]?.scenario,action.creditReturn==='stale'?'report-clarification':'report-reserved');
    }
    if (action.paidInvoice!==undefined) {
      assert.equal(s.scenario,'report-clarification');
      assert.deepEqual(action,{label:'Review priority credits after allocating the free balance',kind:'submit',
        destination:'review-paid-feedback-credits',creditRequest:3,paidInvoice:true});
      assert.equal(screens[action.destination]?.scenario,'report-review-paid');
    } else if (action.creditRequest) {
      const n=action.creditRequest;
      const preset=['report-reserve','report-dock-reserve','report-changed'].includes(s.scenario!);
      assert.equal(action.label,preset?'Open credit review':'Review priority credits');
      assert.equal(n,['report-after-send','report-free'].includes(s.scenario!)?1:s.scenario==='report-choose'?2:3);
      assert.equal(screens[action.destination]?.scenario,s.scenario==='report-changed'?'report-stale':
        n===1?'report-review-one':n===2?'report-review-two':'report-review');
    }
    if (action.approveCredits) {
      assert.equal(s.scenario,action.approveCredits===1?'report-review-one':'report-review-two');
      assert.equal(screens[action.destination]?.scenario,'report-confirmed');
    }
    if (action.supportConsent || s.scenario==='triage-authorize') {
      const reconnect=s.scenario==='triage-expired';
      assert.equal(action.supportConsent,reconnect?'reconnect':'first');
      assert.equal(s.scenario,reconnect?'triage-expired':'triage-authorize');
      assert.equal(screens[action.destination]?.scenario,reconnect?'triage-reconnected':'triage-status');
      assert.equal(action.label,reconnect?'Connect support account':'Authorize');
      assert.equal(action.kind,reconnect?'submit':'open');
      assert.equal(action.control,undefined);
    }
    if (action.dnsChoice) {
      const [name,,,next]=choices[action.dnsChoice];
      assert.equal(screens[id]!.scenario,'domains-'+action.dnsChoice);
      assert.equal(screens[action.destination]!.scenario,'domains-'+next);
      assert.equal(screens[id]!.url,screens[action.destination]!.url);
      assert.deepEqual(action.control,{role:'button',name});
    }
    if (action.dnsProbe!==undefined || action.label==='Check DNS now') {
      const workspace=s.url?.includes('/spokes/');
      const base=workspace?'domains-workspace-':'domains-';
      const target=screens[action.destination]!;
      const issuing=action.dnsProbe==='issuing';
      assert.ok(issuing || action.dnsProbe==='ready',id);
      assert.ok((issuing?['manual','records']:['issuing']).some(mode=>s.scenario===base+mode),id);
      assert.equal(target.scenario,base+(issuing?'issuing':workspace?'verified':'reachable'),id);
      assert.equal(s.url,target.url,id);
      assert.equal(action.kind,'submit');
      assert.deepEqual(action.control,{role:'button',name:'Check DNS now'});
    }
    const enrollment:Record<string,string>={expired:'installer',generate:'install',import:'install',
      install:'key-verified',retire:'key-verified','key-verified':'rotate',rotate:'generate',placement:'generate'};
    if (action.enrollmentStep!==undefined || (s.scenario?.startsWith('access-') &&
        Object.hasOwn(enrollment,s.scenario.slice(7)))) {
      const step=action.enrollmentStep!;
      assert.ok(Object.hasOwn(enrollment,step),id);
      const path='/dashboard/teams/'+(step==='expired'?'fractalsynapse':'product-engineering')+'/connections/server?step=';
      assert.equal(s.scenario,'access-'+step,id);
      assert.equal(s.url,path+step,id);
      assert.equal(screens[action.destination]?.url,path+enrollment[step],id);
      assert.equal(screens[action.destination]?.scenario,'access-'+enrollment[step],id);
      assert.deepEqual(action.control,{role:'button',name:action.label},id);
      assert.ok(s.proposed && screens[action.destination]?.proposed,id);
    }
    if (action.adminMenu!==undefined) {
      const opening=action.adminMenu==='open';
      assert.ok(opening || action.adminMenu==='return',id);
      assert.equal(s.scenario,opening?'admin-private':'admin-menu',id);
      assert.equal(screens[action.destination]?.scenario,opening?'admin-menu':'admin-private',id);
      assert.equal(action.kind,'open',id);
      assert.equal(action.label,opening?'Account menu':'Administration',id);
      assert.equal(s.url,'/dashboard/administration',id);
      assert.equal(s.url,screens[action.destination]?.url,id);
    }
    if (action.resourceObservation!==undefined) {
      const task=action.resourceObservation;
      assert.ok(['server','railway','oidc','signin'].includes(task));
      assert.equal(s.scenario,'provider-'+task+'-verified');
      assert.equal(screens[action.destination]?.scenario,'provider-'+task+'-observed');
      assert.equal(s.url,'/dashboard/operations/provider-'+task);
      assert.equal(screens[action.destination]?.url,s.url);
      assert.equal(action.kind,'open');
    }
    if (action.feeSettlement!==undefined) {
      assert.equal(s.scenario,'job-refund-pf-1048-fee-pending');
      assert.deepEqual(action,{kind:'open',label:'Inspect PF-1048 after the fee reversal',feeSettlement:true,
        control:{role:'link',name:'Seller and offers'},destination:'dashboard-teams-fractalsynapse-seller-sales-pf-1048-refunded-ed5ec8be'});
    }
    if (action.refundObservation!==undefined) {
      assert.equal(action.refundObservation,'customer-refunded');
      assert.equal(s.scenario,'job-refund-pf-1048');
      assert.equal(screens[action.destination]?.scenario,'job-refund-pf-1048-fee-pending');
      assert.equal(s.url,screens[action.destination]?.url);
      assert.equal(action.kind,'open');
    }
    if (action.focusDraftTitle!==undefined || action.label==='Edit draft') {
      assert.equal(action.focusDraftTitle,true);
      assert.equal(action.label,'Edit draft');
      assert.equal(action.kind,'open');
      assert.equal(id,'dashboard-teams-fractalsynapse-support-platfolio-drafts-dp-014-d7a2f3da');
      assert.equal(screens[action.destination]?.url,s.url+'?edit=1');
      assert.equal(screens[action.destination]?.scenario,'support-owner');
    }
    if (action.control?.name==='Save private draft' || id.endsWith('-0c6edf66') && action.label==='Save changes') {
      assert.equal(id,'dashboard-teams-fractalsynapse-support-platfolio-drafts-dp-014-edit-0c6edf66');
      assert.equal(action.kind,'submit');
      assert.deepEqual(action.control,{role:'button',name:'Save private draft'});
      assert.equal(screens[action.destination]?.scenario,'support-revised');
    }
    if (action.validatePackage!==undefined || action.label==='Add from npm') {
      assert.ok(action.validatePackage);
      assert.equal(packageHistory(action.validatePackage,action.destination).source,id);
      assert.equal(action.kind,'open');
      assert.deepEqual(action.control,{role:'link',name:'Add from npm'});
    }
    if (action.issuerNotice!==undefined) {
      const [required,,name,step]=notices[action.issuerNotice];
      assert.equal(id,required==='login'?'keycloak-sign-in':'realms-platfolio-protocol-openid-connect-auth-spoke-07343792');
      assert.equal(screens[action.destination]?.url,noticePath(action.issuerNotice));
      assert.equal(screens[action.destination]?.scenario,step==='github'?'identity-hub':step==='first'?'identity-owner':'identity-private');
      assert.equal(action.kind,'open');
      assert.deepEqual(action.control,{role:'link',name});
    }
    if (action.loginFailure!==undefined) {
      const resume=id==='realms-platfolio-login-actions-authenticate-invalid-credentials-8b9c1bfe';
      assert.ok(id==='keycloak-sign-in' || resume);
      const destination={
        'credentials-rejected':'/sign-in?step=invalid',
        'session-expired':'/identity/session-expired'+(resume?'?step=timeout':''),
        'access-denied':'/identity/auth-error'+(resume?'?step=error':''),
      }[action.loginFailure];
      assert.ok(destination && screens[action.destination]?.url===destination && action.destination!==id);
      assert.equal(action.kind,'submit');
      assert.deepEqual(action.control,{role:'button',name:'Sign in'});
    }
    if (action.mailEvent!==undefined) {
      assert.ok(action.mailEvent==='expired'||action.mailEvent==='separate');
      const reset=action.mailEvent==='expired';
      assert.equal(s.url,reset?'/identity/action-result?step=sent':'/identity/verify-email?step=verify');
      assert.equal(screens[action.destination]!.url,reset?'/identity/auth-error?step=expired':'/identity/action-result?step=separate');
      assert.equal(action.kind,'open');
      assert.deepEqual(action.control,{role:'link',name:reset?'Reset password':'Verify email'});
      assert.equal(action.verificationMail,undefined);
    }
    if (action.verificationMail) {
      assert.ok(['keycloak-verify-email','realms-platfolio-login-actions-required-action-verify-email-f3683cf5'].includes(id));
      assert.equal(action.destination,'realms-platfolio-login-actions-action-token-email-verified-b83dcbd1');
      assert.deepEqual(action.control,{role:'link',name:'Verify email'});
    }
    if (action.standaloneIssuer!==undefined) {
      assert.equal(action.standaloneIssuer,true);
      const step=new Map([
        ['keycloak-register',['keycloak-sign-in','Create an account']],
        ['keycloak-forgot-password',['keycloak-sign-in','Forgot password?']],
        ['keycloak-verify-email',['keycloak-register','Create an account']],
        ['keycloak-update-password',['keycloak-forgot-password','Request reset link']],
        ['keycloak-action-result',['keycloak-update-password','Save new password']],
      ]).get(action.destination);
      assert.ok(step && step[0]===id,id);
      assert.equal(action.kind,id==='keycloak-sign-in'?'open':'submit');
      assert.deepEqual(action.control,{role:id==='keycloak-sign-in'?'link':'button',name:step[1]});
      assert.equal(action.identityForm,undefined);
    }
    if (action.identityForm) {
      const [source,button,target]={
        register:['keycloak-register','Create an account','/identity/verify-email?step=verify'],
        recovery:['keycloak-forgot-password','Request reset link','/identity/update-password?step=update'],
        update:['keycloak-update-password','Save new password','/identity/action-result?step=updated'],
      }[action.identityForm];
      assert.equal(id,source);
      assert.equal(screens[action.destination]!.url,target);
      assert.deepEqual(action.control,{role:'button',name:button});
    }
    if (action.backupReturn) {
      assert.equal(action.destination,id);
      assert.equal(s.url,'/dashboard/administration/recovery');
      assert.deepEqual(action,localMoves.get(id+'/'+action.label)?.replacement);
    }
    if (action.acquisition) {
      if (action.acquisition==='private') {
        assert.equal(id,'acquisitions-field-notes-023');
        assert.equal(action.destination,'dashboard-teams-product-engineering-marketplace-acquisitions-field-notes-023-115658c7');
      } else assert.deepEqual(action,localMoves.get(id+'/'+action.label)?.replacement);
      assert.equal(action.kind,'open');
    }
    if (action.enrollment || s.scenario?.startsWith('enroll-')) {
      assert.ok(action.enrollment,id);
      const [from,,kind,to]=enrollmentStep(action.enrollment,action.label);
      assert.equal(action.kind,kind,id);
      for (const [screen,phase] of [[s,from],[screens[action.destination]!,to]] as const) {
        assert.equal(screen.scenario,'enroll-'+phase,id);
        assert.equal(screen.gateway,workbenchGateway,id);
        assert.equal(screen.url,'/external/workbench?enroll='+phase,id);
      }
    }
    if (action.integrationBrowse!==undefined) {
      const step=action.integrationBrowse;
      const from=step==='hub'||step==='private'?step:'catalog';
      const scope=step.endsWith('-selection');
      assert.equal(s.scenario,'store-public-all-'+from,id);
      assert.equal(screens[action.destination]?.scenario,scope?'store-public-all-'+step.split('-')[0]:
        step==='official'?'store-public-github-official':'store-public-github-public',id);
      assert.equal(action.kind,'open',id);
      assert.deepEqual(action.control,{role:'link',name:scope?'All integrations':'GitHub'},id);
    }
    if (action.integrationReview!==undefined) {
      const [start,end,control]={
        'release-changed':['decision','stale',{role:'button',name:'Approve and publish'}],
        scope:['history','scope',{role:'link',name:'@northline/zone-tools@1.0.6'}],
        challenge:['history','challenge',{role:'link',name:'@northline/zone-tools@1.0.2'}],
        withdrawal:['history','withdrawal',{role:'link',name:'@northline/zone-tools@1.0.3'}],
        reason:['history','decision',{role:'link',name:'@northline/zone-tools@1.0.6'}],
        'official-published':['official','history',{role:'link',name:'Back to review queue'}],
        'history-synced':['queue','history',{role:'link',name:'Integration reviews',menu:'Account menu'}],
      }[action.integrationReview];
      assert.equal(s.scenario,'edition-review-'+start,id);
      assert.equal(screens[action.destination]?.scenario,'edition-review-'+end,id);
      assert.equal(action.label,end==='stale'?'Check conflicting publication decision':
        start==='history' && end!=='decision'?'Inspect '+end:'Review decisions',id);
      assert.equal(action.kind,end==='stale'?'submit':'open',id);
      assert.deepEqual(action.control,control,id);
    }
    checkDock(id,s,action);
    if (action.addressMail) {
      assert.equal(id,'dashboard-account-emails-f6da9b48');
      assert.equal(action.destination,'dashboard-account-emails-verified-8aff5a42');
      assert.equal(action.kind,'submit');
      assert.deepEqual(action.control,{role:'button',name:'Send verification link',region:'content'});
    }
    if (action.accountStep) {
      const [from,to,event]={
        settings:['dashboard-teams-product-engineering-d91ac6c7','dashboard-teams-product-engineering-settings-e1139e68',''],
        password:['dashboard-account-emails-f6da9b48','dashboard-account-password-no-verified-primary-db334fd6','primary-unverified'],
        reset:['dashboard-account-password-250f4127','dashboard-account-password-reset-requested-5d15f05f',''],
        offline:['dashboard-account-sign-in-methods-spoke-unlinked-228fb30d','dashboard-account-password-relay-unavailable-2f75a763','mail-offline'],
        alerts:['dashboard-account-sign-in-methods-spoke-unlinked-228fb30d','dashboard-account-notifications-relay-unavailable-1676d261','mail-offline'],
        linked:['dashboard-account-notifications-a46cbb3f','dashboard-account-sign-in-methods-spoke-linked-5b4b73cd','link-confirmed'],
        disabled:['dashboard-account-notifications-a46cbb3f','dashboard-account-sign-in-methods-spoke-disabled-75d76daf','hub-disabled'],
        unlink:['dashboard-account-sign-in-methods-spoke-linked-5b4b73cd','dashboard-account-sign-in-methods-spoke-confirm-unlink-95eed924',''],
      }[action.accountStep];
      assert.equal(id,from);
      assert.equal(action.destination,to);
      assert.equal(action.accountEvent,event||undefined);
      assert.equal(action.kind,['reset','offline'].includes(action.accountStep)?'submit':'open');
    } else assert.ok(!action.accountEvent);
    if (action.saveListing!==undefined) {
      assert.equal(id,'dashboard-teams-product-engineering-publishing-field-notes-edit-listing-d4ffe5ed');
      assert.equal(action.saveListing,true);
      assert.equal(action.kind,'submit');
      assert.equal(action.destination,'dashboard-teams-product-engineering-publishing-field-notes-listing-details-saved-5bf82b97');
      assert.deepEqual(action.control,{role:'button',name:'Save listing',region:'content'});
    }
    if (action.privateTeam) {
      const [from,to]={
        overview:['dashboard-private-workspace-d07e59d2','dashboard-teams-product-engineering-d91ac6c7'],
        members:['dashboard-teams-product-engineering-d91ac6c7','dashboard-teams-product-engineering-members-5034be06'],
        invitations:['dashboard-teams-product-engineering-members-5034be06','dashboard-teams-product-engineering-members-invitations-8208c6d7'],
        deployment:['dashboard-teams-product-engineering-d91ac6c7','dashboard-teams-product-engineering-apps-studio-workbench-environments-staging-deployments-first-deploy-0793dcc7'],
        accept:['dashboard-invitations-continue-to-app-55930638','workbench-production-invited-member'],
      }[action.privateTeam];
      assert.equal(id,from);
      assert.equal(action.destination,to);
      assert.equal(action.kind,action.privateTeam==='accept'?'submit':'open');
    }
    if (action.reviewOwner) {
      assert.equal(id,'dashboard-teams-fractalsynapse-c58a1a61');
      assert.equal(action.destination,'dashboard-teams-fractalsynapse-members-review-role-18837206');
      assert.equal(screens[action.destination]!.parity?.journey,'role');
      assert.deepEqual(action.control,{role:'link',name:'Members'});
    }
    if (action.serviceEvent) {
      assert.equal(id,'managed-app-'+serviceEvents[action.serviceEvent][0]);
      assert.equal(action.kind,'open');
      assert.equal(s.scenario,'managed');
    }
    if (action.localJourney || action.configurationApp) assert.deepEqual(action,localMoves.get(id+'/'+action.label)?.replacement,id);
    if (action.inspectRelay!==undefined && action.localJourney!=='administration') {
      const target=screens[action.destination]!;
      assert.equal(action.inspectRelay,true,id);
      assert.equal(action.kind,'open',id);
      assert.equal(action.control?.role,'link',id);
      assert.equal(target.url,'/dashboard/administration',id);
      assert.notEqual(s.url,target.url,id);
      assert.equal(target.parity?.exception,'synthetic-password',id);
      assert.equal(target.parity.journey,'mail',id);
      assert.equal(target.scenario,scenarios[s.scenario!].world.startsWith('spoke')?'admin-private':'admin-hub',id);
    }
    if (action.candidateDeploymentId!==undefined) {
      const revised=s.scenario==='triage-returned';
      assert.ok(revised || s.scenario==='triage-implementing',id);
      assert.equal(action.kind,'submit',id);
      assert.equal(screens[action.destination]?.scenario,revised?'triage-revised':'triage-first',id);
      assert.match(action.candidateDeploymentId,/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/,id);
      assert.equal(action.control?.name,'Verify staging evidence',id);
    }
    if (action.approveCandidate!==undefined) {
      assert.equal(action.approveCandidate,true,id);
      assert.equal(action.kind,'submit',id);
      assert.equal(s.scenario,'triage-candidate',id);
      assert.equal(screens[action.destination]?.scenario,'triage-delivery',id);
      assert.equal(action.control?.name,'Verify delivery',id);
    }
    if (action.promotionReview!==undefined) {
      const phase=action.promotionReview;
      assert.ok(['new','race','reopen','replace'].includes(phase),id);
      const fresh=phase==='new'||phase==='race';
      assert.equal(s.scenario,fresh?'field-source':phase==='replace'?'promotion-stale':'promotion-cancelled',id);
      assert.equal(action.fieldObservation,fresh?(phase==='race'?'concurrent-promotion':'candidate-verified'):undefined,id);
      assert.equal(action.kind,fresh?'submit':phase==='replace'?'recovery':'open',id);
      assert.equal(screens[action.destination]?.scenario,phase==='race'?'promotion-stale':'promotion',id);
      assert.equal(screens[action.destination]?.url,'/dashboard/changes/promote-field-notes-022',id);
      assert.deepEqual(action.control,{role:'button',name:'Review production promotion',region:'content'},id);
      assert.equal(action.via?.length,fresh?2:5,id);
    }
    if (action.providerGrant!==undefined || (s.scenario?.startsWith('provider-') && s.url?.includes('?grant=') && action.label==='Verify access and continue')) {
      const task=action.providerGrant;
      assert.ok(task && ['import','signin','railway','server','bucket'].includes(task));
      const staged=task==='railway' || task==='server';
      assert.equal(action.label,'Verify access and continue');
      assert.equal(action.kind,'submit');
      assert.equal(s.scenario,'provider-'+task+'-'+s.state);
      assert.ok(task==='import'?s.state==='blocked':s.state==='needed'||staged&&s.state==='authorize');
      assert.equal(s.url,'/dashboard/teams/product-engineering/apps/'+(task==='server'?'starter-worker':'studio-web')+'/environments/staging/configuration?grant='+task);
      const pending=staged && s.state==='needed';
      assert.equal(screens[action.destination]?.scenario,'provider-'+task+(pending?'-authorize':'-review'));
      assert.equal(screens[action.destination]?.url,pending?s.url:'/dashboard/changes/provider-'+task);
    }
    if (action.memoryChange!==undefined || action.destination==='managed-app-resize-review') {
      assert.equal(id,'managed-app-resize-service');
      assert.equal(action.destination,'managed-app-resize-review');
      assert.deepEqual(action.memoryChange,{service:'keycloak',memoryMiB:1536});
      assert.deepEqual(action.control,{role:'button',name:'Review memory change'});
    }
    if (action.label==='Backups' && s.scenario?.startsWith('service-')) {
      const rollback=['rolled-back','verified'].includes(s.state);
      assert.ok(rollback || ['backed-up','checkpoint','restored','recovered'].includes(s.state));
      assert.equal(s.scenario,'service-'+s.state);
      assert.equal(s.url,'/dashboard/operations/worker-'+s.state);
      assert.equal(action.kind,'open');
      assert.equal(action.destination,'dashboard-teams-product-engineering-backups-26e659aa');
      const worker=(route:'deployments'|'lifecycle')=>contract.routes[route]!.path.replace('{teamSlug}','product-engineering')
        .replace('{appSlug}','starter-worker').replace('{environment}','staging');
      assert.deepEqual(action.via,[
        ...(rollback?[{link:'View staging deployments',region:'content',route:'deployments',path:worker('deployments')}]:[]),
        {link:rollback?'Lifecycle':'Back to Lifecycle',region:'content',route:'lifecycle',path:worker('lifecycle')}
      ]);
      assert.deepEqual(action.control,{role:'link',name:'Manage backup policy',region:'content'});
    } else if (action.via!==undefined && id==='managed-app-resize-verified') {
      assert.equal(action.destination,'managed-app-resize-service');
      assert.equal(action.kind,'open');
      assert.equal(s.url,'/dashboard/operations/managed-resize');
      const env='/dashboard/teams/product-engineering/apps/team-keycloak/environments/production';
      assert.deepEqual(action.via,[
        {link:'View deployment evidence',region:'content',route:'deployment',path:env+'/deployments/managed-resize'},
      ]);
      assert.deepEqual(action.control,{role:'link',name:'Open configuration',region:'content'});
    } else if (action.via!==undefined && ['managed-app-review','managed-app-provider-review'].includes(id) && !action.previousDestination) {
      const provider=id==='managed-app-provider-review';
      const services=action.label==='Edit workspace services';
      const configuration=contract.routes.configuration!.path.replace('{teamSlug}','product-engineering')
        .replace('{appSlug}',provider?'treedx':'research-library').replace('{environment}','production');
      assert.equal(s.scenario,'managed');
      assert.equal(action.kind,'open');
      assert.equal(action.destination,provider?'managed-app-provider-configure':services?'managed-app-configure-services':'managed-app-install');
      assert.equal(screens[action.destination]?.url,configuration+'?setup='+(services?'services':'target'));
      assert.deepEqual(action.control,{role:'link',region:'content',name:services?'Workspace services':'Configure deployment'});
      assert.deepEqual(action.via,[
        {link:'Back to configuration',region:'content',route:'configuration',path:configuration+'?hosting=edit'},
        {link:'Configuration',region:'content',route:'configuration',path:configuration},
        ...(services?[{link:'Configure deployment',region:'content',screen:'managed-app-install'}]:[]),
      ]);
    } else if (action.hubRelease && action.hubRelease!=='starter-web/0.1.0') {
      const seed=action.hubRelease==='treeseed/0.1.0';
      assert.equal(action.hubRelease,seed?'treeseed/0.1.0':'treedx/0.3.0');
      assert.equal(s.scenario,'managed-public');
      assert.ok(['listing','release','releases','release-verification'].some(suffix=>
        id==='managed-app-'+(seed?'treeseed':'treedx')+'-'+suffix));
      assert.equal(action.label,id.endsWith('-releases')?'Deploy '+(seed?'0.1.0':'0.3.0'):'Deploy');
      assert.equal(action.kind,'open');
      assert.equal(action.destination,seed?'managed-app-install':'managed-app-provider-configure');
      const path=(route:'app'|'environment'|'configuration')=>contract.routes[route]!.path
        .replace('{teamSlug}','product-engineering').replace('{appSlug}',seed?'research-library':'treedx')
        .replace('{environment}','production');
      assert.deepEqual(action.via,[
        {link:'Apps',screen:'dashboard-teams-product-engineering-apps-510aa6c7',region:'sidebar'},
        {link:seed?'Research Library':'TreeDX',route:'app',path:path('app'),region:'content'},
        {link:'Production',route:'environment',path:path('environment'),region:'content'},
        {link:'Configuration',route:'configuration',path:path('configuration'),region:'content'}
      ]);
      assert.deepEqual(action.control,{role:'link',region:'content',name:'Configure deployment'});
    } else if (action.via!==undefined && ['Resume TreeSeed install','Back to saved install','Open Shared Identity setup','Provision application realm'].includes(action.label)) {
      const resume={
        'managed-app-provider-ready':'managed-app-configure-services',
        'managed-app-hosting-repair':'managed-app-hosting-blocked',
        'managed-app-hosting-restored':'managed-app-install',
        'managed-app-identity-blocked':'managed-app-identity-setup',
        'managed-app-identity-setup':'managed-app-identity-blocked',
      };
      assert.equal(s.scenario,'managed');
      assert.equal(action.kind,'open');
      const provision=action.serviceEvent==='realm-unconfigured';
      if (provision) assert.equal(action.label,'Provision application realm');
      assert.equal(action.destination,provision?'managed-app-configure-services':resume[id as keyof typeof resume]);
      const identity=id==='managed-app-identity-blocked';
      const services=['managed-app-provider-ready','managed-app-identity-setup'].includes(id);
      const sub=identity?'dependencies':'configuration';
      const path=(route:'app'|'environment'|'configuration'|'dependencies')=>contract.routes[route]!.path
        .replace('{teamSlug}','product-engineering').replace('{appSlug}',identity?'team-keycloak':'research-library')
        .replace('{environment}','production');
      assert.deepEqual(action.via,[
        {link:'Apps',screen:'dashboard-teams-product-engineering-apps-510aa6c7',region:'sidebar'},
        {link:identity?'Team Keycloak':'Research Library',route:'app',path:path('app'),region:'content'},
        {link:'Production',route:'environment',path:path('environment'),region:'content'},
        {link:identity?'Dependencies':'Configuration',route:sub,path:path(sub),region:'content'},
        ...(services?[{link:'Configure deployment',screen:'managed-app-install',region:'content'}]:[])
      ]);
      assert.deepEqual(action.control,{role:'link',...(!provision && {region:'content'}),name:identity?'Set up Shared Identity':services?'Workspace services':'Configure deployment'});
    } else if (action.label==='Inspect the included registry through Connections') {
      assert.equal(id,'dashboard-teams-product-engineering-d91ac6c7');
      assert.equal(action.destination,'dashboard-teams-fractalsynapse-connections-registry-ready-0e0e036d');
      assert.equal(action.kind,'open');
      assert.deepEqual(action.control,{role:'link',name:'Open registry'});
      assert.deepEqual(action.via,[{link:'Connections',region:'sidebar',screen:'dashboard-teams-product-engineering-connections-bd106fe5'}]);
    } else if (action.label==='Repair Railway connection' && s.scenario==='managed') {
      assert.equal(id,'managed-app-hosting-blocked');
      assert.equal(action.destination,'managed-app-hosting-repair');
      assert.deepEqual(action.control,{role:'link',name:'Review Railway access'});
      assert.deepEqual(action.via,[{link:'Connections',region:'sidebar',screen:'dashboard-teams-product-engineering-connections-bd106fe5'}]);
    } else if (action.starterImport==='reopen') {
      assert.equal(s.page,'app-new');
      assert.equal(id,'managed-app-starter-review');
      assert.equal(s.url,'/dashboard/teams/product-engineering/apps/new?draft=product-engineering-starter-web');
      assert.deepEqual(action,localMoves.get(id+'/'+action.label)!.replacement);
    } else if (action.label==='Start from the Starter Web receipt') {
      assert.equal(id,'managed-app-catalog');
      assert.equal(action.destination,'managed-app-starter-configure');
      assert.deepEqual(action.control,{role:'link',name:'Start from this release',region:'content'});
      const path=contract.routes.receipts!.path.replace('{teamSlug}','product-engineering');
      assert.deepEqual(action.via,[
        {link:'Acquisitions',region:'context',route:'receipts',path},
        {link:'Starter Web 0.1.0',region:'content',route:'receipt',path:path+'/starter-web'},
      ]);
    } else if (action.serviceEvent==='identity-renamed') {
      const path=(route:'app'|'environment'|'configuration')=>contract.routes[route]!.path
        .replace('{teamSlug}','product-engineering').replace('{appSlug}','team-keycloak').replace('{environment}','production');
      assert.deepEqual(action.via,[
        {link:'Apps',screen:'dashboard-teams-product-engineering-apps-510aa6c7',region:'sidebar'},
        {link:'Shared Identity Smoke',region:'content',route:'app',path:path('app')},
        {link:'Production',region:'content',route:'environment',path:path('environment')},
        {link:'Configuration',region:'content',route:'configuration',path:path('configuration')},
      ]);
    } else if (action.serviceEvent==='alternative-connected') {
      assert.deepEqual(action.via,[
        {link:'Configuration',region:'content',route:'configuration',path:screens['managed-app-install']!.url!.split('?')[0]},
        {link:'Configure deployment',region:'content',screen:'managed-app-install'},
      ]);
    } else if (action.via!==undefined && s.scenario==='managed' && !action.previousDestination) {
      const path=(route:'deployment'|'configuration'|'environment')=>contract.routes[route]!.path
        .replace('{teamSlug}','product-engineering').replace('{appSlug}','research-library')
        .replace('{environment}','production').replace('{deploymentId}','managed-renew');
      const routes={
        'managed-app-dependencies':[{link:'Configuration',region:'content',route:'configuration',path:path('configuration')}],
        'managed-app-ready':[{link:'Open App access',region:'content',screen:'managed-app-access'}],
        'managed-app-rotation-retry':[{link:'Open configuration',region:'content',route:'configuration',path:path('configuration')+'#environment-secrets'}],
        'managed-app-rotation-verified':[
          {link:'View deployment evidence',region:'content',route:'deployment',path:path('deployment')},
          {link:'Production',region:'content',route:'environment',path:path('environment')},
        ],
      };
      assert.ok(Object.hasOwn(routes,id),id);
      assert.deepEqual(action.via,routes[id as keyof typeof routes],id);
      assert.equal(action.kind,'open',id);
      assert.equal(action.destination,id==='managed-app-dependencies'?'managed-app-access':'managed-app-dependencies',id);
      assert.equal(action.control?.role,'link',id);
      assert.equal(screens['managed-app-access']?.url,path('configuration')+'?view=app-access');
      assert.equal(screens['managed-app-dependencies']?.url,path('environment')+'/dependencies');
    } else if (action.via!==undefined && action.label==='Configuration' && !action.configurationApp) {
      const base='/dashboard/teams/product-engineering/apps/';
      const env=s.url!.split('/deployments/')[0]!;
      assert.ok(['workbench','field-notes'].some(slug=>env===base+slug+'/environments/staging'));
      assert.ok(s.url!.startsWith(env+'/deployments/'));
      assert.equal(action.kind,'open');
      assert.equal(screens[action.destination]?.url,env+'/configuration');
      assert.deepEqual(action.control,{role:'link',region:'content',name:'Configuration'});
      const step=action.via[0]!;
      assert.ok('screen' in step && screens[step.screen]?.url===env);
      assert.deepEqual(action.via,[{link:'Staging',region:'content',screen:step.screen}]);
    } else if (action.via!==undefined && s.scenario==='fleet') {
      const rollout=id==='server-runner-rollout-preview';
      assert.ok(rollout || id==='server-runner-fabric-preview');
      assert.equal(action.kind,'open');
      assert.equal(action.label,'Server runners');
      assert.equal(action.destination,'dashboard-teams-fractalsynapse-connections-server-runners-inventory-9b149ccc');
      assert.deepEqual(action.control,{role:'link',name:'Server runners',region:'content'});
      assert.deepEqual(action.via,[
        ...(rollout?[{link:'Server fabric',region:'content',screen:'server-runner-fabric-preview'}]:[]),
        {link:'Server fabrics',region:'content',screen:'server-runner-fabrics-preview'}
      ]);
    } else if (action.via!==undefined && action.label==='Launch another workspace') {
      assert.ok(['launch-blocked','launch-retired','launch-removing'].includes(s.scenario!));
      assert.equal(action.kind,'open');
      assert.equal(s.url,'/dashboard/teams/fractalsynapse/spokes/studio-sandbox');
      assert.equal(screens[action.destination]?.scenario,'launch-configure');
      assert.deepEqual(action.via,[{link:'Fractal Synapse',region:'content',screen:'dashboard-teams-fractalsynapse-c58a1a61'}]);
      assert.deepEqual(action.control,{role:'link',name:'Launch private workspace',region:'content'});
    } else if (action.via!==undefined && action.control?.record==='listing') {
      assert.equal(s.scenario,'edition-create');
      assert.deepEqual(action.via,[{link:'Cancel',region:'content',screen:'dashboard-teams-product-engineering-publishing-d39e0da2'}]);
    } else if (blockedPlacement(action.destination) && action.via) {
      assert.equal(id,'marketplace-integrations-github-enable-d698d859');
      assert.equal(action.kind,'open');
      assert.deepEqual(action.via,[{link:'All integrations',region:'content',route:'team-marketplace',
        path:'/dashboard/teams/fractalsynapse/marketplace?view=integrations'}]);
      assert.deepEqual(action.control,{role:'link',name:blockedPlacement(action.destination),region:'content'});
    } else if (action.via && action.destination==='marketplace-workbench-releases-0-4-0-deploy-7398223c') {
      assert.equal(id,'marketplace-starter-web-releases-0-1-0-deploy-f6c59171');
      assert.equal(action.label,'Choose a workspace');
      assert.equal(action.kind,'open');
      assert.deepEqual(action.control,{role:'link',name:'Deploy'});
      assert.deepEqual(action.via,[
        {link:'Marketplace',region:'page',screen:'marketplace-214020aa'},
        {link:'Workbench',region:'page',screen:'marketplace-workbench-support-70cda459'},
        {link:'Releases',region:'page',route:'marketplace-releases',path:'/marketplace/workbench/releases'},
      ]);
    } else if (s.scenario==='destination' && action.via!==undefined) {
      const starter=id==='marketplace-starter-web-releases-0-1-0-deploy-f6c59171';
      assert.ok(starter || id==='marketplace-workbench-releases-0-4-0-deploy-7398223c');
      assert.equal(action.kind,'open');
      assert.equal(action.label,starter?'Releases':'Choose a workspace');
      assert.equal(action.destination,starter?'marketplace-starter-web-releases-c33766dc':'marketplace-starter-web-releases-0-1-0-deploy-f6c59171');
      assert.deepEqual(action.control,starter?{role:'link',name:'Releases',navigation:'Breadcrumb'}:{role:'link',name:'Deploy'});
      assert.deepEqual(action.via,starter?[
        {link:'Back to release',region:'page',screen:'marketplace-starter-web-releases-0-1-0-0e07c9e2'},
      ]:[
        {link:'Marketplace',region:'page',screen:'marketplace-214020aa'},
        {link:'Starter Web',region:'page',screen:'marketplace-starter-web-5d1fc054'},
        {link:'Releases',region:'page',screen:'marketplace-starter-web-releases-c33766dc'},
      ]);
    } else if (action.via!==undefined) {
      if (!action.promotionReview) {
        assert.ok(action.via.length && action.control?.role==='link',id);
        assert.equal(action.kind,'open',id);
      }
      const destinationPath=action.promotionReview?'/dashboard/teams/product-engineering/apps/field-notes/environments/staging':screens[action.destination]!.url!;
      const team=action.previousDestination && s.scenario==='managed'
        ? destinationPath.split('/marketplace?')[0]! : destinationPath.split('/apps/')[0]!;
      assert.match(team,/^\/dashboard\/teams\/[^/]+$/,id);
      if (!action.promotionReview) {
        const review=action.previousDestination && s.scenario==='managed' && s.page==='review-plan' &&
          action.via[0]?.link==='Marketplace' && action.via[0]?.region==='sidebar' &&
          'screen' in action.via[0] && action.via[0].screen==='managed-app-catalog';
        assert.ok(review || s.url?.startsWith(team+'/') || s.url?.startsWith('/dashboard/operations/provider-'),id);
      }
      const visited=new Set([id,action.destination]);
      for (const step of action.via) {
        const {link,region}=step;
        const screen='screen' in step ? step.screen : step.path;
        assert.ok(!visited.has(screen),id);
        if ('screen' in step) assert.ok(screens[screen]?.url?.startsWith(team+'/'),id);
        else {
          assert.ok(step.route==='app' || step.route==='deployments' || step.route==='environment',id);
          const route=contract.routes[step.route]!.path;
          const slug=action.configurationApp ?? (action.control?.verifiedSource?'studio-web':'field-notes');
          const app=team+'/apps/'+slug;
          const env=destinationPath.split('/environments/')[1]!.split('/')[0]!;
          assert.ok(destinationPath.startsWith(app+'/environments/'),id);
          assert.equal(step.path,route.replace('{teamSlug}','product-engineering')
            .replace('{appSlug}',slug).replace('{environment}',env),id);
        }
        assert.ok(link.trim() && ['sidebar','content'].includes(region),id);
        visited.add(screen);
      }
    }
    if (action.fieldObservation!==undefined && !action.promotionReview) {
      assert.ok(['app-available','candidate-verified'].includes(action.fieldObservation),id);
      const available=action.fieldObservation==='app-available';
      assert.equal(s.url,'/dashboard/teams/product-engineering/apps/'+(available?'workbench':'field-notes/environments/staging'),id);
      assert.equal(s.scenario,available?'spoke':'field-source',id);
      assert.equal(screens[action.destination]?.scenario,available?'field-source':'field-release',id);
      assert.equal(action.control?.name,available?'Staging':'View deployment',id);
      assert.equal(action.via?.length,available?2:1,id);
    }
    if (action.control?.record!==undefined) {
      const [name,target]={
        recoveredUpload:['View build','dashboard-teams-product-engineering-apps-studio-web-environments-staging-deployments-retry-9c1f4c2-c3b8cdf9'],
        monthlyOrder:['Fulfilled','dashboard-teams-harbor-studio-orders-pf-1051-active-6ebf09e7'],
        extendedOrder:['Fulfilled','dashboard-teams-harbor-studio-orders-pf-1059-renewed-1b68a468'],
        fieldListing:['Manage listing',editionLinks.manage.target],
        starterListing:['Manage listing','dashboard-teams-product-engineering-publishing-starter-web-source-draft-619e6e69'],
        deliveryRecord:['View delivery record','dashboard-teams-product-engineering-publishing-field-notes-release-delivery-record-70edd1e7'],
        invitation:['Review invitation','dashboard-invitations-review-9e479b46'],
        purchase:['Fulfilled','dashboard-teams-harbor-studio-orders-pf-1042-purchased-10001358'],
        identity:['Review access request','dashboard-teams-product-engineering-apps-workbench-environments-staging-dependencies-request-5c557770'],
        provider:['View access requests','dashboard-teams-northline-apps-northline-identity-environments-production-dependencies-requests-124a5f38'],
        publishedRelease:['Manage listing','dashboard-teams-fractalsynapse-publishing-published-4b840460'],
        listing:['Manage listing','dashboard-teams-product-engineering-publishing-field-notes-04e05502'],
        applied:['View deployment','dashboard-teams-product-engineering-apps-studio-web-environments-staging-deployments-applied-9c1f4c2-feaba788'],
      }[action.control.record];
      assert.equal(action.kind,'open',id);
      assert.equal(action.control.role,'link',id);
      assert.equal(action.control.name,name,id);
      assert.equal(action.control.region,'content',id);
      assert.equal(action.destination,target,id);
    }
    if (action.control?.verifiedSource!==undefined) {
      assert.equal(action.control.verifiedSource,'9c1f4c2',id);
      assert.equal(action.control.name,'View deployment',id);
      assert.equal(s.scenario,'redeploy-verified',id);
      assert.equal(s.page,'environment',id);
      assert.equal(screens[action.destination]?.url,s.url+'/deployments/redeploy-studio-web-staging',id);
      assert.deepEqual(action.via,[{link:'Deployment history',region:'content',route:'deployments',path:s.url+'/deployments'}],id);
    }
    if (action.control?.pinnedRedeploy!==undefined) {
      assert.equal(action.control.pinnedRedeploy,true,id);
      assert.equal(action.control.name,'View evidence',id);
      assert.equal(action.kind,'open',id);
      assert.equal(s.page,'team-deployments',id);
      assert.equal(s.scenario,'redeploy-verified',id);
      assert.equal(screens[action.destination]?.url,
        '/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/redeploy-studio-web-staging?'+new URLSearchParams({from:s.url!}),id);
    }
    if (action.control?.verifiedRelease!==undefined) {
      assert.equal(action.control.verifiedRelease,'Release ccccccc',id);
      assert.equal(action.control.name,'View deployment',id);
      assert.equal(screens[action.destination]?.scenario,'field-release',id);
      assert.ok(action.via?.length,id);
    }
    if (action.returnToShortlist!==undefined) {
      assert.equal(action.returnToShortlist,true,id);
      assert.equal(action.control?.shortlist,true,id);
      assert.ok(['priorities-search','priorities-complete'].includes(s.scenario!),id);
    }
    if (action.control?.shortlist!==undefined) {
      assert.equal(s.page,'team-proposal-priorities',id);
      assert.equal(action.control.shortlist,true,id);
      assert.equal(action.control.role,'link',id);
      assert.equal(action.control.name,action.label,id);
      assert.equal(screens[action.destination]?.url,s.url?.split('?')[0]+'?proposalId=guided-custom-domains',id);
    }
    if (action.control?.releaseMenu) {
      assert.equal(s.page,'marketplace-release',id);
      assert.equal(action.control.role,'link',id);
      assert.match(action.control.releaseMenu,/^\d+\.\d+\.\d+$/,id);
    }
    if (action.control?.region !== undefined) assert.match(action.control.region,/^[a-z0-9-]+$/,id);
    if (action.control?.intro !== undefined) assert.equal(action.control.intro,true,id);
    if (action.control?.frame || action.expectedState==='feedbackReply' || action.expectedState==='feedbackThread' || action.expectedState==='feedbackList') {
      const thread=action.expectedState==='feedbackThread';
      const reply=action.expectedState==='feedbackReply';
      assert.ok(thread || reply || action.expectedState==='feedbackList',id);
      assert.equal(action.kind,reply?'submit':'open',id);
      const name=thread?'DNS verification status disappears after I reopen Domains':reply?'Send reply':'My feedback';
      assert.deepEqual(action.control,{frame:'feedback',role:'button',name},id);
      assert.ok(s.scenario?.startsWith('report-') && s.url?.endsWith('/domains'),id);
      assert.equal(s.url,screens[action.destination]?.url,id);
      const allowed=thread?['report-question','report-clarification']:reply?['report-replied']:['report-list','report-dock-list'];
      assert.ok(allowed.includes(screens[action.destination]!.scenario!),id);
    } else if (action.expectedState!==undefined) {
      const target=screens[action.destination]!;
      const overview='dashboard-teams-fractalsynapse-c58a1a61';
      if (action.destination===overview) {
        const contexts:Record<string,string>={member:'memberOverview',active:'activeOverview','launch-ready':'launchedOverview'};
        assert.equal(action.expectedState,contexts[s.scenario!] ?? 'teamOverview',id);
      }
      if(action.expectedState==='inviteeDashboard') assert.ok(['expired','review','unavailable'].includes(s.scenario!),id);
      if (action.expectedState==='activeProposals') {
        assert.ok(s.scenario?.startsWith('priorities-') && s.url?.startsWith('/proposals'),id);
        assert.equal(action.kind,'open',id);
        assert.equal(action.label,s.page==='proposal'?'Back to proposals':'Active',id);
        assert.equal(action.control?.name ?? action.label,s.scenario==='priorities-none'?'Clear filters':action.label,id);
      }
      if (action.expectedState==='publicProposals') {
        assert.ok(s.scenario==='public'||s.scenario==='delivered',id);
        assert.equal(s.page,'proposal',id);
        assert.equal(action.control?.name,'Proposals',id);
      }
      if (action.expectedState==='technicalQueue') {
        assert.equal(s.page,'proposal-review',id);
        assert.equal(action.kind,'open',id);
        assert.equal(s.url,target.url+'/review-dns',id);
        assert.deepEqual(action.control,{role:'link',name:'Technical review'},id);
      }
      if(action.expectedState==='remainingPlatforms') {
        assert.ok(['retired','unlisted'].includes(s.scenario!),id);
        assert.equal(s.url,'/marketplace/field-notes',id);
        assert.deepEqual(action.control,{role:'link',name:'Marketplace',region:'header'},id);
      }
      const expected={privateDashboard:'dashboard-private-workspace-d07e59d2',remainingPlatforms:'marketplace-214020aa',technicalQueue:'dashboard-teams-fractalsynapse-support-platfolio-reviews-c1d124f9',publicProposals:'proposals-e9ed4fb3',activeProposals:'proposals-team-credits-draft-8eec0ae3',stagingBuildBlocker:'dashboard-teams-product-engineering-apps-workbench-environments-staging-deployments-example-build-e620aac7',spokeStorefront:'dashboard-teams-workspace-marketplace-integrations-storefront-spoke-2c5b0e5e',pendingRailway:'dashboard-teams-fractalsynapse-connections-integration-readiness-b023426f',includedRegistry:'dashboard-teams-fractalsynapse-connections-registry-ready-0e0e036d',hubConnections:'dashboard-teams-fractalsynapse-connections-cc0fb4c6',spokeConnections:'dashboard-teams-product-engineering-connections-bd106fe5',hubPins:'dashboard-teams-fractalsynapse-marketplace-integrations-storefront-installed-hub-f7a73055',spokePins:'dashboard-teams-workspace-marketplace-integrations-storefront-installed-spoke-b9596394',supportQueue:'dashboard-teams-fractalsynapse-support-platfolio-team-credits-draft-900070de',inviteeDashboard:'dashboard-ee4d911e',hubDashboard:'dashboard-ee4d911e',teamOverview:overview,activeOverview:overview,launchedOverview:overview,memberOverview:overview,catalog:'marketplace-integrations-catalog-021177a6',release:'marketplace-field-notes-releases-0-2-1-70d097eb',home:'home-c14cecec',walkthrough:'walkthrough-16ee1848',published:'marketplace-field-notes-9cb3a33f',unlisted:'marketplace-field-notes-unlisted-124b7099',retired:'marketplace-field-notes-retired-44f385a8'};
      assert.ok(target && expected[action.expectedState]===action.destination,id);
    }
    if (action.ballotStep!==undefined) {
      const [from,to,label]={
        collapse:['compare','collapsed','Collapse shortlist'], expand:['collapsed','compare','Expand shortlist'],
        discard:['changed','compare','Discard draft'],remove:['compare','remove','Remove funded proposal'],
        conflict:['redistribute','changed','Reconfirm existing allocations in a second tab'],
        redistribute:['compare','redistribute','Redistribute credits'],
      }[action.ballotStep];
      assert.equal(s.scenario,'priorities-'+from,id);
      assert.equal(screens[action.destination]?.scenario,'priorities-'+to,id);
      assert.equal(s.url,screens[action.destination]?.url,id);
      assert.equal(action.kind,action.ballotStep==='discard'?'recovery':'open',id);
      assert.equal(action.label,label,id);
      assert.ok(!action.expectedHeading && !action.expectedState && !action.control,id);
    }
    if (action.proposalFilter!==undefined) {
      assert.ok(['accepted','empty'].includes(action.proposalFilter),id);
      assert.ok(['proposals','team-proposals'].includes(s.page) && s.url?.endsWith('/proposals'),id);
      assert.equal(action.kind,'submit',id);
      assert.equal(action.control?.name,'Search',id);
      assert.equal(screens[action.destination]!.url,s.url+(action.proposalFilter==='accepted'?'?state=accepted':'?q=zebra'),id);
    }
    if (action.searchStep !== undefined) {
      const [from,to]={
        open:['hub','search'], empty:['search','search-no-results'],
        unavailable:['search','search-unavailable'], recover:['search-unavailable','search'],
      }[action.searchStep];
      assert.equal(s.scenario,from,id);
      assert.equal(screens[action.destination]?.scenario,to,id);
      assert.equal(action.kind,action.searchStep==='recover'?'recovery':'open',id);
      assert.equal(action.control?.name,action.searchStep==='recover'?'Retry search':
        action.searchStep==='open'?'Search or go to':undefined,id);
      assert.equal(s.url,'/dashboard',id);
      assert.equal(s.url,screens[action.destination]?.url,id);
    }
    if (action.searchTask !== undefined) {
      assert.equal(s.page,'global-search',id);
      const tasks={team:'search-current-team',installation:'search-installation',marketplace:'search-marketplace',close:'public'};
      assert.equal(screens[action.destination]?.scenario,tasks[action.searchTask],id);
      assert.equal(action.kind,'open',id);
    }
    if (action.inspectInstalled !== undefined) {
      assert.equal(action.inspectInstalled,true,id);
      assert.equal(action.expectedState,'spokeStorefront',id);
      assert.equal(s.actions.filter(a=>a.expectedState==='spokePins').length,1,id);
    }
    if (action.inspectConnection !== undefined) {
      const hub = action.inspectConnection === 'railway';
      assert.ok(hub || action.inspectConnection === 'registry',id);
      assert.equal(s.scenario,hub?'access-enable':'access-overview',id);
      assert.equal(action.expectedState,hub?'hubConnections':'spokeConnections',id);
      assert.equal(action.control?.name,'Connections',id);
      assert.equal(s.actions.filter(a=>a.expectedState===(hub?'pendingRailway':'includedRegistry')).length,1,id);
    }
    if (action.inspectPin !== undefined) {
      assert.equal(action.expectedState,'hubPins',id);
      assert.equal(action.kind,'open',id);
      assert.match(s.scenario!,/^store-hub-(railway-(updated|withdrawn)|server-(verified|paused))$/,id);
      assert.equal(action.inspectPin,s.scenario!.split('-')[2]+'-pin',id);
    }
    if (action.restartReplacement!==undefined || s.scenario==='access-mismatch' && action.label==='Replace token') {
      assert.equal(s.scenario,'access-mismatch');
      assert.equal(screens[action.destination]?.scenario,'access-replace');
      assert.equal(s.url,screens[action.destination]?.url);
      assert.equal(action.label,'Replace token');
      assert.equal(action.kind,'recovery');
      assert.equal(action.restartReplacement,true);
      assert.ok(!action.control && !action.expectedState && !action.expectedHeading);
    }
    if (action.reviewRailway!==undefined || screens[action.destination]?.railwayReceipt) {
      const replacement=id==='managed-app-hosting-repair';
      if (!replacement) assert.equal(id,'dashboard-teams-workspace-connections-railway-token-discovery-confirm-122a879a');
      assert.equal(action.reviewRailway,replacement?'replace':'connect');
      assert.equal(action.destination,replacement?'managed-app-hosting-restored':
        'dashboard-teams-workspace-connections-railway-token-discovery-connected-eed969d3');
      assert.equal(screens[action.destination]?.railwayReceipt,action.reviewRailway);
      assert.equal(s.parity?.journey,'credential');
      if (replacement) assert.deepEqual(action.control,{role:'button',name:'Save replacement token'});
      else assert.equal(action.label,'Connect Internal Platfolio');
    }
    if (action.firstAdministrator!==undefined || action.destination==='managed-app-review') {
      assert.equal(id,'managed-app-configure-services');
      assert.equal(action.destination,'managed-app-review');
      assert.equal(action.firstAdministrator,'jordan@example.test');
      assert.deepEqual(action.control,{role:'button',name:'Review deployment'});
    }
    if (action.openSwitcher!==undefined) {
      assert.equal(id,'dashboard-ee4d911e');
      assert.equal(action.destination,'dashboard-workspace-switcher-0ff5f0a5');
      assert.equal(action.openSwitcher,true);
      assert.equal(action.label,'Select team');
      assert.equal(action.kind,'open');
    }
    if (action.workspacePlan!==undefined) {
      const [sources,to,label,kind]={
        railway:[['launch-ready'],'launch-update-review','Review update','open'],
        create:[['launch-configure'],'launch-review','Review launch','submit'],
        update:[['launch-ready','launch-signed-in','launch-access','launch-reconnect'],'launch-update','Review update','open'],
        apply:[['launch-review','launch-placement'],'launch-launched','Approve launch','submit'],
      }[action.workspacePlan] as [string[],string,string,string];
      if (action.workspacePlan==='railway') {
        assert.equal(id,'dashboard-teams-fractalsynapse-spokes-studio-sandbox-debb94b6');
        assert.equal(action.destination,'dashboard-teams-fractalsynapse-spokes-studio-sandbox-integration-update-review-a45a875d');
        assert.deepEqual(action.control,{role:'button',name:label});
      }
      assert.ok(sources.includes(s.scenario!),id);
      assert.equal(screens[action.destination]?.scenario,to,id);
      assert.equal(action.kind,kind,id);
      assert.equal(action.label,label,id);
      assert.equal(action.observeThrough,action.workspacePlan==='apply'?'succeeded':undefined,id);
      assert.ok(!action.expectedHeading && !action.expectedState,id);
    }
    if (action.removalStep!==undefined) {
      const name=action.removalStep==='name';
      assert.ok(name || action.removalStep==='acknowledge');
      const base='review-remove-studio-sandbox';
      assert.equal(s.scenario,name?base+'-confirm':base,id);
      assert.equal(screens[action.destination]?.scenario,base+(name?'-project-name-entered':'-confirm'),id);
      assert.equal(action.label,name?'Enter Studio Sandbox':'Review separate projects and backups',id);
      assert.equal(action.kind,'open');
      assert.equal(s.url,screens[action.destination]?.url);
      assert.deepEqual(Object.keys(action).sort(),['destination','kind','label','removalStep']);
    }
    const workspaceRemoval=action.destination==='dashboard-operations-remove-studio-sandbox-cf1dc0a6';
    if (workspaceRemoval || action.destination==='dashboard-operations-remove-workbench-staging-verified-3dcce4b0' ||
        action.removalScope!==undefined) {
      assert.equal(action.removalScope,workspaceRemoval?'workspace':'staging');
      assert.equal(action.observeThrough,workspaceRemoval?'applying':'succeeded');
      assert.equal(action.expectedHeading,workspaceRemoval?'Removing private workspace':'Staging removed');
      assert.equal(action.label,workspaceRemoval?'Permanently remove Studio Sandbox':'Permanently remove staging');
      assert.ok(workspaceRemoval?['review-remove-studio-sandbox','review-remove-studio-sandbox-confirm',
        'review-remove-studio-sandbox-project-name-entered'].includes(s.scenario!):s.scenario==='review-remove-workbench-staging');
    }
    const checkpointJob='dashboard-operations-checkpoint-workbench-staging-a044b5a1';
    const checkpointBase='dashboard-teams-product-engineering-apps-workbench-environments-staging-lifecycle-checkpoint-';
    if (action.destination===checkpointJob || id===checkpointJob && action.label==='Back to Lifecycle' ||
        action.checkpointStep!==undefined) {
      const request=action.destination===checkpointJob;
      assert.equal(id,request?checkpointBase+'d9fa7edc':checkpointJob);
      assert.equal(action.destination,request?checkpointJob:checkpointBase+'saved-745432fb');
      assert.equal(action.kind,request?'submit':'open');
      assert.equal(action.checkpointStep,request?'request':'verify');
      assert.deepEqual(action.control,{role:request?'button':'link',name:request?'Create checkpoint':'Back to Lifecycle'});
    }
    if (action.authenticatedPublic!==undefined) {
      assert.equal(action.authenticatedPublic,true);
      const proposal=id==='dashboard-create-team-team-credits-draft-06a700bf';
      assert.equal(action.kind,proposal?'submit':'open');
      assert.ok(!action.expectedHeading && !action.expectedState);
      if (proposal) {
        assert.equal(action.destination,'proposals-guided-custom-domains-4fb34af6');
        assert.deepEqual(action.control,{role:'button',name:'Create team'});
        assert.equal(action.label,'Create team');
        assert.ok(!action.revokeMembership);
      } else if (!action.revokeMembership) {
        assert.equal(id,'dashboard-search-marketplace-dd0893f0');
        assert.equal(action.searchTask,'close');
        assert.equal(action.destination,'marketplace-214020aa');
        assert.deepEqual(action.control,{role:'link',name:'Marketplace',menu:'Menu'});
      }
    }
    if (action.revokeMembership!==undefined) {
      assert.equal(action.authenticatedPublic,true);
      assert.equal(id,'dashboard-ee4d911e');
      assert.equal(action.kind,'open');
      assert.equal(action.revokeMembership,'design-studio');
      assert.deepEqual(action.control,{role:'link',name:'Design Studio',region:'content'});
      assert.equal(action.destination,'404-0ae11177');
      assert.equal(screens[action.destination]?.url,'/404');
    }
    if (action.deploymentFilters) {
      const target=screens[action.destination]!;
      assert.equal(s.page,'team-deployments');
      assert.equal(target.scenario,s.scenario);
      assert.equal(target.page,s.page);
      assert.equal(action.kind,'open');
      assert.ok(!action.control && !action.expectedState && !action.expectedHeading);
      const [path,query]=s.url!.split('?');
      const selections={appId:'',environment:'',state:'',...Object.fromEntries(new URLSearchParams(query))};
      assert.ok(Object.keys(action.deploymentFilters).length);
      for (const [name,value] of Object.entries(action.deploymentFilters)) {
        assert.ok(Object.hasOwn(selections,name) && typeof value==='string' && value!==Reflect.get(selections,name));
        Reflect.set(selections,name,value);
      }
      assert.equal(target.url,path+'?'+new URLSearchParams(selections));
    }
    if (action.diskHold!==undefined || id==='app-removal-shared-project-disk-hold' ||
        id==='app-removal-dedicated-project-disk-hold') {
      const shared=action.diskHold==='shared';
      assert.equal(action.diskHold,shared?'shared':'dedicated');
      assert.equal(id,'app-removal-'+action.diskHold+'-project-disk-hold');
      assert.equal(action.label,shared?'Check removal again':'Permanently remove project');
      assert.equal(action.kind,shared?'recovery':'submit');
      assert.equal(action.observeThrough,shared?undefined:'succeeded');
      assert.equal(action.destination,shared?id:'app-removal-dedicated-project-verified');
      assert.equal(action.expectedHeading,shared?'Removal awaiting verification':'Production removed');
      assert.equal(s.url,screens[action.destination]?.url);
    } else if (action.watchBucket!==undefined || s.scenario==='provider-bucket-progress') {
      assert.equal(s.scenario,'provider-bucket-progress');
      assert.equal(s.url,'/dashboard/operations/provider-bucket');
      assert.equal(action.kind,'submit');
      assert.equal(action.watchBucket,true);
      assert.equal(action.observeThrough,'succeeded');
      assert.equal(screens[action.destination]?.scenario,'provider-bucket-observed');
      assert.equal(screens[action.destination]?.url,s.url);
      assert.ok(!action.control && !action.expectedState);
    } else if (s.scenario==='review-refund-pf-1048' && action.kind==='submit') {
      assert.equal(action.observeThrough,'uncertain');
      assert.equal(action.label,'Refund payment');
      assert.deepEqual(action.control,{role:'button',name:'Approve change'});
      assert.equal(screens[action.destination]?.scenario,'job-refund-pf-1048');
    } else if (action.watchRemoval!==undefined || action.observeThrough==='uncertain') {
      assert.equal(s.scenario,'job-remove-studio-sandbox');
      const absent=action.watchRemoval==='absent';
      assert.ok(absent || action.watchRemoval==='unavailable');
      assert.equal(screens[action.destination]?.scenario,s.scenario+(absent?'-verified':'-inventory-unavailable'));
      assert.equal(s.url,screens[action.destination]?.url);
      assert.equal(action.observeThrough,absent?'succeeded':'uncertain');
      assert.equal(action.label,absent?'Verify project removal':'Observe unavailable provider inventory');
      assert.equal(action.kind,'open');
      assert.ok(!action.control && !action.expectedState && !action.expectedHeading);
    } else if (action.watchLifecycle!==undefined) {
      const waiting=action.watchLifecycle==='waiting';
      const resume=s.scenario==='resume-verifying';
      assert.equal(s.scenario,resume?'resume-verifying':waiting?'restore-waiting':'restore-verifying',id);
      assert.equal(action.kind,waiting?'submit':'open');
      assert.equal(action.watchLifecycle,waiting?'waiting':'verifying');
      assert.equal(action.observeThrough,waiting?'verifying':'succeeded');
      assert.equal(action.expectedHeading,resume?'Resume verified':waiting?'Verifying checkpoint restore':'Restore verified');
      assert.equal(screens[action.destination]?.scenario,resume?'resume-verified':waiting?'restore-verifying':'restore-verified');
      assert.equal(s.url,screens[action.destination]?.url);
      assert.ok(!action.control && !action.expectedState);
    } else if (action.watchDeployment!==undefined || action.destination==='managed-app-progress' || action.destination==='managed-app-ready') {
      const watch=action.destination==='managed-app-ready';
      assert.equal(action.watchDeployment,watch?true:undefined,id);
      assert.equal(action.destination,watch?'managed-app-ready':'managed-app-progress',id);
      assert.equal(id,watch?'managed-app-progress':'managed-app-review');
      assert.equal(action.label,watch?'Check deployment status':'Approve and deploy');
      assert.equal(action.observeThrough,watch?'succeeded':'applying');
      assert.equal(action.kind,'open');
      assert.ok(!action.expectedHeading && !action.expectedState && !action.control);
      const job='/dashboard/operations/10000000-0000-4000-a000-000000000001';
      assert.equal(s.url,watch?job:job.replace('/operations/','/changes/')+'?setup=platform');
      assert.equal(screens[action.destination]?.url,job);
    } else if (action.returnAfterRedeploy!==undefined) {
      assert.equal(action.returnAfterRedeploy,true);
      assert.equal(id,'dashboard-teams-product-engineering-deployments-studio-web-staging-09a71f70');
      assert.equal(action.kind,'submit');
      assert.equal(action.observeThrough,'succeeded');
      assert.deepEqual(action.control,{role:'button',name:'Redeploy the current pin'});
      assert.equal(action.destination,'dashboard-teams-product-engineering-deployments-studio-web-staging-verified-aaa9e7c6');
      assert.equal(s.url,screens[action.destination]?.url);
    } else if (s.scenario==='provider-bucket-review' && action.observeThrough==='verifying') {
      assert.equal(s.url,'/dashboard/changes/provider-bucket');
      assert.equal(action.kind,'submit');
      assert.deepEqual(action.control,{role:'button',name:'Attach bucket'});
      assert.equal(screens[action.destination]?.scenario,'provider-bucket-progress');
      assert.equal(screens[action.destination]?.url,'/dashboard/operations/provider-bucket');
      assert.ok(s.actions?.some(a=>a.observeThrough==='succeeded' && screens[a.destination]?.scenario==='provider-bucket-verified'));
    } else if (/^provider-(signin|railway|bucket|oidc|server|import|registry)-review$/.test(s.scenario!) && action.kind==='submit') {
      const task=s.scenario!.split('-')[1];
      assert.equal(s.url,'/dashboard/changes/provider-'+task);
      assert.equal(action.observeThrough,'succeeded');
      assert.equal(screens[action.destination]?.scenario,'provider-'+task+'-verified');
      assert.equal(screens[action.destination]?.url,'/dashboard/operations/provider-'+task);
    } else if (action.observeThrough !== undefined && ['launch-placement','launch-review'].includes(s.scenario!)) {
      assert.equal(s.url,'/dashboard/changes/launch-studio-sandbox',id);
      assert.equal(action.kind,'submit',id);
      assert.deepEqual(action.control,{role:'button',name:'Approve and launch'},id);
      assert.equal(action.observeThrough,'succeeded',id);
      assert.equal(screens[action.destination]?.scenario,'launch-launched',id);
      assert.equal(screens[action.destination]?.url,'/dashboard/operations/launch-studio-sandbox',id);
    } else if (action.observeThrough !== undefined && ['launch-update','launch-update-review'].includes(s.scenario!)) {
      assert.equal(s.url,'/dashboard/changes/update-studio-sandbox',id);
      assert.equal(action.kind,'submit',id);
      assert.deepEqual(action.control,{role:'button',name:'Approve and update'},id);
      assert.equal(action.observeThrough,'succeeded',id);
      assert.equal(screens[action.destination]?.scenario,'launch-updated',id);
      assert.equal(screens[action.destination]?.url,'/dashboard/operations/update-studio-sandbox',id);
    } else if (['service-backup','service-rollback','service-restore'].includes(s.scenario!) && action.label==='Verify') {
      const [job,button,heading]=s.scenario==='service-backup'?['backed-up','Create backup','Checkpoint verified']:
        s.scenario==='service-rollback'?['rolled-back','Roll back images','Image rollback verified']:
        ['restored','Approve checkpoint restore','Restore verified'];
      assert.equal(action.kind,'submit');
      assert.equal(s.url,'/dashboard/changes/worker-'+(job==='backed-up'?'backup':job));
      assert.equal(screens[action.destination]?.url,'/dashboard/operations/worker-'+job);
      assert.equal(action.observeThrough,'succeeded');
      assert.equal(action.expectedHeading,heading);
      assert.deepEqual(action.control,{role:'button',name:button});
    } else if (action.agentStep!==undefined) {
      const root='mcp-redeploy-studio-web-staging';
      const review='review-'+root,job='job-'+root;
      const [from,to,label,kind,stage]={
        approve:[review,review+'-approved','Record approval without applying','submit'],
        apply:[review+'-approved',job,'Apply approved staging redeploy','open','applying'],
        probe:[job,job+'-verifying','Wait for Railway read-back','open','verifying'],
        timeout:[job+'-verifying',job+'-blocked','Observe readiness timeout','open','failed'],
        healthy:[s.scenario===job+'-retry'?job+'-retry':job+'-verifying',job+'-verified','Verify staging readiness','open','succeeded'],
        resume:[job+'-blocked',job+'-retry','Retry readiness check','recovery'],
      }[action.agentStep];
      assert.deepEqual([s.scenario,screens[action.destination]?.scenario,action.label,action.kind,action.observeThrough],
        [from,to,label,kind,stage],id);
      assert.ok(!action.control && !action.expectedHeading && !action.expectedState && !action.agentApply);
    } else if (action.observeThrough!==undefined && s.scenario==='service-replace') {
      assert.equal(s.url,'/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies?binding=access&replace=1');
      assert.equal(screens[action.destination]?.url,s.url.replace('&replace=1',''));
      assert.equal(screens[action.destination]?.scenario,'service-successor');
      assert.equal(action.observeThrough,'succeeded');
      assert.equal(action.kind,'submit');
      assert.deepEqual(action.control,{role:'button',name:'Review identity replacement'});
    } else if (action.observeThrough!==undefined && s.scenario==='service-approved') {
      assert.equal(s.url,'/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies?binding=access');
      assert.equal(screens[action.destination]?.url,s.url);
      assert.equal(screens[action.destination]?.scenario,'service-bound');
      assert.equal(action.observeThrough,'succeeded');
      assert.equal(action.kind,'submit');
      assert.deepEqual(action.control,{role:'button',name:'Review and connect'});
    } else if (action.observeThrough!==undefined && s.scenario==='stop-workloads') {
      assert.equal(s.url,'/dashboard/changes/stop-workbench-staging');
      assert.equal(screens[action.destination]?.scenario,'stop-verified');
      assert.equal(action.observeThrough,'succeeded');
      assert.equal(action.kind,'submit');
      assert.deepEqual(action.control,{role:'button',name:'Stop workloads and keep data'});
    } else if (action.observeThrough !== undefined && id==='managed-app-provider-review') {
      assert.equal(s.scenario,'managed');
      assert.equal(s.url,'/dashboard/changes/managed-provide?setup=platform');
      assert.equal(action.destination,'managed-app-provider-ready');
      assert.equal(screens[action.destination]?.url,'/dashboard/operations/managed-provide');
      assert.deepEqual(action.control,{role:'button',name:'Approve and deploy'});
      assert.equal(action.observeThrough,'succeeded');
      assert.equal(action.expectedHeading,'Deployment verified');
    } else if (action.observeThrough==='failed' || action.destination==='managed-app-rotation-retry') {
      assert.equal(id,'managed-app-rotation-review');
      assert.equal(action.kind,'submit');
      assert.equal(action.observeThrough,'failed');
      assert.equal(action.destination,'managed-app-rotation-retry');
      assert.equal(screens[action.destination]?.url,'/dashboard/operations/managed-renew');
      assert.deepEqual(action.control,{role:'button',name:'Approve credential renewal'});
      assert.equal(action.expectedHeading,'App deployment');
    } else if (action.observeThrough !== undefined && s.scenario==='managed') {
      const retry=id==='managed-app-rotation-retry';
      const resize=id==='managed-app-resize-review';
      assert.ok(retry || resize || id==='managed-app-rotation-review',id);
      const plan=resize?'managed-resize':'managed-renew';
      assert.equal(s.url,retry?'/dashboard/operations/managed-renew':
        '/dashboard/changes/'+plan+(resize?'':'?setup=renewal'));
      assert.equal(action.kind,'open');
      assert.equal(action.destination,resize?'managed-app-resize-verified':'managed-app-rotation-verified');
      assert.equal(screens[action.destination]?.url,'/dashboard/operations/'+plan);
      assert.equal(action.control?.name ?? action.label,retry?'Retry cold redeploy':resize?'Approve memory change':'Approve credential renewal');
      assert.equal(action.observeThrough,'succeeded');
      assert.equal(action.expectedHeading,'Cold redeploy verified');
    } else if (action.observeThrough !== undefined) {
      const target = screens[action.destination]!;
      assert.equal(action.kind,'submit',id);
      assert.equal(s.page,'review-plan',id);
      assert.match(s.url!,/^\/dashboard\/changes\/[^/?]+$/,id);
      assert.equal(target.url,s.url!.replace('/changes/','/operations/'),id);
      if (action.observeThrough==='waiting') {
        assert.ok(s.scenario==='review-prepare-studio-web-review-ci' || s.scenario==='review-publish-field-notes-020',id);
        assert.deepEqual(action.control,{role:'button',name:s.scenario==='review-prepare-studio-web-review-ci'?
          'Approve and create project':'Approve and publish'});
      } else assert.ok(['applying','verifying','succeeded'].includes(action.observeThrough),id);
      if (s.scenario==='cold-redeploy') {
        assert.equal(target.scenario,'cold-redeploy-verifying',id);
        assert.equal(action.observeThrough,'verifying',id);
      } else {
        const seed=decisionScenarios[target.scenario as keyof typeof decisionScenarios];
        assert.equal(seed?.id,s.url!.split('/').at(-1),id);
        assert.equal(seed?.phase,action.observeThrough,id);
      }
    }
    if (action.agentApply!==undefined || action.label==='Approve redeploy' && s.scenario==='review-mcp-redeploy-studio-web-staging') {
      assert.equal(s.scenario,'review-mcp-redeploy-studio-web-staging');
      assert.equal(action.agentApply,true);
      assert.equal(action.label,'Approve redeploy');
      assert.equal(action.observeThrough,'applying');
      assert.equal(screens[action.destination]?.scenario,'job-mcp-redeploy-studio-web-staging');
      assert.equal(action.expectedHeading,screens[action.destination]?.title);
    }
    if (action.progressEvent==='rollback-verified') {
      assert.equal(s.scenario,'rollback-verifying');
      assert.equal(action.destination,'rollback-verified');
      assert.equal(s.url,screens[action.destination]?.url);
      assert.equal(action.control?.name,'Refresh status');
      assert.equal(action.expectedHeading,'Image rollback verified');
    } else if (action.progressEvent !== undefined) {
      const [before,after]={uncertain:['applying','uncertain'],applying:['queued','applying'],verifying:['applying','verifying'],succeeded:['verifying','verified']}[action.progressEvent];
      assert.equal(s.scenario,'promotion-'+before,id);
      assert.equal(screens[action.destination]?.scenario,'promotion-'+after,id);
      assert.equal(s.url,screens[action.destination]?.url,id);
      assert.equal(action.control?.name,'Refresh progress',id);
      assert.equal(action.control?.role,'link',id);
      assert.equal(action.kind,'open',id);
      assert.equal(action.expectedHeading,action.progressEvent==='succeeded'?'Production promotion verified':undefined,id);
      assert.equal(action.expectedState,undefined,id);
    }
    if (action.findWorkbench!==undefined) {
      assert.equal(id,'dashboard-private-workspace-d07e59d2');
      assert.equal(action.findWorkbench,'fractalsynapse');
      assert.equal(screens[action.destination]?.url,'/dashboard/teams/fractalsynapse/apps/workbench/environments/production');
      assert.equal(screens[action.destination]?.scenario,'spoke');
      assert.deepEqual(action.control,{role:'link',name:'Production',region:'content'});
    }
    if (action.vaultStep!==undefined) {
      const first=action.vaultStep==='initialize';
      assert.ok(first || action.vaultStep==='unlock');
      assert.equal(s.scenario,first?'setup-vault':'setup-recovery');
      assert.equal(screens[action.destination]?.scenario,first?'setup-recovery':'setup-services');
      assert.equal(action.kind,'submit');
      assert.deepEqual(action.control,{role:'button',name:first?'Initialize vault':'Verify secret storage'});
    }
    if (action.ownerEntry!==undefined) {
      const first=action.ownerEntry==='required';
      assert.ok(first || action.ownerEntry==='bootstrap');
      assert.equal(s.url,first?'/identity/update-password?step=required':'/setup/server-owner');
      assert.equal(s.scenario,first?'identity-owner':'setup-mail');
      assert.equal(action.destination,'dashboard-setup-7a5facda');
      assert.equal(action.expectedHeading,'Set up email');
      assert.deepEqual(action.control,{role:'button',name:first?'Save new password':'Set password'});
    }
    if (action.replaceRelay!==undefined) {
      assert.equal(id,'dashboard-administration-mail-edit-480634fd');
      assert.equal(action.replaceRelay,true);
      assert.equal(action.kind,'submit');
      assert.equal(action.destination,'dashboard-administration-mail-saved-15268d68');
      assert.deepEqual(action.control,{role:'button',name:'Verify and save relay'});
    }
    if (action.verifyRelay!==undefined) {
      assert.equal(action.verifyRelay,true);
      assert.equal(s.scenario,'setup-mail');
      assert.equal(action.kind,'submit');
      assert.equal(screens[action.destination]?.scenario,'setup-vault');
      assert.equal(action.expectedHeading,'Prepare secret storage');
      assert.deepEqual(action.control,{role:'button',name:'Verify and save relay'});
    }
    if (action.label==='Verify registry connection') {
      assert.equal(s.scenario,'access-upstream-new');
      assert.equal(screens[action.destination]?.scenario,'access-upstream');
      assert.equal(action.kind,'submit');
      assert.deepEqual(action.control,{role:'button',name:action.label});
    }
    if (action.repositoryConflict!==undefined) {
      assert.equal(action.repositoryConflict,true);
      assert.equal(s.scenario,'app-organization');
      assert.equal(screens[action.destination]?.scenario,'app-taken');
      assert.equal(screens[action.destination]?.url,s.url);
      assert.equal(action.kind,'submit');
      assert.deepEqual(action.control,{role:'button',name:'Review repository creation',region:'content'});
    }
    if (action.uploadChoice!==undefined) {
      assert.equal(s.scenario,'app-github');
      assert.equal(action.destination,uploadTargets[action.uploadChoice]);
      assert.equal(screens[action.destination]?.scenario,action.uploadChoice==='defaults'?'app-upload-defaults':'app-upload');
      assert.equal(action.kind,'open');
      assert.deepEqual(action.control,{role:'link',name:'Upload a file',region:'content'});
    }
    if (action.grantLoss!==undefined) {
      if (action.grantLoss==='build') {
        assert.equal(id,blockedBuild);
        assert.equal(screens[action.destination]?.scenario,'access-github-blocker');
        assert.equal(action.kind,'open');
        assert.deepEqual(action.control,{role:'link',name:'Review GitHub connection',region:'content'});
      } else {
        assert.ok(['github','offline'].includes(action.grantLoss));
        assert.equal(s.scenario,'access-spoke');
        assert.equal(screens[action.destination]?.scenario,'access-'+action.grantLoss);
        assert.equal(action.kind,'open');
        assert.deepEqual(action.control,{role:'link',name:action.grantLoss==='github'?'Review GitHub access':'Open marketplace connection',region:'content'});
      }
    }
    if (action.importExpired!==undefined) {
      assert.equal(action.importExpired,true);
      assert.equal(s.scenario,'app-choose');
      assert.equal(screens[action.destination]?.scenario,'app-github-required');
      assert.equal(action.kind,'open');
      assert.deepEqual(action.control,{role:'link',name:'Import Docker Compose',region:'content'});
    }
    if (action.orderEvent!==undefined) {
      const [start,end]=orderEvents[action.orderEvent];
      assert.equal(s.scenario,'commerce-orders-pf-'+start);
      assert.equal(screens[action.destination]?.scenario,'commerce-orders-pf-'+end);
      assert.equal(screens[action.destination]?.url,s.url);
      assert.equal(action.kind,'submit');
      assert.deepEqual(action.control,{role:'button',name:'Check payment status',region:'content'});
    }
    if (action.publisherMail!==undefined) {
      const {scenario,label}=publisherMail[action.publisherMail];
      assert.equal(s.scenario,action.publisherMail==='issuer' || action.publisherMail==='personal'?'admin-federation-ready':action.publisherMail==='directory'?'service-discover':action.publisherMail==='connections'?'access-spoke':'edition-list');
      assert.equal(screens[action.destination]?.scenario,scenario);
      assert.equal(screens[action.destination]?.url,hubPath(action.publisherMail));
      assert.deepEqual(action,{label,kind:'open',destination:action.destination,publisherMail:action.publisherMail,control:{role:'link',name:label}});
    }
    if (action.domainVisit!==undefined) {
      assert.ok(['overview','records'].includes(action.domainVisit));
      assert.equal(id,domainVisits.source);
      assert.equal(action.destination,domainVisits[action.domainVisit][0]);
      assert.equal(action.kind,'open');
      assert.deepEqual(action.control,{role:'link',name:'Domains',region:'content'});
    }
    if (action.editionLink!==undefined) {
      const entry=editionLinks[action.editionLink];
      assert.equal(id,entry.source);
      assert.equal(action.destination,entry.target);
      assert.equal(action.kind,'open');
      assert.deepEqual(action.control,{role:'link',name:entry.name,region:'content',...(action.editionLink==='manage'?{record:'fieldListing'}:{})});
    }
    if (action.editionDraft!==undefined) {
      const grant=action.editionDraft==='grant';
      assert.ok(['grant','release','upload'].includes(action.editionDraft));
      assert.equal(s.scenario,grant?'edition-coverage':'edition-deployment');
      const target=screens[action.destination]!;
      assert.equal(target.scenario,'edition-'+action.editionDraft);
      assert.equal(target.url,s.url);
      assert.deepEqual(action.control,{role:'button',name:grant?'Review coverage grant':'Review exact release',region:'content'});
      assert.equal(action.kind,'open');
    }
    if (action.packageDraft!==undefined) {
      assert.equal(s.scenario,'edition-package-submit');
      assert.ok(['verify','validated','rejected'].includes(action.packageDraft));
      const target=screens[action.destination]!;
      assert.equal(target.scenario,'edition-package-'+action.packageDraft);
      assert.equal(target.url,s.url);
      assert.deepEqual(action.control,{role:'button',name:'Submit for review',region:'content'});
      assert.equal(action.kind,action.packageDraft==='rejected'?'submit':'open');
    }
    if (action.composeDraft!==undefined) {
      assert.equal(s.scenario,'app-github');
      assert.ok(['tag','detected','invalid'].includes(action.composeDraft));
      const target=screens[action.destination]!;
      assert.equal(target.scenario,'app-'+action.composeDraft);
      assert.equal(target.url,s.url);
      assert.deepEqual(action.control,{role:'button',name:'Inspect Compose'});
      assert.equal(action.kind,action.composeDraft==='invalid'?'submit':'open');
    }
    if (action.settingReview!==undefined) {
      const label=action.settingReview==='label';
      assert.ok(label || action.settingReview==='registration');
      assert.equal(s.scenario,label?'app-edit-label':'app-access');
      assert.equal(screens[action.destination]?.scenario,label?'app-changed':'app-public');
      assert.equal(action.kind,'submit');
      assert.deepEqual(action.control,{role:'button',name:label?'Review change':'Review public registration'});
    }
    if (action.settingStep!==undefined) {
      const [query,target,name]={
        header:['?view=app-settings','?view=app-settings&edit=display','Edit header label'],
        'variable-editor':['','?variable=UI_BRAND','Edit UI_BRAND'],
        'secret-editor':['','?secret=SESSION_KEY','Replace SESSION_KEY'],
        'save-brand':['?variable=UI_BRAND','?saved=variable&savedName=UI_BRAND','Save variable'],
        'rotate-key':['?secret=SESSION_KEY','?secretSaved=SESSION_KEY','Replace secret'],
      }[action.settingStep];
      const address='/dashboard/teams/product-engineering/apps/'+(action.settingStep==='header'?'studio-web':'workbench')+'/environments/staging/configuration';
      assert.equal(s.url,address+query);
      assert.equal(screens[action.destination]?.url,address+target);
      assert.deepEqual(action.control,{role:query && action.settingStep!=='header'?'button':'link',name});
    }
    if (action.exactLink!==undefined) {
      assert.equal(action.exactLink,true);
      assert.equal(action.kind,'open');
      assert.equal(action.control?.role,'link');
      assert.ok(action.control.name && s.url && screens[action.destination]?.url && s.url!==screens[action.destination]?.url);
      assert.deepEqual(Object.keys(action).sort(),['control','destination','exactLink','kind','label']);
    }
    if (action.retainedStep) {
      const step=action.retainedStep;
      assert.equal(s.url,'/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle');
      assert.equal(s.scenario,step==='stop'?'recovery':step==='summary'?'stop-verified':'resume-workloads');
      assert.equal(screens[action.destination]?.scenario,step==='stop'?'stop-workloads':'resume-workloads');
      assert.equal(screens[action.destination]?.url,step==='summary'?s.url:'/dashboard/changes/'+step+'-workbench-staging');
      assert.equal(action.kind,step==='summary'?'open':'submit');
      assert.deepEqual(action.control,step==='summary'?{role:'link',name:'Lifecycle'}:
        {role:'button',name:step==='stop'?'Review stop with data retained':'Review resume'});
    }
    if (action.setupChoice!==undefined) {
      const choice=action.setupChoice;
      assert.ok(['connect','retry','defer','outage'].includes(choice));
      assert.equal(s.scenario,choice==='retry'?'setup-retry':'setup-services');
      assert.equal(action.kind,'submit');
      assert.equal(screens[action.destination]?.scenario,choice==='outage'?'setup-retry':choice==='defer'?'setup-ready':'setup-connected');
      assert.deepEqual(action.control,{role:'button',name:choice==='retry'?'Retry marketplace connection':'Finish setup'});
      assert.equal(s.url,'/dashboard/setup');
      assert.equal(s.url,screens[action.destination]?.url);
    }
    if (action.integrationOwner!==undefined || ['Choose destination','View approved scopes'].includes(action.label)) {
      assert.equal(action.integrationOwner,true);
      const official=id==='marketplace-integrations-github-official-ba831c7a';
      assert.equal(action.label,official?'View approved scopes':'Choose destination');
      assert.deepEqual(action.control,{role:'link',name:'Choose destination'});
      const provider=s.url?.split('/')[2];
      assert.match(provider??'',/^(cloudflare|codex|server|github|railway)$/);
      assert.equal(s.scenario,official?'store-public-github-official':'store-public-'+provider+'-public');
      const target=screens[action.destination];
      assert.equal(target?.url,s.url+'?choose=1');
      const role=provider==='github'||provider==='railway'?'hub':'spoke';
      assert.equal(target?.scenario,'store-'+role+'-'+provider+'-choose');
    }
    if (action.hubRelease==='starter-web/0.1.0' || (action.label==='Deploy' && action.destination==='marketplace-starter-web-releases-0-1-0-deploy-f6c59171')) {
      assert.ok(['marketplace-starter-web-releases-0-1-0-0e07c9e2','marketplace-starter-web-releases-c33766dc'].includes(id));
      assert.equal(s.scenario,'public');
      assert.equal(action.hubRelease,'starter-web/0.1.0');
      assert.equal(action.kind,'open');
      assert.equal(action.label,'Deploy');
      assert.deepEqual(action.control,{role:'link',name:'Deploy'});
      assert.equal(screens[action.destination]?.url,'/marketplace/starter-web/releases/0.1.0/deploy');
    }
    if (action.initialInbox!==undefined) {
      const empty=action.initialInbox==='empty';
      assert.ok(empty || action.initialInbox==='failed-build');
      assert.equal(id,empty?'dashboard-teams-fractalsynapse-c58a1a61':'dashboard-teams-product-engineering-apps-workbench-9c521e1f');
      assert.equal(s.scenario,empty?'hub':'spoke');
      assert.equal(screens[action.destination]?.scenario,empty?'caught-up':'spoke-inbox');
      assert.equal(screens[action.destination]?.url,'/dashboard/notifications');
      assert.equal(action.kind,'open');
      assert.deepEqual(action.control,{role:'link',name:'Notifications',region:'header'});
    }
    if (action.inboxEvent!==undefined) {
      assert.equal(id,'dashboard-notifications-hub-a37fefb7');
      assert.equal(action.inboxEvent,'release_published');
      assert.equal(screens[action.destination]?.scenario,'unread-marketplace');
      assert.equal(screens[action.destination]?.url,'/dashboard/notifications?view=unread&event=release_published');
      assert.deepEqual(action.control,{role:'link',name:'Unread',navigation:'Read status'});
    }
    if (action.dependencyVisit!==undefined) {
      const {source,destination,label}=dependencyVisits[action.dependencyVisit];
      assert.equal(id,source);
      assert.equal(action.destination,destination);
      assert.equal(action.label,label);
      assert.equal(action.kind,'open');
      assert.deepEqual(action.control,['verified','recheck'].includes(action.dependencyVisit)?undefined:{role:'link',name:label,region:'content'});
    }
    if (action.resumeObservation!==undefined) {
      const blocked=action.resumeObservation==='identity-down';
      assert.ok(blocked || action.resumeObservation==='sign-in-failed');
      assert.equal(s.scenario,blocked?'resume-workloads':'resume-verifying');
      assert.equal(screens[action.destination]?.scenario,blocked?'resume-blocked':'resume-sign-in');
      assert.equal(s.url,'/dashboard/'+(blocked?'changes':'operations')+'/resume-workbench-staging');
      assert.equal(screens[action.destination]?.url,s.url);
      assert.equal(action.kind,'open');
      assert.deepEqual(Object.keys(action).sort(),['destination','kind','label','resumeObservation']);
    }
    if (action.receiptCopy!==undefined) {
      const [from,to]=transfers[action.receiptCopy];
      assert.equal(s.url,receiptPath(action.receiptCopy));
      assert.equal(s.scenario,from);
      assert.equal(action.kind,'submit');
      assert.deepEqual(action.control,{role:'button',name:action.receiptCopy==='recovered'?'Retry registry copy':'Sync to spoke registry'});
      assert.equal(screens[action.destination]?.url,receiptPath(action.receiptCopy));
      assert.equal(screens[action.destination]?.scenario,to);
    }
    if (action.composeDeployment!==undefined) {
      assert.equal(id,'dashboard-teams-product-engineering-apps-field-notes-environments-staging-ad53d8a8');
      assert.equal(action.composeDeployment,true);
      assert.equal(action.kind,'open');
      assert.equal(screens[action.destination]?.scenario,'app-deployed');
      assert.deepEqual(action.control,{role:'link',name:'Deployment history',region:'content'});
    }
    if (action.receiptEvent!==undefined) {
      const {label,path,scenario}=receiptEvents[action.receiptEvent];
      assert.equal(id,buyerSource(action.receiptEvent));
      assert.equal(action.kind,'open');
      assert.equal(action.label,label);
      assert.deepEqual(action.control,{role:'link',name:label});
      assert.equal(screens[action.destination]?.url,path);
      assert.equal(screens[action.destination]?.scenario,scenario);
    }
    if (action.workbenchEntry!==undefined) {
      const kind=action.workbenchEntry;
      assert.equal(s.scenario,workbenchEntries[kind].source);
      assert.equal(screens[action.destination]?.scenario,'enroll-'+kind);
      assert.equal(screens[action.destination]?.gateway,workbenchGateway);
      assert.equal(screens[action.destination]?.url,'/external/workbench?enroll='+kind);
      assert.equal(action.kind,kind==='invitation'?'submit':'open');
      assert.equal(action.label,workbenchEntries[kind].label);
    }
    checkNotifications(id,s,action);
    if (action.recoveryAlert) {
      const [label,path,scenario]=recoveryAlerts[action.recoveryAlert];
      assert.equal(id,alertSource(action.recoveryAlert));
      assert.equal(action.label,label);
      assert.deepEqual(action.control,{role:'link',name:label});
      assert.equal(screens[action.destination]?.url,path);
      assert.equal(screens[action.destination]?.scenario,scenario);
    }
    if (action.healthEvent !== undefined) {
      const path='/dashboard/teams/product-engineering/apps/workbench';
      assert.ok(['endpoint-down','health-overdue'].includes(action.healthEvent),id);
      assert.equal(s.scenario,'spoke',id);
      assert.ok(s.url===path || s.url===path+'/environments/production/deployments',id);
      assert.equal(screens[action.destination]?.url,path+'/environments/production',id);
      assert.equal(screens[action.destination]?.scenario,action.healthEvent,id);
      assert.equal(action.kind,'open',id);
    }
    if (action.publisherEvent==='checkout-paused') {
      assert.equal(id,'marketplace-field-notes-9cb3a33f');
      assert.equal(action.kind,'open');
      assert.equal(action.destination,'marketplace-field-notes-releases-0-2-1-checkout-paused-f083773c');
      assert.deepEqual(action.control,{role:'link',name:'0.2.1'});
    } else if (action.publisherEvent !== undefined) {
      assert.ok(['retired','unlisted'].includes(action.publisherEvent) && s.url==='/marketplace',id);
      assert.equal(screens[action.destination]?.scenario,action.publisherEvent,id);
      assert.equal(screens[action.destination]?.url,'/marketplace/field-notes',id);
    }
    if (action.control?.navigation !== undefined) assert.match(action.control.navigation,/^[a-zA-Z0-9 -]+$/,id);
    if (action.control?.menu !== undefined) assert.match(action.control.menu,/^(?:Switch team, current team )?[a-zA-Z0-9 -]+$/,id);
    if (action.expectedHeading !== undefined) assert.ok(action.expectedHeading.trim(),id);
    const edge=JSON.stringify([action.label,action.destination]);
    assert.ok(!edges.has(edge),'Duplicate transition '+id+' '+edge);
    edges.add(edge);
    has(screens,action.destination);
  }
  for (const [variant,reference] of Object.entries(s.references)) {
    assert.match(variant,/^(desktop|compact)-(light|dark)$/);
    if (!reference.startsWith('composed/')) asset(reference);
    else assert.ok(existsSync(resolve(root,'design/reference/composed',id+'-'+variant+'.webp')),'Missing historical capture '+id+' '+variant);
    variants++;
  }
  const original = historical.screens[id];
  if (original) for (const [key,value] of Object.entries(original)) assert.equal(s.references[key],value,id);
  if (s.review==='reviewed') {
    assert.ok(s.visualReview?.finding.trim(),id);
    const basis = s.visualReview!.basis;
    const reference = s.references['desktop-light'];
    if (reference) assert.equal(basis,reference.startsWith('composed/')?'composed':'original',id);
    else assert.ok(['template','prototype','workflow'].includes(basis),id);
  }
  assert.equal(s.implementation,'interactive','Missing HTML preview for '+id);
  assert.ok(s.scenario && s.url?.startsWith('/') && !s.url.startsWith('//'),id);
  has(scenarios,s.scenario);
  if (s.scenario.startsWith('identity-')) {
    const url = new URL(s.url!,'http://localhost');
    const step = url.searchParams.get('step')!;
    const example = identityExample(step,url.pathname);
    assert.ok(example,id);
    const template = templates[url.pathname as keyof typeof templates];
    assert.equal(identities[s.page]?.template,template+'.ftl',id);
    assert.ok(!readDesign('fixtures/identity/'+step+'.html').includes('<script'),id);
    continue;
  }
  if (s.scenario==='identity') {
    const template = templates[s.url! as keyof typeof templates];
    assert.equal(identities[s.page]?.template,template+'.ftl',id);
    assert.ok(!readDesign('fixtures/identity/'+initialIdentity[s.url! as keyof typeof initialIdentity]+'.html').includes('<script'),id);
    continue;
  }
  const host = applicationHost(s);
  assert.equal(Boolean(host), Boolean(s.gateway), 'Invalid companion gateway for '+id);
  if (host) assert.equal(s.gateway,host==='enroll'
    ? '/dashboard/teams/product-engineering/apps/workbench/environments/staging'
    : '/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains',id);
  const route = routes.find(r=>r.pattern.test(s.gateway ?? s.url!.split('?')[0]!));
  assert.ok(route,id+' '+s.url);
  if (Object.hasOwn(decisionScenarios,s.scenario)) {
    const seed = decisionScenarios[s.scenario as keyof typeof decisionScenarios];
    assert.equal(s.state,seed.phase,id);
    assert.equal(s.url,(s.page==='operation'?'/dashboard/operations/':'/dashboard/changes/')+seed.id,id);
    assert.ok(s.actions?.length && s.evidence?.length,id);
  }
  const local = resolve(root,'design/nav/src/pages',relative(web,route.file));
  const adapter = host;
  const source = adapter ? resolve(root,'design/nav/src/review/'+adapter+'.astro') : local;
  const sources = host ? [source,local] : [source];
  for (const dep of new Set(sources.flatMap(file=>[...dependencies(file)]))) if (dep.startsWith(ui+'/')) (impact[relative(root,dep)] ??= []).push(id);
}
for (const [step,entry] of Object.entries(identityStudies)) {
  assert.ok(Object.values(screens).some(s=>s.url===entry.path+'?step='+step),'Missing identity study '+step);
}
assert.deepEqual(pageDifferences(), [], 'Product page trees differ');
const allPages = readdirSync(web,{recursive:true,encoding:'utf8'}).filter(p=>p.endsWith('.astro'));
const views = new Set(Object.values(pages).flatMap(p=>p.views ?? []));
assert.deepEqual([...views].sort(),[...allPages].sort(),'Every web page must be mapped in design/index.yaml');
for (const page of allPages) dependencies(resolve(web,page));
const routesWithoutAdapter = allPages.filter(page=>!routes.some(r=>r.file===resolve(web,page)));
assert.deepEqual(routesWithoutAdapter,[],'Every production Astro page needs a viewer adapter');
const byWorkflow = Object.fromEntries(order.map(id=>{
  const {screens:keys}=workflows[id]!;
  return [id,{interactive:keys.filter(key=>!!screens[key]!.scenario),reference:keys.filter(key=>!screens[key]!.scenario)}];
}));
const members = new Set(order.flatMap(id=>workflows[id]!.screens));
const independent = Object.keys(screens).filter(id=>!members.has(id));
assert.deepEqual(independent,[],'Assign every screen to a workflow');
const reports = Object.fromEntries(Object.entries(impact).map(([component,affected])=>[component,{
  affected, controls:coverage.interactive!.filter(id=>!affected.includes(id)).slice(0,2),
}]));
mkdirSync(output,{recursive:true});
writeFileSync(output+'/comparisons.md',comparisons.join('\n'));
writeFileSync(output+'/impact.json',JSON.stringify(reports,null,2));
writeFileSync(output+'/coverage.json',JSON.stringify({coverage,byPage,byWorkflow,byOperation,byTool,independent,variants,allPages,adapters,routesWithoutAdapter},null,2));
console.log(order.length,'workflows,',Object.keys(screens).length,'screens,',independent.length,'independent,',variants,'variants,',coverage.interactive!.length,'interactive,',allPages.length,'production pages,',Object.keys(byOperation).length,'HTTP operations,',Object.keys(byTool).length,'MCP tools');

function checkDock(id:string,s:Screen,action:NonNullable<Screen['actions']>[number]) {
  if (action.dockCondition!==undefined) {
    const label=dockConditions[action.dockCondition];
    assert.ok(label,id);
    assert.equal(s.scenario,'domains-before',id);
    assert.equal(screens[action.destination]?.scenario,'report-'+action.dockCondition,id);
    assert.equal(screens[action.destination]?.url,s.url,id);
    assert.deepEqual(action,{label,destination:action.destination,kind:'open',dockCondition:action.dockCondition,control:{role:'button',name:'Feedback'}},id);
  }
  if (action.creditIntent==='stale') {
    assert.equal(s.scenario,'report-clarification');
    assert.equal(screens[action.destination]?.scenario,'report-changed');
    assert.equal(screens[action.destination]?.url,s.url);
    assert.deepEqual(action,{label:'Request three credits before the review becomes stale',destination:action.destination,
      kind:'submit',creditIntent:'stale'});
  } else if (action.creditIntent!==undefined) {
    const creditIntent=action.creditIntent;
    assert.ok(['click','enter'].includes(creditIntent));
    assert.equal(s.scenario,'report-allocate',id);
    assert.equal(screens[action.destination]?.scenario,creditIntent==='click'?'report-reserve':'report-dock-reserve',id);
    assert.equal(screens[action.destination]?.url,s.url,id);
    assert.deepEqual(action,{label:'Request a three-credit review by '+creditIntent,destination:action.destination,kind:'submit',creditIntent},id);
  }
  if (action.creditDraft!==undefined) {
    const [from,to,label]=creditDrafts[action.creditDraft];
    assert.equal(s.scenario,from,id);
    assert.equal(screens[action.destination]?.scenario,to,id);
    assert.equal(screens[action.destination]?.url,s.url,id);
    assert.deepEqual(action,{label,destination:action.destination,kind:'open',creditDraft:action.creditDraft},id);
  }
  if (action.cancelOnboarding!==undefined) {
    assert.equal(id,'dashboard-teams-fractalsynapse-seller-not-connected-f722934f');
    assert.deepEqual(action,{label:'Open Stripe onboarding and cancel before connecting',kind:'submit',
      destination:'dashboard-teams-fractalsynapse-seller-connect-c977e3c3',cancelOnboarding:true,
      control:{role:'button',name:'Continue to Stripe'}});
  }
  if (action.dockEntry!==undefined) {
    const [from,to,label,name]=dockEntries[action.dockEntry];
    assert.equal(s.scenario,from,id);
    assert.equal(screens[action.destination]?.scenario,to,id);
    assert.equal(screens[action.destination]?.url,s.url,id);
    assert.deepEqual(action,{label,destination:action.destination,kind:'open',dockEntry:action.dockEntry,control:{role:'button',name}},id);
  }
  if (action.dockStep!==undefined) {
    const [label,kind,target,name]=dockSteps[action.dockStep];
    assert.equal(action.dockStep,s.scenario,id);
    assert.equal(action.label,label,id);
    assert.equal(action.kind,kind,id);
    assert.equal(screens[action.destination]?.scenario,target,id);
    assert.deepEqual(action.control,name==='Files'?undefined:{role:'button',name},id);
  }
}

function checkNotifications(id:string,s:Screen,action:NonNullable<Screen['actions']>[number]) {
  if (action.checkpointReview!==undefined) {
    assert.equal(id,'dashboard-teams-product-engineering-apps-workbench-environments-staging-lifecycle-a6670167');
    assert.deepEqual(action,{checkpointReview:'previous',label:'Review checkpoint restore',kind:'submit',
      destination:'dashboard-changes-restore-previous-workbench-staging-0b6d560e',
      control:{role:'button',name:'Review checkpoint restore'}});
  }
  if (action.reporterInvitation!==undefined) {
    assert.equal(action.reporterInvitation,true);
    assert.equal(s.scenario,'domains-before');
    assert.equal(action.destination,'embed-support-starter-web-submit-team-credits-draft-9bb12fc2');
    assert.equal(action.kind,'open');
    assert.deepEqual(action.control,{role:'link',name:'Open the Starter Web reporter invitation'});
  }
  if (action.grantAccess!==undefined) {
    assert.equal(s.page,'agent-grants');
    assert.equal(screens[action.destination]?.page,s.page);
    const step=action.grantAccess;
    const [role,target]=({audit:['summary','admin-audit'],prepare:['link','admin-issue'],issue:['button','admin-key-issued']} as const)[step];
    assert.equal(s.scenario,step==='issue'?'admin-issue':'admin-access');
    assert.equal(screens[action.destination]?.scenario,target);
    assert.equal(action.kind,step==='issue'?'submit':'open');
    assert.deepEqual(action.control,{role,name:step==='audit'?'Audit record':'Create API key',region:'content'});
  }
  if (action.registryRefusal!==undefined) {
    assert.equal(action.registryRefusal,true);
    assert.equal(id,'publishing-tagged-compose');
    assert.equal(action.destination,'publishing-tagged-compose-blocked');
    assert.equal(action.kind,'recovery');
    assert.deepEqual(action.control,{role:'button',name:'Review exact release'});
  }
  if (action.assessRisk!==undefined) {
    assert.equal(action.assessRisk,true);
    assert.equal(s.scenario,'triage-decision');
    assert.equal(screens[action.destination]?.scenario,'triage-risks');
    assert.equal(screens[action.destination]?.url,s.url);
    assert.equal(action.kind,'submit');
    assert.deepEqual(action.control,{role:'button',name:'Save technical decision'});
  }
  if (action.shortlistFilter!==undefined) {
    const term=action.shortlistFilter;
    assert.ok(['DNS','zebra','delivered'].includes(term));
    assert.equal(s.scenario,'priorities-compare');
    assert.equal(screens[action.destination]?.url,s.url+(term==='delivered'?'?state=delivered':'?q='+term));
    assert.deepEqual(action.control,{role:'button',name:'Filter'});
  }
  if (action.ownerReport!==undefined) {
    const pending=action.ownerReport==='pending';
    assert.ok(['pending','railway','runner'].includes(action.ownerReport));
    assert.equal(id,teamEvents[action.ownerReport==='runner'?'sandbox-runner':'sandbox-railway'][0]);
    assert.equal(s.scenario,'launch-ready');
    assert.equal(screens[action.destination]?.scenario,pending?'launch-waiting':action.ownerReport==='runner'?'launch-access':'launch-signed-in');
    assert.equal(screens[action.destination]?.url,s.url+(pending?'?credential=owner':''));
    assert.equal(action.kind,pending?'submit':'open');
    assert.deepEqual(action.control,pending?{role:'button',name:'Show temporary password'}:undefined);
  }
  if (action.discloseOwner) {
    const railway=action.discloseOwner==='sandbox-railway';
    assert.equal(id,teamEvents[action.discloseOwner][0]);
    assert.equal(s.scenario,'launch-ready');
    assert.equal(screens[action.destination]?.scenario,railway?'launch-reveal':'launch-credential');
    assert.equal(screens[action.destination]?.url,s.url+'?credential=owner');
    assert.equal(action.kind,'submit');
    assert.equal(action.label,'Show temporary password');
    assert.deepEqual(action.control,{role:'button',name:action.label});
  }
  if (action.teamEvent) {
    const [target,scenario]=teamEvents[action.teamEvent];
    assert.equal(action.destination,target);
    assert.equal(screens[target]!.scenario,scenario);
    const event=action.teamEvent;
    assert.equal(s.scenario,event==='sandbox-owner'?'launch-updated':event==='invited-again'?'member':event==='first-session'?'empty':
      event==='invite-expired'||event==='invite-recalled'?'invited':'hub');
    assert.equal(action.kind,'open');
    assert.equal(id,event==='sandbox-owner'?'dashboard-teams-fractalsynapse-spokes-studio-sandbox-integration-update-verified-8cf79d59':event==='ownership-transferred'?'dashboard-teams-fractalsynapse-c58a1a61':
      event==='invited-again'?'dashboard-teams-fractalsynapse-members-member-1be8e999':
      event==='first-session'?'dashboard-invitations-empty-7b89d768':
      event==='invite-expired'||event==='invite-recalled'?'dashboard-invited-cc4c4a25':'dashboard-ee4d911e');
  }
  if (action.resumeHub!==undefined) {
    assert.equal(id,'run-private-9f23d5d1');
    assert.deepEqual(action,{label:'Resume deployment with an existing hub session',kind:'open',
      destination:'dashboard-ee4d911e',resumeHub:true,control:{role:'link',name:'Deploy private Platfolio',region:'page'}});
  }
  if (action.requestWorkerCode!==undefined) {
    assert.equal(action.requestWorkerCode,true);
    assert.equal(s.scenario,'triage-worker');
    assert.equal(screens[action.destination]?.scenario,'triage-authorize');
    assert.equal(action.kind,'submit');
    assert.deepEqual(action.control,{role:'button',name:'Connect support account',region:'content'});
  }
  if (action.supportVisit!==undefined) {
    const [from,to,name,label]=supportVisits[action.supportVisit];
    assert.equal(s.scenario,'triage-'+from);
    assert.equal(screens[action.destination]?.scenario,'triage-'+to);
    assert.deepEqual(action,{label,destination:action.destination,kind:'open',supportVisit:action.supportVisit,
      control:{role:'link',name,region:'content'}});
  }
  if (action.workerEvent!==undefined) {
    const [from,to,label]=workerEvents[action.workerEvent];
    assert.equal(s.scenario,'triage-'+from);
    assert.equal(screens[action.destination]?.scenario,'triage-'+to);
    assert.equal(screens[action.destination]?.url,'/dashboard/teams/fractalsynapse/support/platfolio/agent');
    assert.deepEqual(action,{label,destination:action.destination,kind:'open',workerEvent:action.workerEvent,
      control:{role:'link',name:'Agent',region:'content'}});
  }
  if (action.studioMail!==undefined) {
    const {scenario,destination,label,path}=studioMail[action.studioMail];
    assert.equal(id,sandboxNotice(action.studioMail)?sandboxMail[action.studioMail].source:
      harborNotice(action.studioMail)?harborMail[action.studioMail].source:
      releaseNotice(action.studioMail)?releaseMail[action.studioMail].source:
      acquisitionNotice(action.studioMail)?acquisitionMail[action.studioMail].source:
      action.studioMail==='team-backups'?'dashboard-teams-product-engineering-apps-workbench-environments-staging-913ab4e5':
      action.studioMail==='removed-directory'?'studio-sandbox-removed-team-overview':
      (action.studioMail==='publisher-directory' || action.studioMail==='publication')?'dashboard-teams-product-engineering-publishing-d39e0da2':action.studioMail==='active-grant'?'dashboard-teams-product-engineering-settings-agent-access-af303852':action.studioMail==='treedx'?'dashboard-teams-fractalsynapse-c58a1a61':buyerNotice(action.studioMail)?'dashboard-teams-harbor-studio-orders-d523ff11':action.studioMail==='workbench'?'dashboard-teams-product-engineering-publishing-d39e0da2':domainNotice(action.studioMail)?domainSource:action.studioMail==='owner-invitation' || action.studioMail==='buyer-statement' || eligibilityNotice(action.studioMail) || sellerHistoryNotice(action.studioMail) || fleetNotice(action.studioMail) || launchNotice(action.studioMail) || billingNotice(action.studioMail) || supportNotice(action.studioMail) || reviewerNotice(action.studioMail)?'dashboard-ee4d911e':connectionNotice(action.studioMail)?connectionSource:packageNotice(action.studioMail)?packageContext(action.studioMail).source:action.studioMail==='preferences'?'dashboard-administration-identity-ready-a078f5d3':scenario.startsWith('admin-')?action.studioMail==='verified'?'dashboard-administration-recovery-9fed4866':'dashboard-administration-9a0e9874':
      scenario.startsWith('edition-')?'dashboard-teams-product-engineering-publishing-field-notes-manage-listing-c842a379':'dashboard-teams-fractalsynapse-connections-registry-ready-0e0e036d');
    assert.equal(action.destination,destination);
    assert.equal(screens[destination]?.scenario,scenario);
    assert.equal(screens[destination]?.url,path);
    assert.equal(action.kind,'open');
    assert.equal(action.label,label);
    assert.deepEqual(action.control,{role:'link',name:label});
  }
  if (action.ballotMail!==undefined) {
    const {scenario,destination,label,path}=ballotMail[action.ballotMail];
    assert.equal(id,ownerLink(action.ballotMail)?'dashboard-ee4d911e':merger(action.ballotMail)?'proposals-keep-dns-verification-status-duplicate-vote-6e88b909':savedLink(action.ballotMail)?'dashboard-teams-harbor-studio-projects-platfolio-priorities-team-credits-draft-saved-557d50fc':'dashboard-teams-harbor-studio-projects-platfolio-priorities-team-credits-draft-3749e2d8');
    assert.equal(action.destination,destination);
    assert.equal(screens[destination]?.scenario,scenario);
    assert.equal(screens[destination]?.url,path);
    assert.equal(action.kind,'open');
    assert.equal(action.label,label);
    assert.deepEqual(action.control,{role:'link',name:label});
  }
  if (action.backupMail!==undefined) {
    const {scenario,destination,label}=backupMail[action.backupMail];
    assert.equal(id,'dashboard-ee4d911e');
    assert.equal(action.destination,destination);
    assert.equal(screens[destination]?.scenario,scenario);
    assert.equal(action.kind,'open');
    assert.equal(action.label,label);
    assert.deepEqual(action.control,{role:'link',name:label});
  }
  if (action.privateInvitation) {
    assert.equal(id,'dashboard-ee4d911e');
    assert.equal(action.destination,'dashboard-invitations-continue-to-app-55930638');
    assert.equal(action.kind,'open');
    assert.deepEqual(action.control,{role:'link',name:'Review Fractal Synapse invitation'});
  }
  if (action.buildStep!==undefined) {
    const step=action.buildStep;
    assert.equal(id,buildScreens[step==='expired'?'history':step==='built'?'expired':'built']);
    assert.equal(action.destination,buildScreens[step]);
    assert.equal(action.kind,'open');
    assert.equal(screens[buildScreens.built]!.previousTitle,'Reuse GitHub for the same repository and commit');
    assert.equal(screens[buildScreens.built]!.title,'Reuse Workbench GitHub access for release 0.4.0');
  }
  if (action.studioPull!==undefined) {
    assert.equal(s.scenario,action.studioPull==='again'?'redeploy-verified':'source-applied');
    assert.equal(s.page,'deployment');
    assert.ok(['available','missing','again'].includes(action.studioPull));
    assert.equal(screens[action.destination]?.scenario,action.studioPull==='again'?'repeat-pull':action.studioPull==='missing'?'cold-redeploy-blocked':'cold-redeploy');
    assert.equal(action.kind,'submit');
    assert.deepEqual(action.control,{role:'button',name:'Review cold redeploy',region:'content'});
  }
  if (action.integrationPlan!==undefined) {
    const {source,target,name,path}=integrationPlan(action.integrationPlan);
    assert.equal(s.scenario,source);
    assert.equal(screens[action.destination]?.scenario,target);
    assert.equal(screens[action.destination]?.url,path);
    assert.equal(action.kind,'submit');
    assert.deepEqual(action.control,{role:'button',name,region:'content'});
  }
  if (action.providerNotice!==undefined) {
    const {label,path}=providerDetails(action.providerNotice);
    assert.equal(s.scenario,providerNotices[action.providerNotice]);
    assert.equal(screens[action.destination]?.scenario,action.providerNotice);
    assert.equal(screens[action.destination]?.url,path);
    assert.deepEqual(action,{label,kind:'open',destination:action.destination,providerNotice:action.providerNotice,control:{role:'link',name:label}});
  }
  if (action.sellerNotice!==undefined) {
    const [from,to,label]=sellerEvents[action.sellerNotice];
    assert.equal(s.scenario,from);
    assert.equal(s.url,action.sellerNotice==='seller-pricing'?'/dashboard/teams/fractalsynapse':sellerPath);
    assert.equal(screens[action.destination]?.scenario,to);
    assert.equal(screens[action.destination]?.url,statementPath(action.sellerNotice));
    assert.ok(Object.values(workflows).some(w=>w.screens.includes(id) && w.screens.includes(action.destination)));
    assert.deepEqual(action,{label,kind:'open',destination:action.destination,sellerNotice:action.sellerNotice,control:{role:'link',name:label}});
  }
  if (action.sourceNotice!==undefined) {
    const {label,path,scenario}=sourceNotices[action.sourceNotice];
    assert.equal(s.scenario,'app-choose');
    assert.equal(screens[action.destination]?.scenario,scenario);
    assert.equal(screens[action.destination]?.url,path);
    assert.equal(action.kind,'open');
    assert.equal(action.label,label);
    assert.deepEqual(action.control,{role:'link',name:label});
    assert.deepEqual(Object.keys(action).sort(),['control','destination','kind','label','sourceNotice']);
  }
  if (action.settingNotice!==undefined) {
    const {label,path,scenario}=settingDetails(action.settingNotice);
    assert.equal(s.scenario,settingDetails(action.settingNotice).source);
    assert.equal(screens[action.destination]?.scenario,scenario);
    assert.equal(screens[action.destination]?.url,path);
    assert.equal(action.kind,'open');
    assert.equal(action.label,label);
    assert.deepEqual(action.control,{role:'link',name:label});
    assert.deepEqual(Object.keys(action).sort(),['control','destination','kind','label','settingNotice']);
  }
  if (action.ownerObservation!==undefined) {
    const {label,path,scenario,source}=observationDetails(action.ownerObservation);
    assert.equal(s.scenario,source);
    const target=screens[action.destination]!;
    assert.equal(target.scenario,scenario);
    assert.equal(target.url,path);
    assert.equal(action.kind,'open');
    assert.equal(action.label,label);
    assert.deepEqual(action.control,{role:'link',name:label});
    assert.deepEqual(Object.keys(action).sort(),['control','destination','kind','label','ownerObservation']);
  }
  if (action.decisionNotice!==undefined) {
    const {label,path,job}=decisionNoticeDetails(action.decisionNotice);
    const target=screens[action.destination]!;
    assert.ok(Object.values(workflows).some(w=>w.screens.includes(id) && w.screens.includes(action.destination)),id);
    assert.equal(target.scenario,action.decisionNotice);
    assert.equal(target.page,job?'operation':'review-plan');
    assert.equal(target.url,path);
    assert.equal(action.label,label);
    assert.equal(action.kind,'open');
    assert.deepEqual(action.control,{role:'link',name:label});
  }
  if (action.agentNotice!==undefined) {
    const {source,label,path,scenario}=agentNotices[action.agentNotice];
    assert.equal(id,source);
    assert.equal(action.kind,'open');
    assert.equal(action.label,label);
    assert.deepEqual(action.control,{role:'link',name:label});
    assert.equal(screens[action.destination]?.url,path);
    assert.equal(screens[action.destination]?.scenario,scenario);
  }
}
