import {sandboxMail,sandboxNotice,sandboxViews} from '../../../fixtures/runtime/sandbox-mail.ts';
import {harborMail,harborNotice} from '../../../fixtures/runtime/harbor-mail.ts';
import {releaseMail,releaseNotice,releaseViews} from '../../../fixtures/runtime/release-mail.ts';
import {acquisitionMail,acquisitionNotice,acquisitionViews} from '../../../fixtures/runtime/acquisition-mail.ts';
import {launchNotice,launchMail,launchRecord} from '../../../fixtures/runtime/launch-mail.ts';
import {fleetNotice,fleetMail,fleetRecord} from '../../../fixtures/runtime/fleet-mail.ts';
import {buyerNotice,buyerRecord,buyerMail} from '../../../fixtures/runtime/buyer-mail.ts';
import {eligibilityNotice,eligibilityMail} from '../../../fixtures/runtime/eligibility-mail.ts';
import {sellerHistoryNotice,ledger,onboardingViews} from '../../../fixtures/runtime/seller-history.ts';
import {billingNotice,statement} from '../../../fixtures/runtime/billing-mail.ts';
import {supportNotice,supportMail} from '../../../fixtures/runtime/support-mail.ts';
import {domainNotice,domainContext} from '../../../fixtures/runtime/domain-mail.ts';
import {reviewerNotice,reviewerMail} from '../../../fixtures/runtime/reviewer-mail.ts';
import {connectionNotice,connectionScope,connectionSource,expiredLaunchViews,overviewViews} from '../../../fixtures/runtime/connection-mail.ts';
import {packageNotice,packageContext} from '../../../fixtures/runtime/integration-mail.ts';
import {blockedPlacement} from '../../../viewer/catalog/index.ts';
import {savedLink,merger,publicNotice,recognition,guideNotice,proposalNotice,mergeReceipt,ownerLink,ownerLedger,ballotMail} from '../../../fixtures/runtime/ballot-mail.ts';
import {fieldHistory,listingPath} from '../../../fixtures/runtime/listing-mail.ts';
import {adminCaption} from '../../../fixtures/runtime/admin-mail.ts';
import {paidReview} from '../../../fixtures/operations/report-settlement.ts';
import {studioMail} from '../../../fixtures/runtime/studio-mail.ts';
import {requested,serving} from '../../../fixtures/operations/workbench-build.ts';
import {buildScreens,buildFailures,integrationTabs,teamMarketplace,cloudflareReviews,integrationPlan,fieldSourceViews,blockedBuild,expiredGithubViews,domainVisits,editionLinks,uploadTargets} from '../../../viewer/catalog/index.ts';
import {hubPath} from '../../../fixtures/runtime/publisher-mail.ts';
import {dependencyVisits,dependencyMatches,validVisit} from '../../../fixtures/runtime/dependency-events.ts';
import {buyerSource,receiptEvents} from '../../../fixtures/operations/editions.ts';
import {notices} from '../../../fixtures/operations/agent-notices.ts';
import {olderPinReview} from './workspace-plan.ts';
import {authorizedBinding} from '../../../fixtures/runtime/access-notification.ts';
import {providerHistory,dnsStates,dnsMode,secondary} from './dns-choice.ts';
import {choices} from '../../../viewer/catalog/dns.ts';
import {starterArrival} from './starter-hosting.ts';
import {saveSellerDraft,returnToBilling} from './commerce-actions.ts';
import {sellerEvents,sellerViews,sellerScope} from '../../../fixtures/operations/seller-notice.ts';
import {studioDraftViews,studioImageViews} from '../../../fixtures/operations/configuration-notice.ts';
import {observationDetails} from '../../../fixtures/operations/owner-observation.ts';
import {activityReceipt} from '../../../fixtures/operations/decision-notice.ts';
import {decisionScenarios} from '../../../fixtures/scenarios/decisions.ts';
import {packageHistory} from '../../../viewer/catalog/npm.ts';
import {exerciseEnrollment,receiveWorkbench} from './workbench.ts';
import {requestReview,exerciseCondition,editCreditDraft,enterDock,exerciseDock} from './dock-actions.ts';
import { activeAdministration, mailReturns, latestPoint } from './administration.ts';
import { observeGrant, grantPath } from '../../../fixtures/operations/providers.ts';
import { providerTasks } from '../../../fixtures/scenarios/providers.ts';
import { checkPending, domainResult, domainMatches } from './domain.ts';
import {publication,publicationMatches} from './listing.ts';
import {isDeepStrictEqual} from 'node:util';
import {sandboxMatches,sandboxVisits,disclosureMatches,revealOwner} from './sandbox.ts';
import {retainedReceipt} from './workspace-plan.ts';
import {launchHistoryPair,workspacePair,workspaceProof} from './workspace-plan.ts';
import { confirmRemoval, removalResult } from './removal.ts';
import { publicBody, publicBodies } from './public-body.ts';
import { editShortlist, teamHandoff, readSavedTeam } from './ballot.ts';
import { leaveSearch, searchResults, searchStep } from './search.ts';
import { settleLayout, launchGuideReady } from './ready.ts';
import { connections } from './connections.ts';
import { installed, storefront } from './installed.ts';
import { supportQueue, technicalQueue } from './queue.ts';
import type { World } from '../../../fixtures/entities/world.ts';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import type { Page } from '@playwright/test';
import { catalog, type Screen } from '../../../viewer/catalog/index.ts';
import { compare, inspect } from './inspect.ts';

export const pollResponses = new WeakMap<Page,string>();
export type Action = NonNullable<Screen['actions']>[number];
export function destination(action: Action, path: string, heading: string, screens = catalog.screens) {
  if (screens[action.destination]?.url !== path) return 'wrong destination';
  if (action.expectedHeading) return heading === action.expectedHeading ? 'reached' : 'wrong heading';
  return Object.values(screens).filter((s) => s.url === path).length === 1
    ? 'reached'
    : 'ambiguous destination';
}

// Use fresh, isolated clients for each edge. Never follow an expected URL on
// behalf of the control or treat a preview reset as a product transition.
type Receipt = { id: string; digest: string; changes: string[]; operationId: string };
type Reports = Array<{message:string;status:string}>;
const widget = (page: Page) => page.locator('[data-dock-app=feedback]');
async function privateDashboard(page:Page,w:World) {
  const main=page.locator('main');
  if (w.installation.role!=='spoke' || w.installation.id!==w.session.installationId ||
      await page.locator('dialog[open], [data-dock-app]:visible, details.link-disclosure[open]').count() ||
      await main.locator('.spoke-summary').count() ||
      await main.getByRole('heading',{name:'Private workspaces',exact:true}).count() ||
      await main.locator('.dashboard-scope strong').innerText()!==w.installation.name ||
      !(await main.locator('.dashboard-scope').innerText()).includes('Private workspace'))
    return 'wrong private installation or overlay';
  const setup=main.getByRole('link',{name:'Marketplace setup',exact:true});
  const showSetup=w.owner?.setup.currentStep==='ready' && w.owner.setup.marketplace!=='connected';
  if (showSetup ? !await setup.isVisible() || await setup.getAttribute('href')!=='/dashboard/setup' : await setup.count())
    return 'wrong marketplace setup continuation';
  const teams=[...w.teams].sort((a,b)=>a.displayName.localeCompare(b.displayName));
  const cards=main.locator('.destination-copy');
  const invitations=main.getByRole('link',{name:'Review invitation',exact:true});
  const pending=w.invitations.filter(i=>i.status==='pending' && i.address===w.session.verifiedPrimaryEmail);
  if (!teams.length || await cards.count()!==teams.length || await invitations.count()!==pending.length ||
      !(await main.getByRole('heading',{name:'Your teams',exact:true}).isVisible()) ||
      await main.locator('.dashboard-unread').innerText()!==w.notifications.filter(n=>!n.read).length+' unread')
    return 'wrong private dashboard totals';
  for (const [i,t] of teams.entries()) {
    const row=cards.nth(i);
    const link=row.locator('..').getByRole('link',{name:'Open team '+t.displayName,exact:true});
    if (await row.locator('strong').innerText()!==t.displayName ||
        (await row.locator('.role').innerText()).toLowerCase()!==t.role ||
        !(await link.isVisible()) || await link.getAttribute('href')!=='/dashboard/teams/'+t.slug)
      return 'wrong private team membership';
  }
  for (const [i,item] of pending.entries()) {
    const link=invitations.nth(i);
    if (!(await link.isVisible()) || await link.getAttribute('href')!=='/dashboard/invitations?invitationId='+encodeURIComponent(item.id))
      return 'wrong private invitation';
  }
  return null;
}

// A return to the hub must keep the source session's records. A matching
// title is also used on spokes, first sign-in and pages with search open.
async function hubDashboard(page: Page, w: World, invitee: boolean) {
  if (w.installation.role!=='hub' || w.teams.some(t=>t.id==='fractalsynapse')===invitee ||
      await page.locator('dialog[open], [data-dock-app]:visible, details.link-disclosure[open]').count()) return 'installation, team or open overlay';
  const main = page.locator('main');
  const teams = [...w.teams].sort((a,b)=>a.displayName.localeCompare(b.displayName));
  const invites = w.invitations.filter(i=>i.status==='pending' && i.address===w.session.verifiedPrimaryEmail);
  const unread = w.notifications.filter(n=>!n.read).length;
  const org = main.locator('.destination-copy');
  const visibleSpokes = invitee ? [] : w.spokes;
  if (invitee && (teams.length!==1 || teams[0]!.slug!=='design-studio' || teams[0]!.role!=='member' ||
      invites.length!==(w.scenario==='review'?1:0) ||
      !(await main.getByText('Open a team to manage or launch its private workspaces.',{exact:true}).isVisible())))
    return 'unaccepted invitation scope';
  const spokes = main.locator('.spoke-summary');
  const invitations = main.getByRole('link',{name:'Review invitation',exact:true});
  if (!(await main.getByRole('heading',{name:'Your teams',exact:true}).isVisible()) ||
      !(await main.getByRole('heading',{name:'Private workspaces',exact:true}).isVisible()) ||
      !(await main.getByText(unread+' unread',{exact:true}).isVisible()) ||
      (await org.count())!==teams.length || (await spokes.count())!==visibleSpokes.length ||
      (await invitations.count())!==invites.length) return 'dashboard sections or totals';
  for (const [i,t] of teams.entries()) {
    const link=org.nth(i).getByRole('link',{name:t.displayName, exact:true});
    if (!(await link.isVisible()) || (await link.getAttribute('href'))!=='/dashboard/teams/'+t.slug ||
        (await org.nth(i).locator('.role').innerText())!==(t.role==='owner'?'Owner':'Member')) return 'team or membership';
  }
  for (const [i,record] of visibleSpokes.entries()) {
    const link=spokes.nth(i).getByRole('link',{name:record.name,exact:true});
    if (!(await link.isVisible()) || (await link.getAttribute('href'))!=='/dashboard/teams/fractalsynapse/spokes/'+record.id)
      return 'workspace link';
  }
  for (const [i,item] of invites.entries()) {
    if (!(await invitations.nth(i).isVisible()) ||
        (await invitations.nth(i).getAttribute('href'))!=='/dashboard/invitations?invitationId='+encodeURIComponent(item.id))
      return 'invitation link';
  }
  return null;
}
// A navigation response can arrive before the streamed order body. Arm the
// document listener before the single click and inspect only after load.
export async function paymentDocument(page:Page,control:import('@playwright/test').Locator) {
  const [response]=await Promise.all([
    page.waitForNavigation({waitUntil:'load',timeout:5000}),
    control.click({timeout:3000}),
  ]);
  const request=response?.request();
  const submission=request?.redirectedFrom();
  if (response?.status()!==200 || request?.method()!=='GET' || submission?.method()!=='POST' ||
      submission.redirectedFrom() || (await submission.response())?.status()!==303)
    throw Error('Expected one checkout POST, 303 and successful GET');
}
async function follow(page: Page, prefix: string, action: Action, receipt?: Receipt, reports?: Reports, world?: World, webResult?: Promise<unknown>, opened?:(document:Page)=>void) {
  if (action.grantAccess) {
    const {accessGrant}=await import('./access-grant.ts');
    if (!world) throw Error('Missing grant context');
    const receipt=await accessGrant(page,prefix,world,action.grantAccess);
    return {...receipt,heading:await page.locator('main h1').innerText(),candidates:[] as string[]};
  }
  if (action.shortlistFilter) {
    const term=action.shortlistFilter;
    const form=page.locator('form.priority-filters');
    const start=page.url();
    const query=term==='delivered'?'state=delivered':'q='+term;
    const fields=()=>form.evaluate(node=>new URLSearchParams(
      Array.from(new FormData(node as HTMLFormElement),([key,value])=>[key,String(value)] as [string,string])).toString());
    if (await fields()!=='') throw Error('Expected unfiltered priorities');
    if (term==='delivered') await form.locator('select[name="state"]').selectOption(term);
    else await form.getByRole('searchbox').fill(term);
    if (await fields()!==query) throw Error('Unexpected shortlist parameters');
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),
      form.getByRole('button',{name:'Filter',exact:true}).click()]);
    if (response?.status()!==200 || response.request().method()!=='GET' || response.request().redirectedFrom() ||
        page.url()!==start+'?'+query || await fields()!==query) throw Error('Lost shortlist filter '+page.url());
    return {status:'ambiguous destination',path:new URL(start).pathname.slice(prefix.length)+'?'+query,
      methods:['GET'],requests:[200],shortlistFilter:term};
  }
  if (action.ownerReport) {
    if (action.ownerReport==='pending') {
      const disclosed=await revealOwner(page,prefix,opened,true);
      return {status:'ambiguous destination',...disclosed,ownerState:'withheld'};
    }
    const start=page.url();
    if (!await page.getByRole('button',{name:'Show temporary password',exact:true}).isVisible())
      throw Error('Expected first sign-in to be available before retirement');
    const response=await page.reload({waitUntil:'load',timeout:5000});
    if (response?.status()!==200 || response.request().method()!=='GET' || response.request().redirectedFrom() ||
        page.url()!==start || !await page.getByRole('heading',{name:'First sign-in complete',exact:true}).isVisible() ||
        await page.getByRole('button',{name:'Show temporary password',exact:true}).count() ||
        await page.locator('#workspace-temporary-password').count()) throw Error('Expected retired owner credential');
    return {status:'ambiguous destination',path:new URL(start).pathname.slice(prefix.length),methods:['GET'],requests:[200],ownerState:'retired'};
  }
  if (action.discloseOwner) {
    const {path,methods,requests}=await revealOwner(page,prefix,opened);
    return {status:'ambiguous destination',path,methods,requests};
  }
  async function watch(operation:string, before:URL): Promise<{
    status:string; stage?:string; actual?:unknown;
    heading?:never; path?:never; requests?:never; candidates?:never;
  } | undefined> {
    const notice = page.locator('[data-operation-progress]');
    const retry=action.control?.name==='Retry cold redeploy';
    if (retry && (before.pathname!==prefix+'/dashboard/operations/managed-renew' || before.search!=='' || new URL(page.url()).search ||
        (!prefix && world?.change?.operation?.state!=='verifying'))) return {status:'wrong retry phase'};
    const checkpoint=operation===prefix+'/dashboard/operations/checkpoint-workbench-staging' &&
      action.destination==='dashboard-teams-product-engineering-apps-workbench-environments-staging-lifecycle-checkpoint-saved-745432fb';
    const phases=action.agentStep==='probe'?['verifying'] as const :
      action.agentStep==='healthy'?['succeeded'] as const :
      action.agentStep==='timeout'?['failed'] as const :
      action.observeThrough==='uncertain' && operation.endsWith('/refund-pf-1048')?['applying','verifying','uncertain'] as const :
      action.observeThrough==='waiting'?['waiting'] as const :
      action.observeThrough==='failed'?['applying','verifying','failed'] as const :
      action.watchLifecycle==='waiting' ? ['verifying'] as const :
      action.watchLifecycle==='verifying' || action.watchBucket || checkpoint ? ['succeeded'] as const :
      action.watchRemoval==='unavailable' ? ['verifying','uncertain'] as const :
      action.watchRemoval || action.watchDeployment ? ['verifying','succeeded'] as const : retry ? ['succeeded'] as const : ['applying','verifying','succeeded'] as const;
    for (const stage of phases) {
      await page.waitForLoadState('load');
      if (await notice.count() !== 1 || await notice.getAttribute('data-next'))
        return {status:'missing operation watcher',stage};
      const previous = await notice.getAttribute('data-revision');
      // One scheduled poll per state. No retries and no synthetic navigation.
      pollResponses.delete(page);
      const address = page.url();
      const status = page.waitForResponse(r=>r.url()===address && r.request().method()==='GET' &&
        r.request().headers().accept==='application/json',{timeout:5000});
      const loaded = page.waitForEvent('load',{timeout:5000});
      const [response] = await Promise.all([status,loaded,page.clock.runFor(1000)]);
      const data = JSON.parse(pollResponses.get(page) ?? '{}');
      // Handover verification is a manual checklist. Its revision must match
      // the final automatic observation after the watcher hands off.
      const checklist = operation.endsWith('/export-workbench-staging') && stage==='verifying';
      const rendered = checklist
        ? await page.locator('[data-handover-revision]').getAttribute('data-handover-revision')
        : await notice.count() ? await notice.getAttribute('data-revision') : null;
      if (checklist && (await notice.count() || !(await page.getByText('Ready to verify',{exact:true}).isVisible())))
        return {status:'missing manual handover'};
      const terminal=stage==='failed' || stage==='uncertain';
      if (response.status()!==200 || !previous || !data.revision || data.revision===previous ||
          data.working!==(stage!=='succeeded' && !terminal) || data.ready!==(stage==='succeeded') ||
          (terminal ? rendered!==null : stage!=='succeeded' && rendered!==data.revision) ||
          (!prefix && (checkpoint?world?.backups.jobs.get('checkpoint-workbench-staging')?.state:world?.change?.operation?.state)!==stage) || new URL(page.url()).pathname!==operation)
        return {status:'incorrect operation progress',stage,actual:{
          status:response.status(),previous,current:data.revision,working:data.working,ready:data.ready,
          rendered,
          worker:prefix ? undefined : world?.change?.operation?.state,operation,path:new URL(page.url()).pathname,
        }};
      if (stage===action.observeThrough) break;
    }
    if (webResult) await webResult;
    return undefined;
  }
  if (action.deploymentFilters) {
    const location=new URL(page.url());
    if (location.pathname+location.search!==prefix+catalog.screens[action.destination]?.url)
      return {status:'wrong deployment filters'};
    return {status:'filtered deployments'};
  }
  if (action.adminMenu==='open') {
    const address=page.url();
    const menu=page.locator('header details.account-menu');
    if (await menu.count()!==1 || await menu.getAttribute('open')!==null) throw Error('Expected closed account menu');
    await menu.locator(':scope > summary').click({timeout:3000});
    if (page.url()!==address || !await menu.getByRole('link',{name:'Administration',exact:true}).isVisible())
      throw Error('Administration link did not appear');
    return {status:'account opened'};
  }
  if (action.openSwitcher) {
    const address=page.url();
    const toggle=page.locator('header details.link-disclosure > summary[aria-label="Select team"]');
    if (!world || await toggle.count()!==1 || await toggle.locator('..').getAttribute('open')!==null)
      return {status:'wrong initial switcher'};
    await toggle.click({timeout:3000});
    if (address!==page.url() || await toggle.locator('..').getAttribute('open')===null)
      return {status:'switcher did not open'};
    return {status:'switcher opened'};
  }
  if (action.agentStep) {
    const step=action.agentStep;
    const before=new URL(page.url());
    const plan=world?.change?.plan;
    if (!world || !plan || plan.id!=='mcp-redeploy-studio-web-staging' || plan.action!=='redeploy' ||
        plan.scope.appId!=='product-engineering-studio-web' || plan.scope.environment!=='staging' ||
        plan.scope.teamId!=='product-engineering' || plan.blockers.length || before.search || before.hash)
      throw Error('Unexpected agent scope');
    const main=page.locator('main');
    const approved=step==='approve';
    const path=prefix+'/dashboard/'+(approved?'changes':'operations')+'/'+plan.id;
    if (before.pathname!==(step==='apply'?prefix+'/dashboard/changes/'+plan.id:path))
      throw Error('Unexpected agent source');
    const methods:string[]=[],requests:number[]=[];
    page.on('response',res=>{
      const request=res.request();
      if (request.isNavigationRequest() && request.frame()===page.mainFrame()) {
        methods.push(request.method());
        requests.push(res.status());
      }
    });
    if (approved || step==='resume') {
      const submit=main.getByRole('button',{name:approved?'Approve redeploy':'Retry readiness check',exact:true});
      if (!prefix && (approved ? world.change?.approval || world.change?.operation :
          !world.change?.operation?.retryable || world.change.operation.state!=='failed')) throw Error('Wrong initial approval or failure');
      if (step==='resume' && !(await main.innerText()).includes('Retry verification only.')) throw Error('Missing probe failure');
      await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),submit.click({timeout:3000})]);
      if (methods.join()!=='POST,GET' || requests.join()!=='303,200') throw Error('Wrong decision redirect');
    } else {
      if (step==='apply') {
        const {agentHandoff}=await import('./agent.ts');
        if (await agentHandoff(page,prefix,world,before)!==path) throw Error('Wrong application');
      }
      const failure=await watch(path,before);
      if (failure) return failure;
      if (methods.join()!==(step==='apply'?'GET,GET,GET':'GET') || requests.some(status=>status!==200))
        throw Error('Wrong agent status navigation');
    }
    const target=catalog.screens[action.destination]!;
    const change=world.change;
    if (page.url()!==before.origin+path || path!==prefix+target.url || change?.approval?.digest!==plan.digest ||
        change.approval.planId!==plan.id || (approved ? !!change.operation :
          change.operation?.id!==plan.id || change.operation.state!==target.state ||
          change.operation.planId!==plan.id || change.operation.action!==plan.action) ||
        await page.locator('[data-preview-error]').count()) throw Error('Unexpected agent receipt');
    return {status:step==='apply'?'ambiguous destination':'agent transition',path:path.slice(prefix.length),methods,requests};
  }
  if (action.watchBucket) {
    const before=new URL(page.url());
    const change=world?.change;
    const start=change?.operation;
    const spec=providerTasks.bucket;
    const connection=world?.access.byTeam.get('product-engineering')?.find(c=>c.id===spec.provider);
    if (!change || start?.state!=='verifying' || start.action!=='verify_bucket' ||
        start.planId!=='provider-bucket' || start.planId!==change.plan.id ||
        start.scope.appId!=='product-engineering-studio-web' || start.scope.environment!=='staging' ||
        change.approval?.digest!==change.plan.digest || change.approval.planId!==start.planId ||
        connection?.allowedResources?.join()!==spec.resource || connection.evidence?.reference!==String(spec.resource) ||
        before.pathname!==prefix+'/dashboard/operations/'+start.id || before.search)
      throw Error('Wrong initial R2 grant or approval');
    const failure=await watch(before.pathname,before);
    if (failure) return failure;
    const heading=await page.locator('main h1').innerText();
    if (page.url()!==before.href || heading!==spec.subject+' · '+spec.resource ||
        !(await page.locator('main').innerText()).includes(spec.proof) ||
        change.operation?.state!=='succeeded' || connection.evidence?.reference!==spec.proof ||
        !change.operation.evidence.some(e=>e.source==='application' && e.result==='verified' &&
          e.reference===spec.proof+' '+spec.resource) ||
        !connection.usedBy?.some(c=>c.appId===start.scope.appId && c.environment===start.scope.environment))
      throw Error('R2 object readback failed');
    return {status:'bucket verified',heading,path:before.pathname.slice(prefix.length)};
  }
  if (action.watchLifecycle) {
    const before=new URL(page.url());
    const change=world?.change;
    const start=change?.operation;
    const waiting=action.watchLifecycle==='waiting';
    if (!change || !start || start.state!==action.watchLifecycle ||
        !['restore','resume'].includes(change.plan.action) || start.planId!==change.plan.id ||
        change.approval?.digest!==change.plan.digest || change.approval?.planId!==change.plan.id ||
        waiting!==start.blockers.some(b=>b.code==='provider_authorization_required') ||
        before.pathname!==prefix+'/dashboard/operations/'+start.id || before.search)
      return {status:'wrong lifecycle phase'};
    const failure=await watch(before.pathname,before);
    if (failure) return failure;
    const heading=await page.locator('main h1').innerText();
    if (page.url()!==before.href || heading!==action.expectedHeading || await page.locator('[data-preview-error]').count() ||
        change.operation?.blockers.length || change.operation?.state!==action.observeThrough)
      return {status:'incorrect lifecycle result',heading};
    return {status:'lifecycle observed',heading,path:before.pathname.slice(prefix.length)};
  }
  if (action.watchRemoval) {
    const before=new URL(page.url());
    if (!prefix) removalResult(world,'workspace');
    const absent=action.watchRemoval==='absent';
    if (before.pathname!==prefix+'/dashboard/operations/remove-studio-sandbox' || before.search ||
        await page.locator('main h1').innerText()!=='Removing private workspace') throw Error('Wrong initial removal');
    const failure=await watch(before.pathname,before);
    if (failure) return failure;
    const heading=await page.locator('main h1').innerText();
    const op=world?.change?.operation;
    if (page.url()!==before.href || heading!==(absent?'Workspace removal verified':'Workspace removal awaiting verification') ||
        await page.locator('[data-preview-error],[data-operation-progress]').count() ||
        !op || op.state!==action.observeThrough || op.blockers.length!==(absent?0:1) ||
        !op.evidence.some(item=>item.source==='application' && item.result===(absent?'verified':'unknown')))
      throw Error('Incorrect removal evidence');
    return {status:'removal checked',path:before.pathname.slice(prefix.length),heading};
  }
  if (action.watchDeployment) {
    const before = new URL(page.url());
    const change=world?.change;
    if (change?.operation?.state!=='applying' || change.operation.planId!==change.plan.id ||
        change.approval?.digest!==change.plan.digest || change.operation.firstAdministrator!=='pending' ||
        before.pathname!==prefix+'/dashboard/operations/'+change.plan.id || before.search ||
        await page.locator('main h1').innerText()!=='App deployment')
      return {status:'wrong initial deployment'};
    const failure=await watch(before.pathname,before);
    if (failure) return failure;
    if (page.url()!==before.href || await page.locator('main h1').innerText()!=='Deployment verified' ||
        await page.locator('[data-preview-error],[data-operation-progress]').count() ||
        world?.change?.operation?.firstAdministrator!=='sent') return {status:'wrong deployment outcome'};
    return {status:'deployment verified',path:before.pathname.slice(prefix.length)};
  }
  async function draftReview() {
    const {follow:prepare}=await import('./reach.ts');
    const target=catalog.screens[action.destination]!;
    await prepare(page,target,[],async()=>{throw Error('Unexpected ballot mutation')});
    if (new URL(page.url()).pathname!==prefix+target.url) throw Error('Wrong review address');
  }
  if (action.assessRisk) {
    const start=page.url();
    const decision=page.locator('main #decision');
    const etag=page.locator('main input[name=etag]');
    const revision=await etag.inputValue();
    if (!revision || await decision.inputValue()!=='accepted' ||
        !await page.getByText('Rank 1 · ready',{exact:true}).isVisible()) throw Error('Missing ready technical draft');
    await decision.selectOption('under_review');
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),
      page.getByRole('button',{name:'Save technical decision',exact:true}).click()]);
    const post=response?.request().redirectedFrom();
    if (response?.status()!==200 || response.request().method()!=='GET' || post?.method()!=='POST' ||
        post.url()!==start || post.redirectedFrom() || (await post.response())?.status()!==303 ||
        new URLSearchParams(post.postData()!).get('decision')!=='under_review' || page.url()!==start ||
        await etag.inputValue()===revision || !await page.getByText('Rank 1 · under review',{exact:true}).isVisible())
      throw Error('Expected a new review version without acceptance');
    await draftReview();
    if (await decision.inputValue()!=='accepted' || await page.locator('main #risk').inputValue()!=='Do not hide stale evidence.')
      throw Error('Missing unsaved assessment');
    return {status:'ambiguous destination',path:new URL(start).pathname.slice(prefix.length),
      methods:['POST','GET'],requests:[303,200],technicalDecision:'under_review'};
  }
  if (action.resourceObservation) {
    const task=action.resourceObservation;
    const {providerTasks}=await import('../../../fixtures/scenarios/providers.ts');
    const {proof,resource}=providerTasks[task];
    const path='/dashboard/operations/provider-'+task;
    const before=page.url();
    const main=page.locator('main');
    if (new URL(before).pathname!==prefix+path || !await main.getByText(proof,{exact:true}).isVisible())
      throw Error('Missing verified provider operation '+task);
    const response=await page.reload({waitUntil:'load',timeout:5000});
    if (page.url()!==before || response?.status()!==200 || response.request().redirectedFrom() ||
        response.request().method()!=='GET' || !await main.getByText(proof+' '+resource,{exact:true}).isVisible())
      throw Error('Wrong application receipt '+task);
    return {status:'resource observed',path,requests:[200],methods:['GET']};
  }
  if (action.buildStep) {
    const step=action.buildStep;
    const path=catalog.screens[action.destination]!.url!;
    const main=page.locator('main');
    const base=new URL(page.url()).origin+prefix;
    if (step==='pins') {
      const pins=main.locator('details.workspace-wrap-code');
      if (await pins.getAttribute('open')!==null) throw Error('Expected closed pins');
      await pins.locator('summary').filter({hasText:'Show exact pins'}).click({timeout:3000});
      for (const value of [requested,serving]) if (!await pins.getByText(value,{exact:true}).isVisible())
        throw Error('Missing exact build pin '+value);
      if (page.url()!==base+path) throw Error('Pin inspection changed address');
      return {status:'ambiguous destination',path,methods:[],requests:[]};
    }
    const response=step==='expired'?(await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),
      main.getByRole('link',{name:'Open blocker',exact:true}).click({timeout:3000})]))[0]:
      await page.reload({waitUntil:'load',timeout:5000});
    if (response?.status()!==200 || response.request().redirectedFrom() || response.request().method()!=='GET' ||
        page.url()!==base+path || (await main.innerText()).includes('GitHub access expired')!==(step==='expired'))
      throw Error('Wrong Workbench deployment evidence');
    return {status:'ambiguous destination',path,methods:['GET'],requests:[200]};
  }
  if (action.studioPull) {
    const blocked=action.studioPull==='missing';
    const again=action.studioPull==='again';
    const original='redeploy-studio-web-staging';
    const id=again?original+'-2':original;
    const path='/dashboard/changes/'+id;
    if (!world || world.scenario!==(again?'redeploy-verified':'source-applied') || world.studioImageMissing!==blocked ||
        world.installation.role!=='spoke' || world.teams.find(t=>t.id==='product-engineering')?.role!=='owner')
      throw Error('Unexpected Studio Web operator or registry state');
    const options=page.locator('main details.deployment-options');
    if (await options.count()) await options.locator('summary').click({timeout:3000});
    await paymentDocument(page,page.getByRole('button',{name:'Review cold redeploy',exact:true}));
    if (webResult) await webResult;
    const change=world.change;
    const pin=change?.plan.expected;
    if (new URL(page.url()).pathname!==prefix+path || new URL(page.url()).search ||
        change?.plan.id!==id || change.approval || change.operation || change.plan.action!=='redeploy' ||
        change.plan.scope.teamId!=='product-engineering' || change.plan.scope.appId!=='product-engineering-studio-web' ||
        change.plan.scope.environment!=='staging' || change.plan.scope.installationId!==world.installation.id ||
        pin?.sourceCommit!=='9c1f4c2' || pin.digest!=='sha256:'+'a'.repeat(64) ||
        change.environment.applied?.digest!==pin.digest || change.plan.proposed?.digest!==pin.digest ||
        change.plan.blockers.length!==Number(blocked) ||
        (blocked && !change.plan.blockers[0]?.message.includes('exact retained image is unavailable')))
      throw Error('Unexpected Studio Web redeploy '+page.url());
    if (again) {
      const first=world.pastPromotions.get(original);
      if (first?.operation?.state!=='succeeded' || first.operation.id!==original || first.plan.digest===change.plan.digest ||
          first.environment.applied?.digest!==pin.digest || change.plan.evidence?.[0]?.reference!==original ||
          !world.deployments.entries.some(d=>d.id===original && d.state==='succeeded' && d.applied?.digest===pin.digest))
        throw Error('Lost verified redeployment history');
    }
    return {status:'ambiguous destination',path,methods:['POST','GET'],requests:[303,200]};
  }
  if (action.integrationPlan) {
    const spec=integrationPlan(action.integrationPlan);
    if (!world || world.scenario!==spec.source || world.installation.role!==(spec.spoke?'spoke':'hub'))
      throw Error('Wrong integration installation');
    const main=page.locator('main');
    const pkg='@platfolio/'+spec.provider;
    const teamId=spec.spoke?'product-engineering':'fractalsynapse';
    const platform=spec.spoke?teamId+'-workbench':'';
    const initial=spec.name==='Review activation';
    const pin=world.store.pins.find(p=>p.package===pkg);
    const release=world.store.releases.get(spec.provider)?.find(r=>r.id===spec.release);
    const actor=world.teams.find(t=>t.id===teamId);
    if (!release || release.package!==pkg || actor?.role!=='owner' || world.store.teamId!==teamId ||
        (initial ? !!pin : pin?.revision!==2 || pin.releaseId!==spec.provider+'-1.3.0' ||
          (pin.platformId??'')!==platform || pin.scope!==(spec.spoke?'platform':'team') ||
          pin.state!==(action.integrationPlan==='cloudflare-restore'?'disabled':'enabled') ||
          (spec.action==='rollback' && pin.rollbackReleaseId!==spec.release)))
      throw Error('Wrong integration release history');
    const form=main.locator('form').filter({has:page.locator('input[name=package][value="'+pkg+'"]')})
      .filter({has:page.getByRole('button',{name:spec.name,exact:true})});
    const review=initial?form.filter({has:page.locator('input[name=releaseId][value="'+spec.release+'"]')}):form;
    if (await review.count()!==1) throw Error('Missing integration form '+spec.name);
    if (initial && platform) await review.locator('select[name=platformId]').selectOption(platform,{timeout:3000});
    if (!initial && await review.locator('input[name=revision]').inputValue()!=='2')
      throw Error('Stale integration revision');
    const pins=JSON.stringify(world.store.pins);
    const button=review.getByRole('button',{name:spec.name,exact:true});
    if ((!initial && await button.getAttribute('value')!==spec.action) ||
        (spec.spoke && !initial && await review.locator('input[name=platformId]').inputValue()!==platform) ||
        (spec.action!=='disable' && await review.locator('input[name=releaseId]').inputValue()!==spec.release))
      throw Error('Wrong integration request inputs');
    await paymentDocument(page,button);
    if (webResult) await webResult;
    const change=world.change;
    if (new URL(page.url()).pathname!==prefix+spec.path || new URL(page.url()).search ||
        change?.plan.id!==spec.path.split('/').at(-1) || change?.approval || change?.operation ||
        change?.plan.action!==spec.action+'_integration' || change.plan.scope.teamId!==teamId ||
        (change.plan.scope.appId??'')!==platform || change.plan.scope.installationId!==world.installation.id ||
        pins!==JSON.stringify(world.store.pins)) throw Error('Wrong unapproved integration plan '+page.url());
    return {status:'ambiguous destination',path:spec.path,methods:['POST','GET'],requests:[303,200]};
  }
  if (action.feeSettlement) {
    const main=page.locator('main');
    const before=page.url();
    const path='/dashboard/teams/fractalsynapse/seller';
    if (!await main.getByText(decisionScenarios['job-refund-pf-1048-fee-pending'].note,{exact:true}).isVisible() ||
        world?.change?.operation?.state!=='succeeded' || world.commerce.pending ||
        world.commerce.settlements.filter(row=>row.orderId==='pf-1048' && row.kind==='fee' &&
          row.amount.currency==='usd' && row.amount.amountMinor===10 && row.state==='reversed').length!==1)
      throw Error('Missing PF-1048 reversal');
    const check=await page.reload({waitUntil:'load',timeout:5000});
    if (page.url()!==before ||
        (await main.locator('.title-status .status-chip').innerText()).trim()!=='Verified' ||
        (await main.innerText()).includes('still pending')) throw Error('Fee reversal has not been verified');
    const [seller]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),
      main.getByRole('link',{name:'Seller and offers',exact:true}).click({timeout:3000})]);
    if (!check || !seller || [check,seller].some(r=>r.status()!==200 || r.request().method()!=='GET' || r.request().redirectedFrom()) ||
        page.url()!==new URL(before).origin+prefix+path ||
        await main.locator('li').filter({hasText:'Refund · Paid · $1.00'}).count()!==1 ||
        await main.locator('li').filter({hasText:'Fee · Reversed · $0.10'}).count()!==1)
      throw Error('Wrong seller refund ledger');
    return {status:'ambiguous destination',path,requests:[check.status(),seller.status()],methods:['GET','GET']};
  }
  if (action.refundObservation) {
    const before=page.url();
    const main=page.locator('main');
    if (!await main.getByText(decisionScenarios['job-refund-pf-1048'].note,{exact:true}).isVisible())
      throw Error('Expected original refund pending');
    const response=await page.reload({waitUntil:'load',timeout:5000});
    if (page.url()!==before || response?.status()!==200 || response.request().redirectedFrom() ||
        response.request().method()!=='GET' || !await main.getByText('Awaiting confirmation',{exact:true}).isVisible() ||
        !await main.getByText(decisionScenarios['job-refund-pf-1048-fee-pending'].note,{exact:true}).isVisible() ||
        world?.commerce.settlements.filter(row=>row.kind==='refund' && row.orderId==='pf-1048').length!==1 ||
        world.change?.operation?.state!=='uncertain') throw Error('Wrong fee-pending receipt');
    return {status:'refund received',path:new URL(before).pathname.slice(prefix.length),requests:[200],methods:['GET']};
  }
  if (action.approvedOrigin) {
    const path=new URL(page.url()).pathname.slice(prefix.length);
    return {status:'reached',path};
  }
  if (action.settlement) {
    const {reopenReport}=await import('./funding.ts');
    return {status:'reached',path:await reopenReport(page,prefix,action.settlement,prefix?new URL(page.url()).origin:world!.fundingOrigin)};
  }
  if (action.creditReturn) {
    const {reopenReport}=await import('./funding.ts');
    return {status:'reached',path:await reopenReport(page,prefix,action.creditReturn)};
  }
  if (action.creditRequest) {
    const path='/priority-credits/feedback/review-dns';
    if (new URL(page.url()).pathname!==prefix+path) throw Error('Unexpected review route');
    return {status:'ambiguous destination',path,requests:[world?.scenario==='report-changed'?409:200],methods:['GET']};
  }
  if (action.requestWorkerCode) {
    const {agentPath,consentPath}=await import('./support-consent.ts');
    const url=page.url();
    if (new URL(url).pathname!==prefix+agentPath || await page.getByText(/Authorization expired/).count() ||
        await page.getByRole('link',{name:'Codex sign-in',exact:true}).count()) throw Error('Expected first-time worker setup');
    const [post]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),
      page.getByRole('button',{name:'Connect support account',exact:true}).click({timeout:3000})]);
    const link=page.getByRole('link',{name:'Codex sign-in',exact:true});
    const href=await link.getAttribute('href');
    if (post?.status()!==200 || post.request().method()!=='POST' || post.request().redirectedFrom() ||
        page.url()!==url || !await page.getByText('EXAMPLE-ONLY',{exact:true}).isVisible() ||
        await link.getAttribute('target')!=='_blank' || href!==consentPath ||
        await page.getByRole('button',{name:'Disconnect support account',exact:true}).count())
      throw Error('Wrong pending authorization '+href);
    return {status:'ambiguous destination',path:agentPath,methods:[post.request().method()],requests:[post.status()],href};
  }
  if (action.supportConsent) {
    const {consentJourney}=await import('./support-consent.ts');
    return {...await consentJourney(page,prefix,action.supportConsent)};
  }
  if (action.retainRecord==='hostname') {
    const path='/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains';
    const address=new URL(page.url());
    const field=page.getByRole('textbox',{name:'Hostname',exact:true});
    const ready=async()=>await field.isEditable() && await field.inputValue()==='' &&
      await page.getByRole('button',{name:'Review domain',exact:true}).isEnabled() &&
      await page.getByRole('button',{name:'Review removal',exact:true}).isVisible();
    if (address.pathname!==prefix+path || address.search || address.hash || !await ready() ||
        await field.evaluate(el=>el===document.activeElement)) throw Error('Wrong verified domain entry');
    const click=await field.evaluateHandle(el=>{
      const proof={clicked:false,focused:false};
      el.addEventListener('focus',e=>proof.focused=e.isTrusted,{once:true});
      el.addEventListener('click',e=>proof.clicked=e.isTrusted,{once:true});
      return proof;
    });
    await field.click({timeout:3000});
    const focus=await click.jsonValue();
    if (!focus.clicked || !focus.focused || page.url()!==address.href || !await ready() ||
        !await field.evaluate(el=>el===document.activeElement)) throw Error('Missing trusted hostname focus');
    return {status:'ambiguous destination',path,focus};
  }
  if (action.focusDraftTitle) {
    const path='/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-014';
    const address=new URL(page.url());
    const field=page.getByRole('textbox',{name:'Title',exact:true});
    const save=page.getByRole('button',{name:'Save private draft',exact:true});
    if (address.pathname!==prefix+path || address.search || address.hash || !await field.isEditable() ||
        await field.evaluate(el=>el===document.activeElement) || !await save.isEnabled() ||
        await field.inputValue()!=='Keep verified DNS status when reopening Domains' ||
        !await page.getByText('draft · Revision 1',{exact:true}).isVisible()) throw Error('Invalid draft entry');
    const click=await field.evaluateHandle(el=>{
      const proof={clicked:false,focused:false};
      el.addEventListener('focus',e=>proof.focused=e.isTrusted,{once:true});
      el.addEventListener('click',e=>proof.clicked=e.isTrusted,{once:true});
      return proof;
    });
    await field.click({timeout:3000});
    const evidence=await click.jsonValue();
    if (!evidence.clicked || !evidence.focused || page.url()!==address.href ||
        !await field.evaluate(el=>el===document.activeElement) || !await field.isEditable() ||
        await field.inputValue()!=='Keep verified DNS status when reopening Domains') throw Error('Missing trusted draft focus');
    return {status:'ambiguous destination',path,focus:evidence};
  }
  if (action.reviewDraft && action.reviewDraft!=='decision') {
    const at=page.url();
    await draftReview();
    if (at!==page.url()) throw Error('Review draft left the page');
    return {status:'review draft edited',draft:action.reviewDraft};
  }
  if (action.restartReplacement) {
    const path='/dashboard/teams/product-engineering/connections/railway';
    const form=page.locator('form[aria-label="Railway workspace token"]');
    const before=new URL(page.url());
    const grant=()=>world?.access.byTeam.get('product-engineering')?.find(c=>c.id==='railway');
    const original=grant();
    const previous=JSON.stringify(original);
    if (before.pathname!==prefix+path || before.search!=='?replace=1' ||
        world?.access.replacementDraft!=='rejected' || world.access.reviews.size || original?.status!=='verified' ||
        original.railwayAccess?.workspaceName!=='Internal Platfolio' ||
        !(await page.locator('main').innerText()).includes('different Railway workspace'))
      throw Error('Expected rejected Railway replacement with previous access intact');
    const requests:number[]=[];
    for (const [link,to] of [[form.getByRole('link',{name:'Cancel',exact:true}),path],
        [page.getByRole('link',{name:'Replace token',exact:true}),path+'?replace=1']] as const) {
      const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
      if (!response || response.request().method()!=='GET' || response.status()!==200 ||
          page.url()!==before.origin+prefix+to || await page.locator('.workspace-error,[data-preview-error]').count())
        throw Error('Invalid replacement recovery');
      requests.push(response.status());
    }
    const input=form.locator('input[type=password]');
    await form.locator('button[type=submit]:enabled').waitFor({timeout:3000});
    if (!prefix) await input.fill('example-only-workspace');
    await input.blur();
    if (await input.inputValue()!=='example-only-workspace' || world.access.reviews.size ||
        previous!==JSON.stringify(grant())) throw Error('Replacement modified the prior grant');
    return {status:'replacement reopened',path:path+'?replace=1',requests};
  }
  if (action.dependencyVisit) {
    const event=action.dependencyVisit;
    const {source,destination,label}=dependencyVisits[event];
    const base=new URL(page.url()).origin+prefix;
    const path=catalog.screens[destination]!.url!;
    const live=page.getByRole('link',{name:label,exact:true});
    if (!world || !validVisit(world,event) || page.url()!==base+catalog.screens[source]!.url)
      throw Error('Wrong service source or binding');
    if (event==='queue' && !await page.getByRole('link',{name:'Workbench · Staging',exact:true}).isVisible() ||
        event==='cancel' && !await page.getByRole('button',{name:'Save draft',exact:true}).isVisible() ||
        event==='verified' && !await page.getByText('Sign-in verified. The credential is available in Railway · web.',{exact:true}).isVisible() ||
        event==='pending' && !await page.getByText('Access requested for Northline Identity. The provider must approve this environment.',{exact:true}).isVisible())
      throw Error('Missing source evidence for '+event);
    const notice=event==='moved'?await page.goto(base+'/fixtures/consumer-moved',{waitUntil:'load',timeout:5000}):null;
    if (event==='moved' && (notice?.status()!==200 || notice.request().method()!=='GET' || notice.request().redirectedFrom() ||
        !await page.getByRole('heading',{name:'Northline Identity 2 · 2.0.0 verified',exact:true}).isVisible() ||
        !await page.getByText('To adrian@studio.example',{exact:true}).isVisible() ||
        !await page.getByText('Product Engineering · Workbench · Staging',{exact:true}).isVisible()))
      throw Error('Missing successor migration notice');
    const reload=event==='verified'||event==='recheck';
    if (!reload) {
      const urls=await live.evaluateAll(els=>els.map(el=>(el as HTMLAnchorElement).href));
      const expected=(notice?base:new URL(page.url()).origin)+path;
      if (urls.length!==1 || urls[0]!==expected) {
        const start=urls[0]?[...expected].findIndex((v,i)=>v!==urls[0]![i]):-1;
        throw Error('Wrong dependency link '+event+' at '+start+' count '+urls.length+' got '+urls[0]?.slice(start<0?expected.length:start)+' expected '+expected.slice(start));
      }
    }
    const response=reload?await page.reload({waitUntil:'load',timeout:5000}):
      (await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),live.click({timeout:3000})]))[0];
    if (response?.status()!==200 || response.request().method()!=='GET' || response.request().redirectedFrom() ||
        page.url()!==base+path || await page.locator('[data-preview-error]').count()) throw Error('Invalid service arrival');
    if (event==='draft') {
      const form=page.locator('.service-draft-form');
      if (await form.locator('#service-name').inputValue()!=='Northline Identity' || await form.locator('#service-version').inputValue())
        throw Error('Expected Northline defaults before draft entry');
      await form.locator('#service-capability').fill('identity');
      await form.locator('#service-version').fill('2.1.0');
      await form.locator('#service-audience').selectOption('allowed_teams');
      await form.locator('#service-team-ids').fill('product-engineering');
      const description=form.locator('#service-description');
      await description.fill('Share verified sign-in with approved applications.');
      await description.blur();
      if (page.url()!==base+path || world.writes.size || !authorizedBinding(world,'requested'))
        throw Error('Draft entry changed the pending request');
    }
    if (reload && !await page.getByRole('link',{name:'Open app',exact:true}).isVisible() ||
        event==='pending' && !await live.isVisible() ||
        event==='successor' && await page.locator('select[name=replacementServiceId] option[value=successor]').count()!==1)
      throw Error('Service state changed unexpectedly');
    return {status:'ambiguous destination',path,requests:[...(notice?[notice.status()]:[]),response.status()],
      methods:[...(notice?[notice.request().method()]:[]),response.request().method()],dependency:event};
  }
  if (action.resumeObservation) {
    const blocked=action.resumeObservation==='identity-down';
    const path='/dashboard/'+(blocked?'changes':'operations')+'/resume-workbench-staging';
    const address=page.url();
    const button=page.getByRole('button',{name:blocked?'Resume saved deployment':'Retry lifecycle check',exact:true});
    if (address!==new URL(address).origin+prefix+path || await button.isVisible()!==blocked)
      throw Error('Unexpected initial resume controls');
    const response=await page.reload({waitUntil:'load',timeout:5000});
    if (response?.status()!==200 || response.request().redirectedFrom() || page.url()!==address ||
        (await button.isVisible() && await button.isEnabled())===blocked ||
        await page.locator('[data-preview-error]').count()) throw Error('Wrong resume blocker');
    return {status:'ambiguous destination',path,requests:[response.status()],methods:[response.request().method()]};
  }
  if (action.reviewObservation) {
    const address=page.url();
    const url=new URL(address);
    if (!world?.change || world.change.plan.blockers.length || world.change.approval || world.change.operation ||
        url.pathname!==prefix+'/dashboard/changes/'+world.change.plan.id || url.search || url.hash)
      throw Error('Unexpected change scope');
    const response=await page.reload({waitUntil:'load',timeout:5000});
    if (response?.status()!==200 || response.request().method()!=='GET' || response.request().redirectedFrom() ||
        page.url()!==address || await page.locator('[data-preview-error]').count())
      throw Error('Expected a direct read of the current plan');
    const heading=await page.locator('main h1').innerText();
    if (action.expectedHeading && heading!==action.expectedHeading) return {status:'wrong heading',heading};
    return {status:'plan reread',heading,path:url.pathname.slice(prefix.length),requests:[200],methods:['GET']};
  }
  if (action.teamBallot && action.teamBallot!=='save') {
    const url=new URL(page.url());
    const path=url.pathname.slice(prefix.length)+url.search;
    const heading=await page.locator('main h1').innerText();
    return {status:destination(action,path,heading),path,heading};
  }
  if (action.feedbackTask==='clarify') {
    const field=page.getByRole('textbox',{name:'Message',exact:true});
    if (await field.inputValue() || await page.locator('#kind').inputValue()!=='clarification')
      throw Error('Expected an empty clarification request');
    await field.fill('Does this also happen when you reopen the details without refreshing?');
  }
  if (action.feedbackTask==='acknowledge'||action.feedbackTask==='reopen') {
    const decision=page.getByRole('combobox',{name:'Decision',exact:true});
    if (!await decision.isVisible() || await decision.inputValue()!==action.feedbackTask)
      throw Error('Unexpected feedback decision');
    await decision.selectOption(action.feedbackTask);
  }
  if (action.candidateDeploymentId) {
    const input=page.getByRole('textbox',{name:'Verified staging operation ID',exact:true});
    if (!await input.isEditable() || await input.inputValue()) throw Error('Expected an empty staging operation ID');
    await input.fill(action.candidateDeploymentId);
  }
  if (action.approveCandidate) {
    const start=page.url();
    const main=page.locator('main');
    const approve=main.getByRole('button',{name:'Approve candidate',exact:true});
    if (!await main.getByText('Candidate 1 · DNS status verified on staging.',{exact:true}).isVisible() ||
        await main.locator('#listing').inputValue()!=='field-notes' ||
        await main.locator('#release').inputValue()!=='0.2.1') throw Error('Unexpected candidate before approval');
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),approve.click({timeout:3000})]);
    if (response?.status()!==200 || response.request().redirectedFrom()?.method()!=='POST' || page.url()!==start ||
        !await main.getByText('Candidate approved for release.',{exact:true}).isVisible())
      throw Error('Missing candidate approval');
    // The preview restores the published IDs on the approval redirect.
    // Re-enter the same details on the unmodified production form.
    if (!prefix) {
      if (await main.locator('#listing').inputValue() || await main.locator('#release').inputValue())
        throw Error('Unexpected prefilled release');
      await main.locator('#listing').fill('field-notes');
      await main.locator('#release').fill('0.2.1');
    }
    if (await main.locator('#listing').inputValue()!=='field-notes' || await main.locator('#release').inputValue()!=='0.2.1')
      throw Error('Wrong publication identifiers');
  }
  if (action.returnToShortlist) {
    const filtered=new URL(page.url());
    const form=page.locator('form.priority-filters');
    const name=world?.scenario==='priorities-search'?'q':'state';
    const value=name==='q'?'DNS':'delivered';
    if (filtered.searchParams.get(name)!==value || await form.locator('[name='+name+']').inputValue()!==value)
      return {status:'incorrect starting filter'};
    const back=page.getByRole('link',{name:'Proposal priorities',exact:true}).filter({visible:true});
    if (await back.count()!==1) return {status:'missing priorities navigation'};
    await back.click({timeout:3000});
    await page.waitForLoadState('load');
    if (page.url()!==filtered.origin+filtered.pathname || await form.locator('[name='+name+']').inputValue()!=='')
      return {status:'failed to return to unfiltered priorities'};
  }
  if (action.removalStep) {
    const start=page.url();
    await confirmRemoval(page,prefix,world,'workspace',action.removalStep);
    if (page.url()!==start) throw Error('Unexpected removal navigation');
    return {status:'confirmation edited',state:action.removalStep};
  }
  if (action.ballotStep) {
    const start=new URL(page.url());
    const invalid=world ? await editShortlist(page,world,action.ballotStep) : 'missing fixture';
    if (invalid || page.url()!==start.href || start.pathname.slice(prefix.length)+start.search!==catalog.screens[action.destination]?.url)
      return {status:'incorrect ballot draft',invalid};
    return {status:'ballot changed',state:action.ballotStep};
  }
  if (action.searchStep) {
    const invalid=world ? await searchStep(page,prefix,world,action.searchStep) : 'fixture';
    if (invalid) return {status:'wrong search transition',invalid};
    return {status:'reached',path:'/dashboard',state:action.searchStep};
  }
  if (action.searchTask || (action.control?.menu && world?.scenario.startsWith('search'))) {
    const invalid = world ? await leaveSearch(page,prefix,world) : 'fixture';
    if (invalid) return {status:'wrong search entry',invalid};
  }
  if (action.inspectPin) {
    const pin = world?.store.pins.find(p => p.id === action.inspectPin);
    if (!pin || pin.scope !== 'team') return {status:'missing owner pin'};
    const row = page.locator('main .workspace-list > li').filter({has:page.getByText(pin.package,{exact:true})});
    const panel = row.locator('details');
    if (!(await row.getByText(pin.version+' · Team',{exact:true}).isVisible()) ||
        await panel.getAttribute('data-activation') !== pin.id || await panel.evaluate(el=>el.hasAttribute('open')))
      return {status:'wrong initial package'};
    await panel.locator('summary').click({timeout:3000});
    await page.waitForURL(url=>url.searchParams.get('manage')===pin.id,{timeout:3000});
    if (!(await panel.getByRole('button',{name:'Review disable',exact:true}).isVisible()))
      return {status:'unavailable pin controls'};
  }
  if (action.accountStep==='unlink') {
    const url=new URL(page.url());
    const dialog=page.getByRole('dialog',{name:'Unlink hub account?',exact:true});
    await page.locator('astro-island[client="load"][ssr]').first().waitFor({state:'detached',timeout:5000});
    await dialog.getByRole('link',{name:'Cancel',exact:true}).and(page.locator(':focus')).waitFor({state:'visible',timeout:3000});
    if (!world?.account.federation.hubAccountLinked || url.pathname+url.search!==prefix+catalog.screens[action.destination]!.url ||
        !await dialog.getByRole('button',{name:'Unlink hub account'}).isVisible() ||
        !await dialog.getByRole('link',{name:'Cancel',exact:true}).evaluate(a=>a===document.activeElement))
      throw Error('Missing safe unlink review');
    return {status:'ambiguous destination',path:url.pathname.slice(prefix.length)+url.search};
  }
  if (action.resumeHub) {
    const before=new URL(page.url());
    const login='/sign-in?intent=launch-private';
    const button=page.getByRole('link',{name:'Deploy private Platfolio',exact:true});
    if (!world || world.installation.role!=='hub' || before.href!==before.origin+prefix+'/run-private' ||
        await button.getAttribute('href')!==login) throw Error('Unexpected launch intent');
    const [arrival]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),button.click()]);
    const redirect=arrival?.request().redirectedFrom();
    if (!arrival || arrival.status()!==200 || arrival.request().method()!=='GET' || !redirect ||
        redirect.redirectedFrom() || redirect.method()!=='GET' || redirect.url()!==before.origin+prefix+login ||
        (await redirect.response())?.status()!==303 || page.url()!==before.origin+prefix+'/dashboard' ||
        !await page.getByRole('heading',{name:'Private workspaces',exact:true}).isVisible() || world.writes.size)
      throw Error('Wrong returning hub destination '+JSON.stringify([page.url(),redirect?.url()]));
    return {status:'ambiguous destination',path:'/dashboard',requests:[303,200],methods:['GET','GET']};
  }
  if (action.cancelOnboarding) {
    const path='/dashboard/teams/fractalsynapse/seller';
    const start=page.url();
    const click=async(name:string)=>{
      const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),
        page.getByRole('button',{name,exact:true}).click({timeout:3000})]);
      const post=response?.request().redirectedFrom();
      if (response?.status()!==200 || response.request().method()!=='GET' || post?.method()!=='POST' ||
          post.redirectedFrom() || (await post.response())?.status()!==303) throw Error('Incorrect onboarding redirect '+name);
      return post;
    };
    await unconnectedSeller(page);
    const submitted=await click('Continue to Stripe');
    const handoff=new URL(page.url());
    if (submitted.url()!==start || new URLSearchParams(submitted.postData()??'').get('intent')!=='onboard' ||
        handoff.hostname!=='127.0.0.1' || handoff.pathname!==prefix+'/payments/onboard' || handoff.search || handoff.hash ||
        !await page.getByRole('heading',{name:'Connect seller account',exact:true}).isVisible())
      throw Error('Expected scoped local onboarding');
    const cancelled=await click('Cancel');
    if (cancelled.url()!==handoff.href || cancelled.postData() || page.url()!==start ||
        start!==new URL(start).origin+prefix+path) throw Error('Expected unchanged seller after cancellation');
    await unconnectedSeller(page);
    return {status:'ambiguous destination',path,methods:['POST','GET','POST','GET'],requests:[303,200,303,200],
      onboarding:['onboard','Cancel','not_connected']};
  }
  if (action.dockCondition) {
    const condition=await exerciseCondition(page,action.dockCondition);
    return {status:'reached',path:new URL(page.url()).pathname.slice(prefix.length),condition};
  }
  if (action.creditIntent) {
    const intent=await requestReview(page,action.creditIntent,prefix,prefix?new URL(page.url()).origin:world!.fundingOrigin);
    return {status:'reached',path:new URL(page.url()).pathname.slice(prefix.length),intent};
  }
  if (action.creditDraft) {
    const draft=await editCreditDraft(page,action.creditDraft,prefix);
    return {status:'reached',path:new URL(page.url()).pathname.slice(prefix.length),draft};
  }
  if (action.dockEntry) {
    const entry=await enterDock(page,action.dockEntry,prefix);
    return {status:'reached',path:new URL(page.url()).pathname.slice(prefix.length),entry};
  }
  if (action.dockStep) {
    const dock=await exerciseDock(page,action.dockStep);
    return {status:'reached',path:new URL(page.url()).pathname.slice(prefix.length),dock};
  }
  if (action.addressMail) {
    const base=new URL(page.url()).origin+prefix;
    const inbox=base+'/fixtures/address-mail';
    const path='/dashboard/account/emails';
    const row=page.locator('main .account-email-list li').filter({hasText:'alerts@studio.example'});
    if (page.url()!==base+path || await row.locator('input[name=emailId]').inputValue()!=='alerts')
      throw Error('Wrong email verification subject');
    const methods:string[]=[],requests:number[]=[];
    async function open(name:string,target:string,method:string) {
      const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),
        (method==='POST'?row.getByRole('button',{name,exact:true}):page.getByRole('link',{name,exact:true})).click({timeout:3000})]);
      const from=response?.request().redirectedFrom();
      if (!from || from.method()!==method || from.redirectedFrom() || (await from.response())?.status()!==303 ||
          from.url()!==(method==='POST'?base+path:inbox+'/confirm') || response?.status()!==200 ||
          response.request().method()!=='GET' || page.url()!==base+target)
        throw Error('Incorrect email verification redirect '+JSON.stringify([from?.url(),response?.status(),page.url()]));
      methods.push(from.method(),response.request().method());
      requests.push((await from.response())!.status(),response.status());
    }
    await open(action.control!.name,path+'?updated=verify','POST');
    if (!await page.getByText('Check this address for a verification link.',{exact:true}).isVisible())
      throw Error('Missing email verification request receipt');
    const mail=await page.goto(inbox,{waitUntil:'load'});
    if (mail?.status()!==200 || mail.request().redirectedFrom() ||
        !await page.getByText('To alerts@studio.example',{exact:true}).isVisible())
      throw Error('Missing address verification email');
    methods.push(mail.request().method());
    requests.push(mail.status());
    await open('Verify address',path+'?verified=alerts','GET');
    if (!await page.getByText('alerts@studio.example is verified.',{exact:true}).isVisible() ||
        await row.getByRole('button',{name:action.control!.name}).count())
      throw Error('Address was not verified');
    return {status:'ambiguous destination',path:path+'?verified=alerts',methods,requests};
  }
  if (action.accessStep==='queue') {
    const base=new URL(page.url()).origin+prefix;
    const path='/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies?requests=identity';
    if (!world || !authorizedBinding(world,'requested') || world.scenario!=='service-requested' ||
        page.url()!==base+'/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies?binding=access' ||
        !await page.getByText('Access requested for Northline Identity. The provider must approve this environment.',{exact:true}).isVisible())
      throw Error('Expected a pending access receipt');
    const message=await page.goto(base+'/fixtures/access-requested',{waitUntil:'load',timeout:5000});
    const link=page.getByRole('link',{name:action.control!.name,exact:true});
    if (message?.status()!==200 || message.request().redirectedFrom() ||
        !await page.getByRole('heading',{name:'Northline Identity access request',exact:true}).isVisible() ||
        !await page.getByText('To adrian@studio.example',{exact:true}).isVisible() ||
        !await page.getByText('Product Engineering · Workbench · Staging',{exact:true}).isVisible() ||
        await link.count()!==1 || await link.evaluate(el=>(el as HTMLAnchorElement).href)!==base+path)
      throw Error('Invalid binding notification '+message?.status());
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
    if (response?.status()!==200 || response.request().redirectedFrom() || response.request().method()!=='GET' ||
        page.url()!==base+path || !await page.getByRole('link',{name:'Workbench · Staging',exact:true}).isVisible())
      throw Error('Missing provider access queue '+page.url());
    return {status:'ambiguous destination',path,requests:[message.status(),response.status()],
      methods:[message.request().method(),response.request().method()]};
  }
  if (action.accessStep==='notify') {
    const base=new URL(page.url()).origin+prefix;
    const path='/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies?binding=access';
    if (!world || !authorizedBinding(world,'approved') || world.scenario!=='service-approve' ||
        page.url()!==base+'/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies?requests=identity&review=workbench' ||
        await page.getByRole('button',{name:'Approve Workbench · Staging',exact:true}).count())
      throw Error('Expected an approved Workbench request');
    const message=await page.goto(base+'/fixtures/access-approved',{waitUntil:'load',timeout:5000});
    const link=page.getByRole('link',{name:action.control!.name,exact:true});
    if (message?.status()!==200 || message.request().redirectedFrom() ||
        !await page.getByRole('heading',{name:'Northline Identity approved',exact:true}).isVisible() ||
        !await page.getByText('To adrian@studio.example',{exact:true}).isVisible() ||
        !await page.getByText('Product Engineering · Workbench · Staging',{exact:true}).isVisible() ||
        await link.count()!==1 || await link.evaluate(el=>(el as HTMLAnchorElement).href)!==base+path)
      throw Error('Invalid binding notification '+message?.status());
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
    if (response?.status()!==200 || response.request().redirectedFrom() || response.request().method()!=='GET' ||
        page.url()!==base+path || !await page.getByRole('button',{name:'Review and connect',exact:true}).isVisible())
      throw Error('Missing approved consumer access '+page.url());
    return {status:'ambiguous destination',path,requests:[message.status(),response.status()],
      methods:[message.request().method(),response.request().method()]};
  }
  if (action.checkpointReview || action.retainedStep) {
    const step=action.retainedStep;
    const refresh=step==='summary';
    const staging='/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle';
    const base=new URL(page.url()).origin+prefix;
    const pin={kind:'release',releaseId:'0.3.9',recipeDigest:'sha256:'+'f'.repeat(64),digest:'sha256:'+'9'.repeat(64)};
    const deployment=world?.deployments.entries.find(item=>item.id==='87f6a3fc-e332-4dd4-a094-128482dcf067');
    if (!world || page.url()!==base+staging || !deployment || deployment.state!=='succeeded' ||
        deployment.scope.appId!=='product-engineering-workbench' || deployment.scope.environment!=='staging' ||
        !isDeepStrictEqual(deployment.applied,pin) ||
        !world.teams.some(t=>t.id==='product-engineering' && t.role==='owner')) throw Error('Missing applied Workbench 0.3.9');
    if (action.checkpointReview) {
      const point=world.backups.points.find(p=>p.id==='previous');
      const target={...pin,releaseId:'0.3.8',digest:'sha256:'+'8'.repeat(64)};
      if (point?.status!=='verified' || point.scope.appId!==deployment.scope.appId ||
          point.scope.teamId!=='product-engineering' || point.scope.environment!=='staging' ||
          point.capturedAt!=='2026-12-23T14:41:00Z' || !isDeepStrictEqual(point.pin,target))
        throw Error('Missing previous verified Workbench checkpoint');
      const address=staging+'?point=previous';
      const open=page.getByRole('link',{name:'Review point',exact:true}).and(page.locator('a[href="'+address+'"]'));
      const [evidence]=await Promise.all([page.waitForNavigation({waitUntil:'load'}),open.click()]);
      const review=page.getByRole('button',{name:'Review checkpoint restore',exact:true});
      const form=page.locator('form[method=post]').filter({has:review});
      if (evidence?.status()!==200 || evidence.request().redirectedFrom() || page.url()!==base+address ||
          !await page.locator('main').getByText(target.digest,{exact:true}).isVisible() ||
          await form.locator('[name=pin]').inputValue()!==pin.digest || !await review.isEnabled())
        throw Error('Missing verified point or current applied digest');
      const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load'}),review.click()]);
      const post=response?.request().redirectedFrom();
      const path='/dashboard/changes/restore-previous-workbench-staging';
      if (response?.status()!==200 || page.url()!==base+path || !post || post.redirectedFrom() ||
          post.url()!==base+address || post.method()!=='POST' || (await post.response())?.status()!==303 ||
          new URLSearchParams(post.postData()??'').get('pin')!==pin.digest)
        throw Error('Wrong checkpoint review submission');
      const plan=world.change?.plan;
      if (!prefix && (!plan || plan.id!=='restore-previous-workbench-staging' || plan.action!=='restore' ||
          plan.scope.appId!==point.scope.appId || plan.scope.environment!=='staging' || plan.scope.teamId!=='product-engineering' ||
          !isDeepStrictEqual(plan.expected,pin) || !isDeepStrictEqual(plan.proposed,target) ||
          world.change?.approval || world.change?.operation)) throw Error('Expected an unapproved 0.3.8 restore');
      return {status:'ambiguous destination',path,checkpoint:point.capturedAt,
        requests:[evidence.status(),303,response.status()],methods:[evidence.request().method(),post.method(),response.request().method()]};
    }
    const link=page.getByRole('navigation',{name:'Environment navigation'}).getByRole('link',{name:'Lifecycle',exact:true});
    const key=step==='stop'?'stop_keep_data':'resume';
    const button=page.getByRole('button',{name:step==='stop'?'Review stop with data retained':'Review resume',exact:true});
    const form=page.locator('form[method=post]').filter({has:button});
    if (await button.getAttribute('value',{timeout:2000})!==key ||
        await form.locator('[name=pin]').inputValue()!==pin.digest ||
        await page.getByRole('heading',{name:'Latest lifecycle activity',exact:true}).isVisible()!==(step!=='stop') ||
        await page.locator('.retained-lifecycle').getByText('PostgreSQL · workbench-staging',{exact:true}).isVisible()!==refresh ||
        refresh && await link.getAttribute('href')!==staging) throw Error('Unexpected lifecycle entry '+step);
    const path=refresh?staging:'/dashboard/changes/'+step+'-workbench-staging';
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),(refresh?link:button).click({timeout:3000})]);
    if (response?.status()!==200 || page.url()!==base+path) throw Error('Wrong retained review '+page.url());
    const previous=response.request().redirectedFrom();
    if (refresh) {
      if (previous || !await button.isVisible() || !await page.getByRole('heading',{name:'Latest lifecycle activity'}).isVisible() ||
          await page.locator('.retained-lifecycle').getByText('Retained storage',{exact:true}).count() ||
          world.change?.operation?.state!=='succeeded' || world.change.environment.state!=='stopped' ||
          !world.change.operation.evidence.some(e=>e.link?.rel==='retained-volume' && e.reference==='PostgreSQL · workbench-staging'))
        throw Error('Lost retained volume or unexpected review');
    } else {
      if (!previous || previous.redirectedFrom() || previous.url()!==base+staging ||
          previous.method()!=='POST' || (await previous.response())?.status()!==303) throw Error('Missing review request');
      const raw=new URLSearchParams(previous.postData()??'');
      if (raw.get('lifecycleAction')!==key || raw.get('pin')!==pin.digest) throw Error('Unexpected submitted release');
      const plan=world.change?.plan;
      if (!prefix && (!plan || plan.action!==key || plan.scope.teamId!=='product-engineering' ||
          plan.scope.appId!=='product-engineering-workbench' || plan.scope.environment!=='staging' ||
          world.change?.approval || world.change?.operation || !isDeepStrictEqual(plan.expected,pin) ||
          !isDeepStrictEqual(plan.proposed,pin))) throw Error('Missing unapproved retained plan');
    }
    return {status:'ambiguous destination',path,retainedStep:step,requests:previous?[303,response.status()]:[response.status()],
      methods:previous?[previous.method(),response.request().method()]:[response.request().method()]};
  }
  if (action.issuerNotice) {
    const {notices,noticePath}=await import('../../../fixtures/runtime/issuer-notices.ts');
    const [required,site,label,step]=notices[action.issuerNotice];
    const path=noticePath(action.issuerNotice);
    const base=new URL(page.url()).origin+prefix;
    const address=base+path+(step==='hub' && !prefix?'&'+new URLSearchParams({
      platfolio_hub_sign_in:'1',state:'x'.repeat(43),redirect_uri:base+'/callback',
    }):'');
    const start=prefix?'/sign-in'+(required==='private'?'?step=private':''):'/realms/platfolio/design/'+required;
    if (page.url()!==base+start || !await page.locator('#kc-form-login #kc-login').isVisible() ||
        await page.locator('#social-github:visible,#platfolio-hub-link:visible').count()) throw Error('Wrong initial realm');
    const mail=await page.goto(base+'/fixtures/issuer-mail/'+action.issuerNotice,{timeout:5000});
    const link=page.getByRole('link',{name:label,exact:true});
    if (mail?.status()!==200 || mail.request().redirectedFrom() ||
        !await page.getByRole('heading',{name:site,exact:true}).isVisible() ||
        !await page.getByText('To reviewer@example.test',{exact:true}).isVisible() ||
        await link.count()!==1 || await link.evaluate(el=>(el as HTMLAnchorElement).href)!==address)
      throw Error('Invalid installation notification');
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
    if (response?.status()!==200 || response.request().redirectedFrom() || page.url()!==address ||
        !await page.locator('#kc-page-title').isVisible()) throw Error('Wrong realm destination');
    if (step==='unavailable') {
      if (!await page.getByText('This workspace cannot send recovery mail. Contact the local owner to restore mail delivery.',{exact:true}).isVisible() ||
          await page.locator('input[type=password],#kc-reset-password-form').count()) throw Error('Missing recovery outage');
    } else if (!await page.locator('#kc-form-login #kc-login').isVisible() ||
        await page.locator('#social-github').isVisible()!==['github','provider'].includes(step) ||
        await page.locator('#platfolio-hub-link').isVisible()!==(step==='hub') ||
        await page.locator('#kc-form-login input[type=password]').inputValue()!=='' ||
        step!=='github' && await page.locator('#kc-register').count()) throw Error('Wrong provider options '+step);
    if (step==='hub' && await page.locator('#platfolio-hub-link').evaluate(el=>(el as HTMLAnchorElement).href)!==
        new URL(page.url()).origin+'/sign-in?method=hub&state='+'x'.repeat(43)) throw Error('Invalid hub callback');
    return {status:'ambiguous destination',path,issuerNotice:action.issuerNotice,requests:[mail.status(),response.status()],
      methods:[mail.request().method(),response.request().method()]};
  }
  if (action.receiptCopy) {
    const {copyReceipt}=await import('./registry-transfer.ts');
    return {...await copyReceipt(page,prefix,action.receiptCopy,world)};
  }
  if (action.composeDeployment) {
    const path=catalog.screens[action.destination]!.url!;
    const base=new URL(page.url()).origin+prefix;
    const entry=world?.deployments.entries.find(d=>d.id==='field-notes-staging');
    if (world?.scenario!=='field-source' || entry?.scope.teamId!=='product-engineering' ||
        entry.scope.appId!=='product-engineering-field-notes' || entry.scope.environment!=='staging' ||
        entry.state!=='succeeded' || entry.applied?.sourceCommit!=='381f7ac' ||
        entry.applied.images?.[0]?.digest!=='sha256:'+'d'.repeat(64)) throw Error('Wrong applied Compose record');
    const requests:number[]=[];
    const methods:string[]=[];
    for (const [label,target] of [['Deployment history',path.slice(0,path.lastIndexOf('/'))],['View deployment',path]] as const) {
      const link=page.getByRole('link',{name:label,exact:true});
      // Product links are root-relative. The design adapter scopes the navigation to its session.
      if (await link.count()!==1 || await link.getAttribute('href')!==target)
        throw Error('Missing unique Compose link '+label+' '+JSON.stringify(await link.evaluateAll(links=>links.map(a=>a.getAttribute('href')))));
      const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
      if (response?.status()!==200 || response.request().redirectedFrom() || page.url()!==base+target)
        throw Error('Wrong Compose destination '+label);
      requests.push(response.status());
      methods.push(response.request().method());
    }
    return {status:'ambiguous destination',path,requests,methods,commit:entry.applied.sourceCommit};
  }
  if (action.receiptEvent) {
    const {label,path,repository}=receiptEvents[action.receiptEvent];
    const base=new URL(page.url()).origin+prefix;
    const start=catalog.screens[buyerSource(action.receiptEvent)]!.url;
    const applied=action.receiptEvent==='applied';
    if (applied && !world?.editions.receipts.some(r=>r.id==='field-021' && r.orderId==='PF-1048' &&
        r.pin.releaseId==='0.2.1' && r.teamId==='product-engineering')) throw Error('Missing Field Notes purchase');
    if (page.url()!==base+start) throw Error('Unexpected buyer entry');
    const message=await page.goto(base+'/fixtures/receipt-event?event='+action.receiptEvent,{timeout:5000});
    const link=page.getByRole('link',{name:label,exact:true});
    if (applied && !await page.getByText(world!.editions.receipts.find(r=>r.id==='field-021')!.pin.images![0]!.digest,{exact:true}).isVisible())
      throw Error('Missing verified Field Notes image');
    if (message?.status()!==200 || message.request().redirectedFrom() ||
        !await page.getByRole('heading',{name:'Product Engineering',exact:true}).isVisible() ||
        !await page.getByText('To adrian@studio.example',{exact:true}).isVisible() ||
        !await page.getByText(applied || action.receiptEvent==='issued'?'Field Notes 0.2.1 · registry.example/field-021':'Field Notes 0.2.3 · '+repository+'/field-023',{exact:true}).isVisible() ||
        !await page.getByText(applied?'PF-1048 · Staging verified':action.receiptEvent==='issued'?'PF-1048 · Purchase synchronized. Registry copy pending.':'PF-1048 · Field Notes 0.2.1 remains available offline.',{exact:true}).isVisible() ||
        await link.count()!==1 || await link.evaluate(el=>(el as HTMLAnchorElement).href)!==base+path)
      throw Error('Invalid buyer notification');
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
    if (response?.status()!==200 || response.request().redirectedFrom() || page.url()!==base+path)
      throw Error('Wrong buyer record');
    return {status:'ambiguous destination',path,requests:[message.status(),response.status()],
      methods:[message.request().method(),response.request().method()]};
  }
  if (action.decisionNotice || action.ownerObservation || action.settingNotice || action.providerNotice || action.sourceNotice || action.sellerNotice) {
    const event=(action.decisionNotice??action.ownerObservation??action.settingNotice??action.providerNotice??action.sourceNotice??action.sellerNotice)!;
    const record=world && activityReceipt(world,event);
    if (!record || !world || world.writes.size) throw Error('Missing independent decision');
    const {label,path,scope,subject,reference,summary,digest}=record;
    const base=new URL(page.url()).origin+prefix;
    const message=await page.goto(base+'/fixtures/team-activity?event='+event,{timeout:5000});
    const link=page.getByRole('link',{name:label,exact:true});
    if (message?.status()!==200 || message.request().redirectedFrom() ||
        !await page.getByRole('heading',{name:subject,exact:true}).isVisible() ||
        !await page.getByText('To adrian@studio.example',{exact:true}).isVisible() ||
        !await page.getByText(scope,{exact:true}).isVisible() ||
        !await page.getByText(reference,{exact:true}).isVisible() ||
        !await page.getByText(summary,{exact:true}).isVisible() ||
        await link.count()!==1 || await link.evaluate(el=>(el as HTMLAnchorElement).href)!==base+path)
      throw Error('Invalid team notification '+event);
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
    if (response?.status()!==200 || response.request().redirectedFrom() || response.request().method()!=='GET' ||
        page.url()!==base+path || await page.locator('[data-preview-error]').count() ||
        activityReceipt(world,event)?.digest!==digest || world.writes.size)
      throw Error('Invalid decision arrival '+event+' '+response?.status());
    const prepared:string[]=[];
    if (event==='hosting-defaults' || event==='hosting-image-source') {
      const editor=page.locator('form.hosting-editor');
      if (!await editor.isVisible() || await editor.locator('[name=revision]').inputValue()!=='1' ||
          reference!=='product-engineering-studio-web/staging · '+await editor.locator('[name=definitionDigest]').inputValue())
        throw Error('Wrong hosting definition');
      if (event==='hosting-defaults') {
        if (!await editor.getByText('Defaults from platfolio/hosting.yaml',{exact:true}).isVisible())
          throw Error('Expected maintainer hosting defaults');
        prepared.push('platfolio/hosting.yaml');
      } else {
        const image=editor.locator('#hosting-service-web select[name$="-imageSource"]');
        if (!await image.isVisible() || await image.inputValue()!=='' ||
            !isDeepStrictEqual(await image.locator('option').allTextContents(),
              ['From Compose','Build in GitHub Actions','Publisher’s release image']))
          throw Error('Expected Compose image source and both overrides');
        await image.selectOption({label:'From Compose'});
        if (await image.inputValue()!=='' || world.writes.size) throw Error('Unexpected saved override');
        prepared.push('web · From Compose');
      }
    }
    if (event==='review-stage-field-notes-022-ready-to-apply') {
      const {stagingPins}=await import('../../../fixtures/operations/editions.ts');
      const pins=stagingPins(world);
      const plan=world.incidentPlans.get('stage-field-notes-022');
      if (!pins || plan?.approval || plan?.operation || plan?.plan.action!=='stage_release' ||
          plan.plan.scope.appId!=='product-engineering-field-notes' || plan.plan.scope.environment!=='staging' ||
          !await page.getByRole('button',{name:'Approve staging update',exact:true}).isVisible() ||
          !plan.plan.changes.includes('Keep production pinned to 0.2.1.') ||
          await page.locator('form:has(button[type=submit]) input[name=digest]').inputValue({timeout:2000})!==digest)
        throw Error('Expected an unapproved staging review retaining both acquired versions');
      prepared.push(...pins);
    }
    if (event==='job-export-workbench-staging-package-ready') {
      const {operationRevision}=await import('../../../../apps/web/src/server/decision.ts');
      const archived=world.incidentPlans.get('export-workbench-staging');
      const job=archived?.operation;
      const handover=archived?.plan.handover;
      if (!job || job.state!=='waiting' || job.action!=='handover_app' || job.planId!==job.id ||
          job.scope.teamId!=='product-engineering' || job.scope.environment!=='staging' ||
          job.scope.appId!=='product-engineering-workbench' || archived?.approval?.digest!==digest ||
          handover?.source.kind!=='release' || handover.source.version!=='0.2.1' ||
          handover.recipientId!=='sam' || handover.destination!=='Studio recovery workspace' ||
          handover.images.length!==1 || await page.locator('#handover-image-0').innerText()!==handover.images[0]!.digest ||
          !await page.getByText('Ready to verify',{exact:true}).isVisible() ||
          !await page.getByText('0.2.1',{exact:true}).isVisible())
        throw Error('Expected the approved waiting handover with the original release and registry digest');
      const revision=operationRevision(job);
      if (revision===operationRevision({...job,state:'verifying'}) ||
          await page.locator('[data-handover-revision]').getAttribute('data-handover-revision')!==revision)
        throw Error('Expected the waiting worker revision');
      prepared.push('waiting:'+revision,handover.images[0]!.digest);
    }
    if (action.sourceNotice && action.sourceNotice!=='field-published') {
      const {follow:prepare}=await import('./reach.ts');
      await prepare(page,catalog.screens[action.destination]!,prepared,async()=>{throw Error('Unexpected ballot')});
      if (!prepared.includes('Edit displayName') || page.url()!==base+path || world.writes.size)
        throw Error('Expected unsaved source draft '+prepared);
    }
    const checks:string[]=[];
    if (/^job-export-workbench-staging-(destination-checklist|cutover-checklist|destination-checks-complete)$/.test(event)) {
      const form=page.locator('#handover-verification');
      if (!await form.isVisible() || await form.locator('input:checked').count()) throw Error('Unexpected prior verification');
      await form.locator('[name=images]').check();
      checks.push('images');
      if (!event.endsWith('destination-checklist')) {
        await form.locator('[name=data]').check();
        checks.push('data');
        for (const field of ['identity','dependencies']) {
          await form.locator('select[name='+field+']').selectOption('confirmed');
          checks.push(field);
        }
      }
      if (event.endsWith('checks-complete')) {
        await form.locator('[name=health]').check();
        checks.push('health');
      }
      await page.mouse.move(0,0);
      await form.evaluate(element=>{
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        for (let p:Element|null=element;p;p=p.parentElement) if (p.scrollTop) p.scrollTo({top:0,behavior:'instant'});
      });
    }
    return {status:'ambiguous destination',path,requests:[message.status(),response.status()],
      methods:[message.request().method(),response.request().method()],prepared,decision:{digest,reference,scope,checks}};
  }
  if (action.agentNotice) {
    const {label,path,source}=notices[action.agentNotice];
    const base=new URL(page.url()).origin+prefix;
    const start=catalog.screens[source]!.url;
    if (page.url()!==base+start) throw Error('Unexpected agent entry');
    const message=await page.goto(base+'/fixtures/agent-notice?event='+action.agentNotice,{timeout:5000});
    const link=page.getByRole('link',{name:label,exact:true});
    if (message?.status()!==200 || message.request().redirectedFrom() ||
        !await page.getByRole('heading',{name:'Product Engineering',exact:true}).isVisible() ||
        !await page.getByText('To adrian@studio.example',{exact:true}).isVisible() ||
        !await page.getByText('Studio Web · Staging · GR-061',{exact:true}).isVisible() ||
        !await page.getByText(decisionScenarios[notices[action.agentNotice].scenario].note,{exact:true}).isVisible() ||
        await link.count()!==1 || await link.evaluate(el=>(el as HTMLAnchorElement).href)!==base+path)
      throw Error('Invalid agent notification');
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
    if (response?.status()!==200 || response.request().redirectedFrom() || page.url()!==base+path)
      throw Error('Wrong agent record');
    return {status:'ambiguous destination',path,requests:[message.status(),response.status()],
      methods:[message.request().method(),response.request().method()]};
  }
  if (action.recoveryAlert) {
    const {recoveryAlerts}=await import('../../../fixtures/operations/rollback-alert.ts');
    const [label,path]=recoveryAlerts[action.recoveryAlert];
    const base=new URL(page.url()).origin+prefix;
    const start='/dashboard/teams/product-engineering/apps/workbench'+
      (action.recoveryAlert.startsWith('worker-')?'/environments/staging/dependencies':'');
    if (page.url()!==base+start)
      throw Error('Wrong team application at recovery entry');
    const message=await page.goto(base+'/fixtures/recovery-alert?event='+action.recoveryAlert,{timeout:5000});
    const link=page.getByRole('link',{name:label,exact:true});
    if (action.recoveryAlert && ['worker-backup','worker-checkpoint','worker-restore','worker-recovered'].includes(action.recoveryAlert) &&
        !await page.getByText('Starter Worker · Staging · Railway · job-data',{exact:true}).isVisible())
      throw Error('Wrong worker recovery volume');
    if (message?.status()!==200 || message.request().redirectedFrom() ||
        !await page.getByRole('heading',{name:'Product Engineering',exact:true}).isVisible() ||
        !await page.getByText('To adrian@studio.example',{exact:true}).isVisible() ||
        await link.count()!==1 || await link.evaluate(el=>(el as HTMLAnchorElement).href)!==base+path)
      throw Error('Invalid incident notification');
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
    if (response?.status()!==200 || response.request().redirectedFrom() || page.url()!==base+path)
      throw Error('Wrong incident record');
    return {status:'ambiguous destination',path,requests:[message.status(),response.status()],
      methods:[message.request().method(),response.request().method()]};
  }
  if (action.notification==='saved-platforms') {
    const before=new URL(page.url());
    const base=before.origin+prefix;
    const path='/dashboard/teams/product-engineering/marketplace';
    const target=path+'?view=platforms';
    if (before.href!==base+path || world?.scenario!=='private-marketplace' ||
        world.installation.role!=='spoke' || catalog.screens[action.destination]?.url!==target)
      throw Error('Wrong saved marketplace context');
    const message=await page.goto(base+'/fixtures/saved-platforms',{waitUntil:'load',timeout:5000});
    const link=page.getByRole('link',{name:action.control!.name,exact:true});
    if (message?.status()!==200 || message.request().redirectedFrom() ||
        !await page.getByRole('heading',{name:'Product Engineering',exact:true}).isVisible() ||
        !await page.getByText('To adrian@studio.example',{exact:true}).isVisible() ||
        await link.count()!==1 || await link.evaluate(el=>(el as HTMLAnchorElement).href)!==base+target)
      throw Error('Wrong recipient or saved team URL '+page.url()+' '+message?.status());
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
    if (response?.status()!==200 || response.request().redirectedFrom() || response.request().method()!=='GET' ||
        page.url()!==base+target) throw Error('Saved marketplace view lost team or query');
    return {status:'ambiguous destination',path:target,requests:[message.status(),response.status()],
      methods:[message.request().method(),response.request().method()]};
  }
  if (action.replaceRelay) {
    const admin='/dashboard/administration';
    const operation='/dashboard/operations/verify-mail-1?from=administration';
    const host=page.locator('[data-smtp-settings] input[name=host]');
    if (await host.inputValue()!=='mail.studio.example') throw Error('Missing unsaved relay edit');
    await host.fill('relay.studio.example');
    await paymentDocument(page,page.getByRole('button',{name:'Verify and save relay',exact:true}));
    const url=new URL(page.url());
    if (url.pathname+url.search!==prefix+operation ||
        !await page.getByRole('heading',{name:'Mail relay verified',exact:true}).isVisible() ||
        !await page.getByText('Your installation sent the verification email and saved the relay.',{exact:true}).isVisible())
      throw Error('Wrong relay receipt '+url.pathname+url.search);
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),
      page.getByRole('link',{name:'Open Administration',exact:true}).click({timeout:3000})]);
    if (response?.status()!==200 || response.request().redirectedFrom() || response.request().method()!=='GET' ||
        page.url()!==url.origin+prefix+admin || await host.inputValue()!=='relay.studio.example')
      throw Error('Replacement not retained in Administration');
    return {status:'relay replaced',path:admin,methods:['POST','GET','GET'],requests:[303,200,200]};
  }
  if (action.saveListing) {
    const draft=world && fieldHistory(world,'draft');
    const summary='Collect research and decisions with your team.';
    if (world?.scenario!=='edition-edit' || !draft || draft.listing.summary===summary || world.writes.size)
      throw Error('Missing original Field Notes draft');
    const before=structuredClone(draft);
    const form=page.locator('form').filter({has:page.getByRole('button',{name:'Save listing',exact:true})});
    if (await form.locator('input[name=revision]').inputValue()!=='"1"') throw Error('Wrong listing revision');
    await form.locator('[name=summary]').fill(summary);
    await paymentDocument(page,form.getByRole('button',{name:'Save listing',exact:true}));
    if (webResult) await webResult;
    const after=fieldHistory(world,'draft');
    if (!after || !isDeepStrictEqual(before.releases,after.releases) || after.listing.summary!==summary ||
        before.listing.title!==after.listing.title || before.listing.slug!==after.listing.slug ||
        new URL(page.url()).pathname!==prefix+listingPath || new URL(page.url()).search ||
        !await page.getByText(summary,{exact:true}).isVisible()) throw Error('Unexpected saved listing or release change');
    return {status:'ambiguous destination',path:listingPath,methods:['POST','GET'],requests:[303,200]};
  }
  if (action.studioMail) {
    const before=new URL(page.url());
    const kind=action.studioMail;
    const {path,scenario,label}=studioMail[kind];
    const initial=kind==='initial';
    const admin=kind==='checked' || kind==='verified' || kind==='local';
    const listing=scenario.startsWith('edition-');
    if (world?.scenario!==scenario || before.pathname!==prefix+'/fixtures/studio-mail/'+kind ||
        !await page.getByText(sandboxNotice(kind)?sandboxMail[kind].record:harborNotice(kind)?harborMail[kind].record:releaseNotice(kind)?releaseMail[kind].record:acquisitionNotice(kind)?acquisitionMail[kind].record:kind==='workbench'?'Running application · product-engineering-workbench':(kind==='team-backups'||kind==='publication'||kind==='removed-directory'||kind==='publisher-directory'||kind==='treedx'||kind==='buyer-statement'||kind==='active-grant')?studioMail[kind].record:buyerNotice(kind)?buyerRecord(kind):eligibilityNotice(kind)?eligibilityMail[kind].record:kind==='seller-not-connected'?'No offers or settlements':sellerHistoryNotice(kind)?ledger:fleetNotice(kind)?fleetRecord(world,kind)??'Missing fleet record':launchNotice(kind)?launchRecord(world,kind)??'Missing launch receipt':billingNotice(kind)?statement(kind).record:supportNotice(kind)?supportMail[kind].record:domainNotice(kind)?domainContext(kind).hostname+' · '+domainContext(kind).summary:kind==='owner-invitation'?'Initial access · studio.example':reviewerNotice(kind)?reviewerMail[kind].artifact:connectionNotice(kind)?connectionScope(kind).team+' · '+connectionScope(kind).status:packageNotice(kind)?'Saved installation record · '+packageContext(kind).team:kind==='preferences'?'Review account alerts before linking hub sign-in':admin?adminCaption[kind]:listing?kind+' · 0.2.3 · 0.2.1 · 0.2.0':initial?'Provisioning verified · No keys issued':'workbench/web · build-key · Pull only',{exact:true}).isVisible())
      throw Error('Wrong registry notification');
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),
      page.getByRole('link',{name:label,exact:true}).click({timeout:3000})]);
    if (response?.status()!==200 || response.request().redirectedFrom() || response.request().method()!=='GET' ||
        page.url()!==(prefix?before.origin+prefix:world.installation.origin)+path ||
        world.writes.size || (sandboxNotice(kind)?world.scenario!==sandboxMail[kind].scenario:harborNotice(kind)?world.scenario!==harborMail[kind].scenario:releaseNotice(kind)?world.scenario!==releaseMail[kind].scenario:acquisitionNotice(kind)?world.editions.teamId!=='product-engineering':kind==='publication'?world.installation.id!=='studio':
          kind==='team-backups'?world.installation.id!=='studio'||!world.owner:
          kind==='removed-directory'?world.installation.id!=='hub'||!world.owner:
          kind==='publisher-directory'?world.installation.id!=='studio'||world.editions.teamId!=='fractalsynapse':kind==='workbench'?world.installation.id!=='studio':kind==='active-grant'?world.installation.id!=='studio'||world.admin.keys.length!==0:kind==='treedx'?world.installation.id!=='hub'||world.editions.mode!=='hub-tagged'||world.editions.pullRefused:(kind==='buyer-statement' || buyerNotice(kind))?world.installation.id!=='hub' || world.commerce.teamId!=='harbor-studio':eligibilityNotice(kind)?world.installation.id!=='hub' || world.teams.length!==0:sellerHistoryNotice(kind)?world.installation.id!=='hub' || world.commerce.mode!==kind:fleetNotice(kind)?world.installation.id!=='hub' || !fleetRecord(world,kind):launchNotice(kind)?world.installation.id!=='hub' || !launchRecord(world,kind):billingNotice(kind)?world.installation.id!=='hub' || world.commerce.mode!==kind:supportNotice(kind) ? world.installation.id!=='studio' || 'triage-'+world.triage.mode!==scenario : domainNotice(kind) ? world.installation.id!=='studio' || 'domains-'+world.domains.mode!==scenario : kind==='owner-invitation' ? world.owner?.setup.currentStep!=='verify_mail' : kind==='pairing'?world.installation.role!=='hub' || world.admin.pairing.state!=='pending' : reviewerNotice(kind) ? world.installation.role!=='hub' || world.editions.mode!==kind : connectionNotice(kind) ? world.installation.role!==(connectionScope(kind).hub?'hub':'spoke') : packageNotice(kind) ? world.store.teamId!==packageContext(kind).team :
          kind==='preferences' ?
          !!world.owner || !await page.getByRole('link',{name:'Edit Outage opened rule',exact:true}).isVisible() :
          admin ? kind==='local' ?
          !await page.getByRole('link',{name:'Review enabling',exact:true}).isVisible() :
          (await page.locator('[data-region=outcome]').innerText({timeout:3000})).trim()!==adminCaption[kind] :
        listing ? !await page.getByText(kind[0]!.toUpperCase()+kind.slice(1),{exact:true}).first().isVisible() ||
          (kind==='draft')!==await page.getByRole('button',{name:'Save listing',exact:true}).isVisible() :
        await page.locator('.registry-key-row').count()!==(initial?0:1) ||
        (initial ? !await page.getByText('No workspace keys yet.',{exact:true}).isVisible() :
          await page.getByRole('textbox',{name:'Image repository',exact:true}).inputValue({timeout:3000})!=='workbench/web' ||
          !await page.getByRole('link',{name:'Review rotation',exact:true}).isVisible())))
      throw Error('Wrong Studio history '+page.url());
    if (domainNotice(kind)) {
      const {hostname,state,environment}=domainContext(kind);
      const check=page.getByRole('button',{name:'Check DNS now',exact:true});
      if (!await page.getByRole('link',{name:'Add custom domain',exact:true}).isVisible() ||
          (state!=='absent')!==await check.isVisible() ||
          world.domains.items.some(row=>row.hostname!==hostname) ||
          !await page.locator('main').getByRole('link',{name:environment==='production'?'Production':'Staging',exact:true}).isVisible())
        throw Error('Wrong team domain context');
      if (kind==='domain-records') {
        for (const label of ['CNAME value for preview','TXT value for _verify']) {
          const copy=page.getByRole('button',{name:'Copy '+label,exact:true});
          if (!await copy.isVisible() || !await copy.isEnabled()) throw Error('Unavailable DNS record');
        }
      } else if (kind==='domain-verified') {
        if (!await page.getByText('Cloudflare · DNS records, certificate and application endpoint verified.',{exact:true}).isVisible())
          throw Error('Missing Cloudflare verification');
      } else if (kind==='domain-railway' || kind==='domain-starter') {
        const starter=kind==='domain-starter';
        const name=starter?hostname:'studio.host.example';
        const links=page.getByRole('link',{name,exact:true});
        if (await links.count()!==(starter?2:1)) throw Error('Incorrect number of active address links');
        for (const link of await links.all()) {
          if (!await link.isVisible() || await link.evaluate(a=>(a as HTMLAnchorElement).href)!=='https://'+name+'/')
            throw Error('Incorrect active address');
        }
        if (starter && !await page.getByRole('region',{name:'Verification for '+hostname,exact:true})
            .getByRole('link',{name,exact:true}).isVisible()) throw Error('Missing verified Starter Web address');
      } else {
        if (!await page.getByRole('button',{name:'Authorize studio.example',exact:true}).isVisible() ||
            !await page.getByRole('button',{name:'Use manual DNS',exact:true}).isVisible())
          throw Error('Missing DNS provider choice');
        if (state==='failed' && !await page.getByText(kind==='domain-wrong-zone'?
            'The selected zone does not contain this hostname.':'The provider could not verify these records.',{exact:true}).isVisible())
          throw Error('Missing provider blocker');
      }
    } else if (kind==='owner-invitation') {
      if (!await page.getByRole('heading',{name:'Set your workspace password',exact:true}).isVisible() ||
          !await page.getByRole('button',{name:'Set password',exact:true}).isVisible() ||
          await page.locator('main input[type=password]').count()!==2)
        throw Error('Missing private owner setup');
      for (const name of ['password','confirm']) {
        const field=page.locator('main input[type=password][name='+name+'][required][autocomplete=new-password]');
        if (await field.inputValue() || await field.getAttribute('minlength')!=='12') throw Error('Unexpected password prefill');
      }
    } else if (kind==='publication') {
      const deployment=world.deployments.entries.find(d=>d.id==='field-notes-staging');
      if (deployment?.applied?.sourceCommit!=='381f7ac' || deployment.state!=='succeeded' ||
          deployment.applied.images?.[0]?.digest!=='sha256:'+'d'.repeat(64) ||
          !await page.getByRole('link',{name:'Open environment',exact:true}).isVisible() ||
          !(await page.locator('main').innerText()).includes('381f7ac'))
        throw Error('Missing verified staging build for publication');
      return {status:'ambiguous destination',path,methods:[response.request().method()],requests:[response.status()],
        publicationCommit:deployment.applied.sourceCommit};
    } else if (sandboxNotice(kind)) {
      const host=page.locator('main input[name=hostname]');
      if (kind==='sandbox-host') {
        if (await host.inputValue()!=='' || await page.getByRole('button',{name:'Check DNS now'}).count()) throw Error('Unexpected attached hostname');
        await host.fill('studio.example.test');
        if (await host.inputValue()!=='studio.example.test') throw Error('Missing requested hostname');
      } else {
        if (!await page.getByRole('button',{name:'Check DNS now',exact:true}).isVisible()) throw Error('Missing DNS verification');
        for (const name of ['Copy CNAME value for studio','Copy TXT value for _verify']) {
          const button=page.getByRole('button',{name,exact:true});
          if (!await button.isVisible()) throw Error('Missing provider record '+name);
          const value=await button.evaluate(b=>{
            const el=document.getElementById(b.getAttribute('data-copy-text')!);
            return el instanceof HTMLInputElement?el.value:el?.textContent;
          });
          if (value!==(name.includes('CNAME')?'studio.host.example':'platfolio-verification-example'))
            throw Error('Incorrect DNS value '+value);
        }
      }
      return {status:'ambiguous destination',path,methods:[response.request().method()],requests:[response.status()],dnsEvent:sandboxMail[kind].record};
    } else if (harborNotice(kind)) {
      if (kind==='harbor-quote') {
        const form=page.locator('main form[method=post]');
        if (!await page.getByText('Release 0.2.1 · $1.00',{exact:true}).isVisible() ||
            !await form.getByRole('button',{name:'Continue to Stripe',exact:true}).isVisible() ||
            await form.getAttribute('action')!==path || await form.locator('[name=release]').inputValue()!=='0.2.1' ||
            await form.locator('[name=amount]').inputValue()!=='100' || await form.locator('[name=currency]').inputValue()!=='usd')
          throw Error('Incorrect pre-purchase offer');
      } else {
        const id=path.split('/').at(-1)!;
        const due=kind==='harbor-due';
        const status=kind==='harbor-checkout'?'Awaiting payment':kind==='harbor-request'?'Pending checkout':'Fulfilled';
        const fields=page.locator('main dl');
        for (const text of [id,status,id==='pf-1042'?'$1.00':id==='pf-1051'?'$2.00':'$25.00'])
          if (!await fields.getByText(text,{exact:true}).isVisible()) throw Error('Missing order field '+text);
        if (id==='pf-1051' && !await fields.getByText(due?'past due':'ending',{exact:true}).isVisible())
          throw Error('Incorrect renewal state');
        if ((status==='Fulfilled')!==await fields.getByText('receipt-pf-1042',{exact:true}).isVisible() ||
            due!==await page.getByRole('link',{name:'Pay on Stripe',exact:true}).isVisible() ||
            !await page.getByRole('button',{name:'Check payment status',exact:true}).isVisible() ||
            await page.getByRole('link',{name:'Open purchased service',exact:true}).count())
          throw Error('Wrong payment or delivery state');
      }
    } else if (releaseNotice(kind)) {
      const target=catalog.screens[action.destination]!;
      const rejection=kind==='oci-private' || kind==='oci-unavailable';
      const steps:string[]=[];
      const posts:number[]=[];
      page.on('response',r=>{if (r.request().isNavigationRequest() && r.request().method()==='POST') posts.push(r.status());});
      if (target.parity) {
        const {follow}=await import('./reach.ts');
        await follow(page,target,steps,async()=>{throw Error('Unexpected ballot')});
      }
      if (kind==='grant-buyer') {
        const buyer=page.locator('input[name=buyerTeamId]');
        await buyer.click({timeout:2500});
        if (await buyer.inputValue() || !await buyer.evaluate(e=>document.activeElement===e)) throw Error('Missing blank buyer selection');
        steps.push('Focus empty buyer team');
        await buyer.blur();
      } else if (kind==='grant-expired') {
        if (await page.locator('input[name=localEnd]').inputValue()!=='2026-10-01T12:00') throw Error('Wrong October grant');
      } else if (kind==='compare-public') {
        if (!await page.getByRole('link',{name:'0.2.1',exact:true}).isVisible() ||
            await page.getByRole('button',{name:'Save listing',exact:true}).count()) throw Error('Expected the published listing');
      } else if (kind==='workbench-listing') {
        if (!await page.getByRole('button',{name:'Save listing',exact:true}).isVisible()) throw Error('Missing Workbench draft');
      } else if (rejection) {
        if (!await page.getByRole('alert').filter({hasText:'Verify registry access or choose a private delivery method.'}).isVisible())
          throw Error('Missing registry refusal '+JSON.stringify(posts)+' '+await page.getByRole('alert').allTextContents());
      } else if (await page.locator('select[name=delivery]').inputValue()!==
          (kind==='oci-pinned'?'hub_registry':kind==='oci-mixed'?'mixed':'public_upstream')) throw Error('Wrong delivery selection');
      if (page.url()!==(prefix?before.origin+prefix:world.installation.origin)+path || posts.length!==Number(rejection))
        throw Error('Unexpected release submission '+posts);
      return {status:'ambiguous destination',path,methods:['GET',...posts.map(()=>'POST')],requests:[response.status(),...posts],
        publicationHistory:releaseMail[kind].record,steps};
    } else if (acquisitionNotice(kind)) {
      const rows=world.editions.receipts;
      if (!isDeepStrictEqual(rows.map(r=>r.id),[...(kind==='field-ended'?[]:['field-022']),'field-021','identity-130','workbench-040']))
        throw Error('Unexpected receipt inventory');
      for (const r of rows) {
        const link=page.getByRole('link',{name:r.platformTitle+' '+r.version,exact:true});
        if (!await link.isVisible() || await link.getAttribute('href')!==path+'/'+r.id) throw Error('Missing '+r.id);
      }
      return {status:'ambiguous destination',path,methods:['GET'],requests:[response.status()],acquisition:acquisitionMail[kind].record};
    } else if (kind==='team-backups') {
      const links=page.getByRole('link',{name:'View restore points',exact:true});
      if (!await page.getByRole('heading',{name:'Backup policy',exact:true}).isVisible() ||
          !await page.getByText('14 days',{exact:true}).isVisible() ||
          await links.count()!==1 || !await links.isVisible() ||
          !await page.locator('.backup-points li').getByText(/Release 9999999$/).isVisible() ||
          await links.getAttribute('href')!=='/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle')
        throw Error('Wrong Workbench restore history');
    } else if (kind==='removed-directory') {
      const rows=page.locator('.team-workspaces .spoke-list > li');
      const menu=page.locator('header details.account-menu');
      if (await rows.count()!==1 || !(await rows.innerText()).includes('Fractal Studio') ||
          !(await rows.innerText()).includes('Production ready') ||
          await menu.locator('a[href="/dashboard/administration"]').count()!==1)
        throw Error('Incorrect administrator inventory after removal');
    } else if (kind==='workbench' || kind==='publisher-directory') {
      const links=page.getByRole('link',{name:'Manage listing',exact:true});
      const destinations=await links.evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href')));
      if (!await page.getByRole('heading',{name:'Publishing',level:1,exact:true}).isVisible() ||
          !await page.getByRole('link',{name:'Create listing',exact:true}).isVisible() ||
          !isDeepStrictEqual(destinations,['field-notes','starter-web','workbench','shared-identity'].map(
            slug=>(kind==='publisher-directory'?path:'/dashboard/teams/product-engineering/publishing')+'/'+slug)))
        throw Error('Incorrect private queue '+JSON.stringify(destinations));
    } else if (kind==='active-grant') {
      if ((await page.locator('[data-region=outcome]').innerText()).trim()!=='Access granted. Connect the client using ID assistant.' ||
          !await page.getByText('product-engineering-studio-web · staging · active',{exact:true}).isVisible() ||
          !await page.getByText('listDeployments · getOperation',{exact:true}).isVisible() ||
          await page.locator('#new-key').count()) throw Error('Expected scoped active grant receipt without a key');
    } else if (kind==='treedx') {
      if (await page.getByLabel('Git tag',{exact:true}).inputValue()!=='0.0.0-platfolio.63db8d5.ghcr' ||
          await page.locator('input[name=repository]').inputValue()!=='fractalsynapse/treedx' ||
          await page.locator('input[name=composePath]').inputValue()!=='compose.platfolio.yaml' ||
          !await page.getByRole('button',{name:'Review exact release',exact:true}).isVisible() ||
          await page.locator('main [role=alert]').count()) throw Error('Wrong tagged Compose selection');
    } else if (kind==='buyer-statement') {
      const main=page.locator('main');
      if (!await main.getByRole('heading',{name:'Orders',level:1,exact:true}).isVisible() ||
          await main.getByRole('heading',{name:'Review purchase',exact:true}).count()) throw Error('Unexpected offer');
      for (const [id,amount] of [['pf-1042','1'],['pf-1051','2'],['pf-1059','5'],['pf-1062','25']]) {
        const link=main.locator('a[href="'+path+'/'+id+'"]');
        if (!await link.isVisible() || await link.innerText()!=='Fulfilled' ||
            (await link.locator('..').innerText()).trim()!=='Fulfilled · $'+amount+'.00')
          throw Error('Missing fulfilled order '+id);
      }
    } else if (buyerNotice(kind)) {
      const {amount,offer}=buyerMail[kind];
      const panel=page.locator('main section').filter({has:page.getByRole('heading',{name:'Review purchase',exact:true})});
      const release=offer!=='workbench-service';
      const price=(release?'Release 0.2.1':'Service')+' · $'+(amount/100).toFixed(2);
      const form=panel.locator('form[method=post]');
      if (!await panel.getByText(price,{exact:true}).isVisible()) throw Error('Wrong offer price');
      if (kind==='orders-already-acquired') {
        if (await form.count() || !await panel.getByText('Your team already acquired this release.',{exact:true}).isVisible())
          throw Error('Missing duplicate protection');
      } else if (await form.getAttribute('action')!==path || await form.locator('[name=currency]').inputValue()!=='usd' ||
          await form.locator('[name=amount]').inputValue()!==String(amount) || await form.locator('[name=revision]').inputValue()!=='1' ||
          await form.locator('[name=release]').inputValue()!==(release?'0.2.1':'') ||
          !await form.getByRole('button',{name:'Continue to Stripe',exact:true}).isVisible())
        throw Error('Incorrect checkout boundary');
    } else if (eligibilityNotice(kind)) {
      const main=page.locator('main');
      if (kind==='funding-invitation') {
        const link=main.getByRole('link',{name:'Create team',exact:true});
        if (!await main.getByText('Reserve 3 credits for this feedback.',{exact:true}).isVisible() ||
            !await main.getByText('No eligible funding team is available.',{exact:false}).isVisible() ||
            !await link.isVisible() || await link.getAttribute('href')!=='/dashboard/create-team' ||
            await main.locator('form[method=post]').count()) throw Error('Pending invitation must not fund the report');
      } else if (!await main.getByText('Create a team to allocate priority credits. After setup, return to the proposal to review your ballot.',{exact:true}).isVisible() ||
          await main.locator('input[name=displayName]').inputValue() || await main.locator('input[name=slug]').inputValue() ||
          !await main.getByRole('button',{name:'Create team',exact:true}).isVisible()) throw Error('Missing proposal continuation');
    } else if (sellerHistoryNotice(kind)) {
      const main=page.locator('main');
      if (kind==='seller-not-connected') {
        await unconnectedSeller(page);
        return {status:'ambiguous destination',path,methods:['GET'],requests:[200],ledger:'empty',statement:kind};
      }
      const disconnected=kind==='seller-disconnected';
      const active=kind==='seller-active-offer';
      const item=main.locator('#offer-field-notes-021');
      if (!await main.getByText((disconnected?'Disconnected':'Ready')+' · Sandbox',{exact:true}).isVisible() ||
          !isDeepStrictEqual(await main.locator('section').filter({has:page.getByRole('heading',{name:'Settlements',exact:true})})
            .locator('li').evaluateAll(rows=>rows.map(row=>Array.from(row.childNodes)
              .filter(n=>n.nodeType===Node.TEXT_NODE).map(n=>n.textContent).join('').trim())),
            ['Sale · Paid · $1.00','Fee · Paid · $0.10']) ||
          await main.locator('details input[name=orderId]').inputValue({timeout:2000})!=='pf-1042' ||
          await main.locator('details input[name=amountMinor]').getAttribute('max',{timeout:2000})!=='100' ||
          await main.locator('li[id^=offer-]').count()!==(disconnected?0:1))
        throw Error('Wrong seller ledger '+kind);
      if (disconnected) {
        if (!await main.getByText('No offers yet.',{exact:true}).isVisible() ||
            !await main.getByRole('button',{name:'Continue to Stripe',exact:true}).isVisible())
          throw Error('Expected disconnected owner');
      } else if (!await item.getByText('Field Notes 0.2.1 · One-time purchase',{exact:true}).isVisible() ||
          !await item.getByText('$1.00 · '+(active?'active':'draft')+' · Revision 1',{exact:true}).isVisible() ||
          !await item.getByRole('button',{name:active?'Review withdrawal':'Review activation',exact:true}).isVisible())
        throw Error('Wrong Field Notes pricing revision');
      const receipt=page.locator('[data-region=outcome]');
      if (kind==='seller-draft-saved' ? (await receipt.innerText({timeout:2000})).trim()!==
          'Draft saved. Review Field Notes 0.2.1 · One-time purchase before activation.' : await receipt.isVisible())
        throw Error('Unexpected draft receipt '+kind);
      return {status:'ambiguous destination',path,methods:['GET'],requests:[200],ledger,statement:kind};
    } else if (fleetNotice(kind)) {
      const main=page.locator('main');
      const {detail}=fleetMail[kind];
      if (!await main.getByText(detail,{exact:true}).first().isVisible()) throw Error('Missing server evidence '+detail);
      if (kind==='fleet-registration') {
        const field=main.getByRole('textbox',{name:'Reason for rejection',exact:true});
        await field.click({timeout:2000});
        if (!await field.evaluate(e=>document.activeElement===e) || await field.inputValue() ||
            !await main.getByRole('button',{name:'Reject runner',exact:true}).isVisible() ||
            await main.locator('[name=fingerprint]').inputValue()!==world.fleet.registration.keyFingerprint)
          throw Error('Expected pending registration with reason focused');
      }
      if (kind==='fleet-delegation' && !await main.getByRole('button',{name:'Approve and apply',exact:true}).isVisible())
        throw Error('Expected unapproved delegation');
      if (kind==='fleet-rollout' && !await main.getByRole('link',{name:'View studio-node-01',exact:true}).isVisible())
        throw Error('Missing completed target');
      if (kind==='fleet-expiry' && !await main.getByRole('link',{name:'Open runner',exact:true}).isVisible())
        throw Error('Missing certificate owner');
      return {status:'ambiguous destination',path,methods:['GET'],requests:[200],fleetDetail:detail};
    } else if (launchNotice(kind)) {
      const main=page.locator('main');
      const {detail}=launchMail[kind];
      if (!await main.getByText(detail,{exact:true}).first().isVisible()) throw Error('Missing launch evidence '+detail);
      if (kind==='launch-blocked' && await main.getByRole('link',{name:'Open private workspace'}).count())
        throw Error('Failed installation exposed a site');
      if (kind==='launch-reconnect' && await main.locator('[name=purpose][value=update]').count()!==1)
        throw Error('Unexpected Railway continuation');
      if (kind==='launch-resume' && await main.getByRole('link',{name:'View private workspace'}).count())
        throw Error('Unverified installation exposed a site');
      if (kind==='launch-placement' || kind==='launch-verified') {
        if (!workspaceProof(world,kind==='launch-placement'?'create':'apply')) throw Error('Invalid installer history');
      }
      return {status:'ambiguous destination',path,methods:['GET'],requests:[200],launchRecord:launchRecord(world,kind)};
    } else if (billingNotice(kind)) {
      const {status,team,paid,next,record}=statement(kind);
      const main=page.locator('main');
      const term=(name:string)=>main.locator('dt').filter({hasText:name}).locator('+ dd').innerText({timeout:2000});
      if (kind==='development-invoices') {
        const history=main.getByRole('listitem').filter({has:page.getByRole('link',{name:/^Invoice INV-/})});
        if (world.commerce.teamId!==team || await history.count()!==3 ||
            !await main.getByRole('heading',{name:'Development invoices',level:1,exact:true}).isVisible())
          throw Error('Incorrect January billing history');
        for (const [id,summary] of [
          ['INV-1301','Jan 1, 2027 · Payment due · $25.00'],
          ['INV-1201','Dec 1, 2026 · Paid · $25.00'],
          ['INV-1101','Nov 1, 2026 · Refunded · $25.00'],
        ] as const) {
          const link=page.getByRole('link',{name:'Invoice '+id,exact:true});
          if (!await history.filter({has:link}).getByText(summary,{exact:true}).isVisible() ||
              await link.getAttribute('href')!==path.replace('invoice=all','invoice='+id+(id==='INV-1301'?'&due=1':'')))
            throw Error('Incorrect monthly invoice '+id);
        }
        return {status:'ambiguous destination',path,requests:[200],methods:['GET'],statement:record};
      }
      if (world.commerce.teamId!==team ||
          !await main.getByRole('heading',{name:'Priority credits',exact:true,level:1}).isVisible() ||
          await term('Invoice-funded credits')!==String(paid) || await term('Credits available')!==String(100+paid) ||
          await term('Free monthly allowance')!=='100') throw Error('Unexpected billing balance '+kind);
      if (status==='new') {
        if (await main.getByLabel('Monthly paid credits',{exact:true}).inputValue()!==(kind==='development-new'?'50':'25') ||
            !await main.getByRole('button',{name:'Review purchase',exact:true}).isVisible() ||
            await main.locator('[name=subscriptionId]').count()) throw Error('Incorrect first purchase '+kind);
      } else {
        const labels={active:'Active',pending:'Pending',ending:'Renewal stopped',past_due:'Payment due'};
        const renewal=main.locator('form').filter({has:page.locator('#next-quantity')});
        if (!await main.getByText(labels[status],{exact:true}).first().isVisible() ||
            await term('Funded paid credits this month')!==String(paid) || await term('Next paid quantity')!==String(next) ||
            await renewal.locator('[name=subscriptionId]').inputValue()!=='development' ||
            await renewal.locator('[name=action]').inputValue()!==(status==='ending'?'resume_renewal':'change_next_quantity') ||
            !await renewal.getByRole('button',{name:'Review renewal',exact:true}).isVisible() ||
            await main.getByRole('link',{name:'Pay invoice on Stripe',exact:true}).isVisible()!==(status==='past_due'))
          throw Error('Unexpected renewal '+kind);
        if (kind==='development-credits-payment-recovered' &&
            (await page.locator('[data-region=outcome]').innerText({timeout:3000})).trim()!=='Payment received. 50 paid credits added for this period.')
          throw Error('Missing verified Harbor payment receipt');
        if (kind==='development-change-capacity') {
          const field=renewal.locator('#next-quantity');
          if (await field.inputValue()!=='50') throw Error('Expected current 50-credit renewal');
          await field.fill('100');
          if (await field.inputValue()!=='100' || !await field.evaluate(el=>document.activeElement===el) ||
              await term('Next paid quantity')!=='50') throw Error('Draft must leave the renewal unchanged');
        }
        if (kind==='development-contributor') {
          await main.locator('#contributor').evaluate(async section=>{
            await document.fonts.ready;
            await new Promise(requestAnimationFrame);
            section.scrollIntoView({block:'start',behavior:'instant'});
          });
        }
        if (kind.includes('contributor') && !await main.locator('#contributor').getByText(
            kind==='development-contributor'?'Private':'Public recognition enabled',{exact:true}).isVisible())
          throw Error('Incorrect contributor visibility');
      }
      return {status:'ambiguous destination',path,requests:[200],methods:['GET'],statement:record};
    } else if (supportNotice(kind)) {
      const main=page.locator('main');
      if (kind==='triage-overlap') {
        if (!await main.getByText('Rank 1 · under review',{exact:true}).isVisible() ||
            !await main.getByText('Compare overlapping DNS proposals',{exact:true}).isVisible() ||
            await main.locator('#decision').inputValue()!=='under_review' || await main.locator('#rationale').inputValue())
          throw Error('Expected an undecided overlap');
      } else if (kind==='triage-released') {
        const release='Version 0.2.1 · Delivery verified and reporters notified.';
        const link=main.getByRole('link',{name:'Release '+release,exact:true});
        if (!await main.getByText('Rank 1 · delivered',{exact:true}).isVisible() ||
            !await link.isVisible() || new URL(await link.evaluate(a=>(a as HTMLAnchorElement).href)).pathname!==
              '/marketplace/field-notes/releases/0.2.1' ||
            (await page.locator('[data-region=outcome]').innerText({timeout:3000})).trim()!=='Delivery complete. '+release)
          throw Error('Missing delivery receipt');
      } else if (kind==='triage-age') {
        const issue=world.triage.queue[0]!.report;
        const link=main.getByRole('link',{name:issue.message,exact:true});
        if (!await link.isVisible() || await link.getAttribute('href')!==path+'/feedback/'+issue.id ||
            !await main.getByText('received · normal · Queue age',{exact:true}).isVisible())
          throw Error('Missing age-ranked DNS report');
      } else {
        const draft=world.support.drafts[0]!;
        const decision=main.locator('select[name=disposition]');
        const proposal=main.locator('input[name=canonicalProposalId]');
        if (!await main.getByRole('heading',{name:draft.content.title,exact:true}).isVisible() ||
            await main.locator('input[name=title]').inputValue()!==draft.content.title ||
            await main.locator('textarea[name=outcome]').inputValue()!==draft.content.outcome ||
            await decision.inputValue()!=='approve_local' || await proposal.inputValue())
          throw Error('Incorrect initial proposal version');
        if (kind==='triage-compare') {
          await decision.selectOption('merge');
          await proposal.click();
          await page.keyboard.type(draft.content.duplicateOf!);
          if (await decision.inputValue()!=='merge' || !await proposal.evaluate(e=>e===document.activeElement) ||
              await proposal.inputValue()!=='guided-custom-domains' || world.writes.size || world.change)
            throw Error('Incorrect unsubmitted merge');
        }
      }
    } else if (reviewerNotice(kind)) {
      const {artifact,id}=reviewerMail[kind];
      if (kind==='pairing') {
        const item=world.admin.pairing;
        const approval=page.getByRole('button',{name:'Approve marketplace access',exact:true});
        if (item.id!==id || !await approval.isVisible() || !await approval.isEnabled() ||
            !await page.locator('main code[title="'+item.keyFingerprint+'"]').isVisible() ||
            await page.locator('main input[name=reviewDigest]').inputValue()!==item.reviewDigest ||
            !await page.locator('main').getByText(item.workspaceName,{exact:true}).first().isVisible())
          throw Error('Expected pending Studio Sandbox pairing with its reviewed key');
        return {status:'ambiguous destination',path,methods:['GET'],requests:[200],pairingDigest:item.reviewDigest};
      }
      if (kind==='review-queue') {
        const records=page.locator('main .integration-submissions > li');
        if (await records.count()!==1 || !await records.getByRole('link',{name:artifact,exact:true}).isVisible())
          throw Error('Unexpected package in pending queue');
      } else {
        const item=world.editions.submissions.find(s=>s.id===id)!;
        const reason=page.locator('main textarea[name=reason]');
        if (await page.locator('#integration-submission').innerText()!==artifact || await reason.inputValue() ||
            await page.locator('input[name=expectedStatus]').inputValue()!=='in_review' ||
            await page.locator('input[name=expectedDigest]').inputValue()!==item.bundleDigest)
          throw Error('Wrong official submission');
        await reason.fill('The release matches the declared capabilities and verified digest.');
        await reason.blur();
      }
    } else if (connectionNotice(kind)) {
      const {hub}=connectionScope(kind);
      if (kind==='launch-connect') {
        const grant=(await import('../../../fixtures/operations/connections.ts')).launchAuthorization(world);
        const connect=page.getByRole('button',{name:'Connect Railway',exact:true});
        if (!grant || grant.pending() || !await connect.isVisible() || !await connect.isEnabled() ||
            await page.locator('select[name=connection]').count() || world.change)
          throw Error('Missing launch authorization boundary');
      } else if (kind==='access-enable' || kind==='access-overview') {
        const issue=await connections(page,world,path,hub?'hub':'spoke');
        if (issue) throw Error('Wrong connection inventory '+issue);
      } else if (kind==='access-expired' || kind==='access-import' || kind==='access-retire' || kind==='access-placement') {
        const stage=kind.slice(7);
        const [heading,detail,observation,,action]=(await import('../../../fixtures/scenarios/ssh.ts')).stages[stage]!;
        if (world.access.enrollment.get(connectionScope(kind).team)!==stage ||
            !await page.getByRole('heading',{name:heading,exact:true}).isVisible() ||
            !await page.getByText(detail,{exact:true}).isVisible() || !await page.getByText(observation,{exact:true}).isVisible() ||
            !await page.getByRole('button',{name:action!,exact:true}).isVisible()) throw Error('Wrong node credential handoff');
      } else if (kind==='access-token' || kind==='access-mismatch') {
        const steps:string[]=[];
        const grant=world.access.byTeam.get('product-engineering')?.find(c=>c.id==='railway');
        const original=structuredClone(grant);
        const {follow:prepare}=await import('./reach.ts');
        await prepare(page,catalog.screens[action.destination]!,steps,async()=>{throw Error('Unexpected ballot')});
        if (!grant || !isDeepStrictEqual(grant,original) || world.access.reviews.size ||
            (kind==='access-mismatch' ? world.access.replacementDraft!=='rejected' ||
              !await page.getByText('This token belongs to a different Railway workspace.',{exact:true}).isVisible() :
              await page.locator('form[aria-label="Railway workspace token"] input[type=password]').inputValue()!=='example-only-workspace'))
          throw Error('Wrong token form or existing Railway grant changed');
        return {status:'ambiguous destination',path,requests:[response.status()],methods:[response.request().method()],steps};
      } else if (kind==='access-later') {
        if (!await page.getByRole('link',{name:'Marketplace setup',exact:true}).isVisible()) throw Error('Missing deferred setup');
      } else if (!await page.getByRole('button',{name:'Reconnect Railway',exact:true}).isVisible() ||
          await page.locator('[data-region=outcome]').count()!==(kind==='access-consent'?1:0))
        throw Error('Wrong Railway authorization history');
    }
    if (packageNotice(kind)) {
      const {hub}=packageContext(kind);
      if (path.includes('/changes/')) {
        if (!world.change || world.change.plan.id!==path.split('/').at(-1) || world.change.approval || world.change.operation ||
            !await page.locator('main h1').isVisible()) throw Error('Wrong pending package plan');
      } else if (kind==='hub-northline-unavailable') {
        if (!await page.getByRole('heading',{name:'Integration unavailable on this hub',exact:true}).isVisible() ||
            await page.getByRole('link',{name:'Browse hub integrations',exact:true}).getAttribute('href')!=='/dashboard/teams/fractalsynapse/marketplace?view=integrations' ||
            await page.locator('main form[method=post]').count()) throw Error('Unavailable release offered');
      } else if (path.includes('&manage=')) {
        const pin=world.store.pins[0]!;
        const selected=page.locator('main details[data-activation][open]');
        if (await selected.count()!==1 || await selected.getAttribute('data-activation')!==pin.id ||
            !await selected.getByRole('button',{name:pin.state==='disabled'?'Review re-enable':'Review disable',exact:true}).isVisible() ||
            !await page.getByText(pin.package,{exact:true}).isVisible()) throw Error('Wrong integration management scope');
      } else {
        const issue=await installed(page,world,path,hub?'hub':'spoke');
        if (issue) throw Error('Invalid installed history: '+issue);
      }
    }
    return {status:'ambiguous destination',path,requests:[response.status()],methods:[response.request().method()]};
  }
  if (action.ballotMail) {
    const before=new URL(page.url());
    const kind=action.ballotMail;
    const {path,scenario,label}=ballotMail[kind];
    if (world?.scenario!==scenario || before.pathname!==prefix+'/fixtures/ballot-mail/'+kind ||
        !await page.getByText(ownerLedger(kind).summary,{exact:true}).isVisible())
      throw Error('Wrong December ballot');
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),
      page.getByRole('link',{name:label,exact:true}).click({timeout:3000})]);
    if (response?.status()!==200 || response.request().redirectedFrom() || response.request().method()!=='GET' ||
        page.url()!==(prefix?before.origin+prefix:world.installation.origin)+path ||
        world.writes.size) throw Error('Wrong team allocation '+page.url());
    if (ownerLink(kind)) {
      const ledger=ownerLedger(kind);
      const view=page.locator('[data-priority-workspace]');
      const budget=page.getByRole('region',{name:'Team budget',exact:true});
      if (!await budget.getByText(ledger.usable+' credits available · '+ledger.allocated+' allocated',{exact:true}).isVisible() ||
          !await budget.getByText('100 free · '+ledger.paid+' paid · december-2026 UTC',{exact:true}).isVisible() ||
          !await view.getByRole('button',{name:'Save team ballot',exact:true}).isVisible() ||
          await view.getByRole('button',{name:'Save team ballot',exact:true}).isEnabled() ||
          !isDeepStrictEqual(JSON.parse((await view.getAttribute('data-scope'))!).slice(-3),[ledger.team,'platfolio','december-2026']))
        throw Error('Wrong owner ledger '+kind+' '+await budget.innerText());
      return {status:'ambiguous destination',path,requests:[response.status()],methods:[response.request().method()]};
    }
    const details=page.locator('.proposal-details');
    if (recognition(kind)) {
      const main=page.locator('main');
      const tiers=main.locator('section.supporter-tier');
      if (!await page.getByRole('link',{name:'Sign in',exact:true}).isVisible() ||
          !await main.getByRole('heading',{name:'Contributors',exact:true,level:1}).isVisible() ||
          await main.locator('#contributor-project').inputValue()!=='platfolio' ||
          await tiers.count()!==4 || /[$€£]|\bUSD\b|\d+ credits/i.test(await main.innerText()))
        throw Error('Expected anonymous recognition without spending totals');
      for (const row of world.contributors) {
        const group=main.locator('[data-tier="'+row.tier+'"]');
        const item=group.getByRole('listitem').filter({has:page.getByRole('heading',{name:row.profile.displayName,exact:true})});
        if (await item.count()!==1 || await item.locator('a').getAttribute('href')!==row.profile.website ||
            !await group.getByRole('heading',{name:'Tier '+row.tier,exact:true}).isVisible())
          throw Error('Unexpected public recognition '+row.team);
      }
      if (await tiers.getByRole('listitem').count()!==world.contributors.length) throw Error('Extra contributor');
      return {status:'ambiguous destination',path,requests:[200],methods:['GET'],notice:proposalNotice(kind)};
    }
    if (publicNotice(kind)) {
      const title=guideNotice(kind)?'Guide custom domain setup':merger(kind)?'Keep DNS verification status':'Compare backups before restoring';
      if (!await page.getByRole('link',{name:'Sign in',exact:true}).isVisible() ||
          !await page.getByRole('heading',{name:title,exact:true}).isVisible() ||
          !await details.getByText(kind==='guide-opening'?'Voting':merger(kind)?'Merged':'Delivered',{exact:true}).isVisible() ||
          await page.getByRole('link',{name:'Team priorities',exact:true}).count() ||
          await details.locator('dt').filter({hasText:'Total credits'}).locator('+ dd').innerText()!==(guideNotice(kind)?'90':merger(kind)?'0':'50'))
        throw Error('Wrong public proposal disposition');
      const canonical=details.getByRole('link',{name:'Open merged proposal',exact:true});
      if (merger(kind)?await canonical.getAttribute('href')!=='/proposals/guided-custom-domains':await canonical.count())
        throw Error('Incorrect surviving proposal');
      return {status:'ambiguous destination',path,requests:[200],methods:['GET'],notice:proposalNotice(kind)};
    }
    if (kind==='converted' && (await details.locator('dt').filter({hasText:'Included from feedback'}).locator('+ dd').innerText()!=='12' ||
        await details.locator('dt').filter({hasText:'Total credits'}).locator('+ dd').innerText()!=='95'))
      throw Error('Wrong proposal credit breakdown');
    if (!await page.getByText('Harbor Studio · '+ownerLedger(kind).usable+' team credits available',{exact:true}).isVisible())
      throw Error('Wrong available balance');
    const {readOnlyBallot}=await import('./ballot.ts');
    const stale=kind==='stale' || kind==='outdated';
    const link=await readOnlyBallot(page,stale?'refresh':'inspect');
    if (await page.locator('main form[method=post]').count()) throw Error('Unexpected proposal submission');
    if (stale && !await page.getByText('Another owner saved a new ballot. Check the latest allocation in Team priorities.',{exact:true}).isVisible())
      throw Error('Expected stale allocation warning');
    if (savedLink(kind) && !await page.getByRole('heading',{name:'Saved team ballot',exact:true}).isVisible())
      throw Error('Expected saved allocation');
    if (kind==='before-merge') {
      for (const line of ['Keep DNS verification status · 4','Notify owners when a custom domain expires · 4'])
        if (!await page.getByText(line,{exact:true}).isVisible()) throw Error('Missing allocation '+line);
    } else if (kind.startsWith('personal-')) {
      if (!await page.getByText('Personal ballots are closed. Only eligible teams can allocate credits.',{exact:true}).isVisible())
        throw Error('Historical personal ballot must be closed');
    } else {
      const review=kind.endsWith('review');
      const draft=review || kind==='reallocate' || savedLink(kind);
      for (const [title,current,proposed] of [['Guide custom domain setup',5,7],['Notify owners when a custom domain expires',4,2]] as const)
        if (!await page.getByText(title+' · '+(review?current+' → ':'')+(draft?proposed:current),{exact:true}).isVisible())
          throw Error('Wrong draft for '+title);
    }
    if (kind==='edit') await link.focus();
    return {status:'ambiguous destination',path,requests:[response.status()],methods:[response.request().method()]};
  }
  if (action.publisherMail) {
    const before=new URL(page.url());
    const link=page.getByRole('link',{name:action.control!.name,exact:true});
    const kind=action.publisherMail;
    if (world?.installation.role!=='hub' || before.pathname!==prefix+'/fixtures/publisher-mail/'+kind ||
        !await page.getByText(kind==='issuer' || kind==='personal'?'Fractal Studio · Verified issuer https://hub.example/realms/platfolio':kind==='directory'?'Workbench staging · Northline Identity 1.0.0 stays restricted to allowed teams.':kind==='pricing'?'Field Notes 0.2.1 · PF-1042 · $1.00 less $0.10':kind==='connections'?'Studio Sandbox · Railway account':kind==='onboarding'?'Ready for the first integration':'Changes requested · @northline/zone-tools@1.0.1',{exact:true}).isVisible())
      throw Error('Wrong publisher notification');
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
    if (response?.status()!==200 || response.request().redirectedFrom() || response.request().method()!=='GET' ||
        page.url()!==(prefix?before.origin+prefix:world.installation.origin)+hubPath(kind) ||
        (kind==='personal' ?
          !!world.owner || !await page.getByRole('link',{name:'Reset password',exact:true}).isVisible() :
          kind==='issuer' ?
          !world.owner || !await page.getByRole('link',{name:'Integration reviews',exact:true}).isVisible() ||
          !!await page.getByRole('link',{name:'Review disabling',exact:true}).count() :
          kind==='directory' ?
          !await page.getByRole('link',{name:'Workbench',exact:true}).isVisible() ||
          !await page.getByRole('link',{name:'Field Notes',exact:true}).isVisible() ||
          (await page.locator('main').innerText()).includes('Northline Identity') :
        kind==='pricing' ?
          !await page.getByRole('button',{name:'Review withdrawal',exact:true}).isVisible() ||
          !await page.getByRole('button',{name:'Review disconnection',exact:true}).isVisible() :
        kind==='connections' ?
          !await page.getByRole('link',{name:'Review Railway access',exact:true}).isVisible() ||
          !!await page.getByRole('link',{name:'Open marketplace connection',exact:true}).count() :
          !await page.getByRole('link',{name:'Submit integration',exact:true}).isVisible() ||
          await page.locator('main a[href*="submission="]').count()!==(kind==='onboarding'?0:7)))
      throw Error('Wrong publisher inventory '+page.url());
    return {status:'ambiguous destination',path:hubPath(kind),requests:[response.status()],methods:[response.request().method()]};
  }
  if (action.backupMail) {
    const before=new URL(page.url());
    const target='/dashboard/administration/recovery';
    const link=page.getByRole('link',{name:action.control!.name,exact:true});
    const kind=action.backupMail;
    const status=kind==='empty'?'Disabled':kind==='overdue'?'Storage unreachable':'Verified';
    if (!world?.owner || world.installation.role!=='spoke' || world.installation.id!=='studio' ||
        before.pathname!==prefix+'/fixtures/backup-mail/'+kind ||
        !await page.getByText('studio-recovery · '+status,{exact:true}).isVisible())
      throw Error('Wrong backup alert or operator');
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
    if (response?.status()!==200 || response.request().redirectedFrom() || response.request().method()!=='GET' ||
        page.url()!==(prefix?before.origin+prefix:world.installation.origin)+target ||
        !await page.getByRole('heading',{name:'Restore points',exact:true}).isVisible() ||
        await page.getByRole('link',{name:'Review point',exact:true}).count()!==(kind==='empty'?0:2))
      throw Error('Wrong backup inventory '+page.url());
    return {status:'ambiguous destination',path:target,requests:[response.status()],methods:[response.request().method()]};
  }
  if (action.privateInvitation) {
    const before=new URL(page.url());
    const link=page.getByRole('link',{name:action.control!.name,exact:true});
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
    const target=catalog.screens[action.destination]!.url!;
    if (before.pathname!==prefix+'/fixtures/invitation-mail' || !world || world.installation.role!=='spoke' ||
        response?.status()!==200 || response.request().redirectedFrom() || response.request().method()!=='GET' ||
        page.url()!==(prefix?before.origin+prefix:world.installation.origin)+target ||
        !await page.getByRole('button',{name:'Accept invitation and open Workbench',exact:true}).isVisible() ||
        await page.locator('main input[name=invitation]').inputValue()!=='welcome' ||
        world.teams.some(t=>t.id==='fractalsynapse')) throw Error('Missing private invitation review '+page.url());
    return {status:'ambiguous destination',path:target,requests:[response.status()],methods:[response.request().method()]};
  }
  if (action.mailEvent==='expired') {
    const base=new URL(page.url()).origin+prefix;
    const inbox=base+'/fixtures/reset-mail';
    if (!await page.getByRole('heading',{name:'You should receive an email shortly with further instructions.',exact:true}).isVisible())
      throw Error('Missing reset request receipt');
    const message=await page.goto(inbox,{waitUntil:'load',timeout:5000});
    const link=page.getByRole('link',{name:'Reset password',exact:true});
    if (message?.status()!==200 || message.request().redirectedFrom() || page.url()!==inbox ||
        !await page.getByText('This link expires in 15 minutes.',{exact:true}).isVisible() ||
        new URL((await link.getAttribute('href'))!,inbox).href!==inbox+'/open') throw Error('Missing reset message');
    const advance=await page.evaluate(async url=>(await fetch(url,{method:'POST',redirect:'error'})).status,inbox+'/advance');
    if (advance!==204) throw Error('Reset clock failed '+advance);
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
    const token=response?.request().redirectedFrom();
    if (response?.status()!==200 || response.request().method()!=='GET' || token?.method()!=='GET' ||
        token.url()!==inbox+'/open' || token.redirectedFrom() || (await token.response())?.status()!==303 ||
        page.url()!==base+'/identity/auth-error?step=expired' ||
        !await page.getByText('This reset link has expired. Request a fresh link to reset your password.',{exact:true}).isVisible() ||
        (await page.request.get(token.url(),{maxRedirects:0})).status()!==410) throw Error('Reset did not expire');
    return {status:'ambiguous destination',path:page.url().slice(base.length),mailConsumed:true,mailEvent:action.mailEvent};
  }
  if (action.verificationMail || action.mailEvent==='separate') {
    const address=new URL(page.url());
    const base=address.origin+prefix;
    const inbox=base+'/fixtures/mail';
    if (!await page.getByRole('heading',{name:'Verify your email',exact:true}).isVisible() ||
        !(await page.locator('#kc-content').innerText()).includes('reviewer@example.test'))
      throw Error('Missing email challenge or recipient');
    // Only open the external mailbox. The browser must obtain the real
    // destination from a link delivered by this session's issuer.
    const issued=async()=> (await page.context().cookies(inbox)).filter(c=>c.name==='local_verification' && c.httpOnly);
    if ((await issued()).length!==1) throw Error('Missing issuer browser session');
    if (action.mailEvent==='separate') {
      await page.context().clearCookies({name:'local_verification'});
      if ((await issued()).length) throw Error('Issuer session still present');
    }
    const mail=await page.goto(inbox,{waitUntil:'load',timeout:5000});
    const link=page.getByRole('link',{name:action.control!.name,exact:true});
    if (mail?.status()!==200 || mail.request().redirectedFrom() || page.url()!==inbox ||
        !await page.getByText('To reviewer@example.test',{exact:true}).isVisible() ||
        await link.count()!==1 || new URL((await link.getAttribute('href'))!,inbox).href!==inbox+'/verify')
      throw Error('Missing session verification message');
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
    const token=response?.request().redirectedFrom();
    const path=new URL(page.url()).pathname.slice(prefix.length)+new URL(page.url()).search;
    if (response?.status()!==200 || response.request().method()!=='GET' || token?.method()!=='GET' ||
        token.url()!==inbox+'/verify' || token.redirectedFrom() || (await token.response())?.status()!==303 ||
        page.url()!==base+catalog.screens[action.destination]?.url ||
        !await page.getByRole('heading',{name:'Your email address has been verified.',exact:true}).isVisible() ||
        (await page.request.get(token.url(),{maxRedirects:0})).status()!==410)
      throw Error('Invalid verification result or reusable link '+JSON.stringify([!!prefix,token?.url(),
        (await token?.response())?.status(),response?.status(),page.url(),await page.locator('h1').allTextContents(),
        await issued().then(rows=>rows.length)]));
    if (action.mailEvent==='separate' && !(await page.getByRole('link',{name:'Continue to Platfolio',exact:true})
        .getAttribute('href'))?.endsWith('/sign-in?step=resume')) throw Error('Missing separate sign-in');
    return {status:'ambiguous destination',path,mailConsumed:true,mailEvent:action.mailEvent};
  }
  if (action.destination==='realms-platfolio-login-actions-reset-credentials-3c9de481' && action.label==='Forgot password') {
    const start=new URL(page.url());
    if (start.pathname!==(prefix?prefix+'/identity/auth-error':'/realms/platfolio/design/expired') ||
        (prefix && start.search!=='?step=expired') ||
        !(await page.getByText('This reset link has expired. Request a fresh link to reset your password.',{exact:true}).isVisible()))
      throw Error('Missing expired reset link');
    const [restart]=await Promise.all([
      page.waitForNavigation({waitUntil:'load',timeout:5000}),
      page.getByRole('link',{name:'Back to sign in',exact:true}).click({timeout:3000}),
    ]);
    if (restart?.status()!==200 || restart.request().method()!=='GET' ||
        page.url()!==start.origin+prefix+'/sign-in' ||
        !(await page.getByRole('heading',{name:'Sign in to Platfolio',exact:true}).isVisible()))
      throw Error('Missing recovery restart');
  }
  const before = new URL(page.url());
  const walkthrough = page.getByRole('region', { name: 'Marketplace walkthrough', exact: true });
  const pause = walkthrough.getByRole('button', { name: 'Pause walkthrough', exact: true });
  const play = walkthrough.getByRole('button', { name: 'Play walkthrough', exact: true });
  const stopped =
    action.expectedState === 'walkthrough' && (await play.isVisible()) && !(await pause.count());
  const name = action.control?.name ?? action.label;
  if (action.destination==='dashboard-teams-product-engineering-apps-workbench-environments-staging-lifecycle-checkpoint-saved-745432fb' &&
      before.pathname===prefix+'/dashboard/operations/checkpoint-workbench-staging') {
    if (await page.getByRole('link',{name:'View restore point'}).count()) throw Error('Checkpoint ready before verification');
    const failure=await watch(before.pathname,before);
    if (failure) return failure;
    const point=page.getByRole('link',{name:'View restore point',exact:true});
    if (!await point.isVisible() || !(await point.getAttribute('href'))?.endsWith('/lifecycle?point=checkpoint-workbench-staging'))
      throw Error('Verified checkpoint missing');
  }
  const roles = action.control
    ? [action.control.role]
    : action.kind === 'submit'
      ? (['button'] as const)
      : (['link', 'button', 'tab', 'menuitem'] as const);
  const { menu, region, navigation } = action.control ?? {};
  const feedback = widget(page).contentFrame();
  const list = feedback.locator('[data-feedback-list]');
  const inDock = action.control?.frame === 'feedback';
  const thread = action.expectedState === 'feedbackThread';
  const reply = action.expectedState === 'feedbackReply';
  const question = 'Support: Does the status change when you reopen record details, or only after you reload the whole page?';
  const answer = 'Only after reloading the whole page.';
  const subject = 'DNS verification status disappears after I reopen Domains';
  const title = list.getByRole('heading',{name:subject, exact:true});
  const support = list.getByText(question,{exact:true});
  const sent = list.getByText('You: ' + answer,{exact:true});
  const editor = list.getByLabel('Reply',{exact:true});
  if (inDock && (!(await widget(page).isVisible()) ||
      (thread !== ((await list.locator('article button').first().isVisible()) && !(await list.locator('h2').count())))))
    return {status:'wrong initial feedback state'};
  const scope = inDock ? feedback : region ? page.locator('[data-region="' + region + '"]') : page;
  const container = menu ? scope.locator('details:has(> summary[aria-label="' + menu + '"])') : scope;
  if (menu) {
    const toggle = container.locator(':scope > summary:visible');
    if ((await toggle.count()) !== 1) return { status: 'missing or ambiguous menu' };
    if (!(await toggle.evaluate((el) => el.parentElement?.hasAttribute('open'))))
      await toggle.click({ timeout: 3000 });
  }
  const releases = page.locator('.listing-aside details');
  if (action.control?.releaseMenu) {
    const menu = releases.locator(':scope > summary');
    if ((await menu.count())!==1 || (await menu.innerText())!=='Release '+action.control.releaseMenu)
      return {status:'wrong release selector'};
    if (!(await releases.evaluate(el=>el.hasAttribute('open')))) await menu.click({timeout:3000});
  }
  if (action.label==='Disconnect registry') {
    const main=page.locator('main');
    if (!before.pathname.endsWith('/dashboard/changes/disconnect-studio-oci-studio') ||
        !await main.getByRole('heading',{name:'Review registry disconnection',exact:true}).isVisible() ||
        !await main.getByText('Remove the upstream credential from this workspace.',{exact:true}).isVisible() ||
        !await main.getByText('Keep the verified images already copied into the private registry.',{exact:true}).isVisible() ||
        !prefix && (world?.change?.approval || world?.change?.operation || world?.change?.plan.approval!=='human'))
      throw Error('Registry disconnection needs a scoped human decision');
  }
  if (action.label==='Review refund') {
    const summary=page.locator('main details:not([open]) > summary').and(page.getByText('Prepare a refund',{exact:true}));
    if (await summary.count()!==1 || !await summary.isVisible()) throw Error('Missing paid settlement');
    await summary.click({timeout:3000});
    const form=page.locator('main details[open] form');
    if (await form.locator('input[name=orderId]').inputValue()!=='pf-1048' ||
        await form.locator('input[name=amountMinor]').inputValue()!=='' ||
        await form.locator('input[name=amountMinor]').getAttribute('max')!=='100' ||
        await form.locator('select[name=reason]').inputValue()!=='requested_by_customer')
      throw Error('Wrong sale, amount or reason');
  }
  const grantReview=action.grantTask==='recover'||action.grantTask==='remove';
  const grant=container.locator('.grant-list li').filter({has:page.getByText('alex@example.test',{exact:true})});
  if(grantReview && (await grant.count()!==1 || !await grant.getByText('Active',{exact:true}).isVisible()))
    throw Error('Expected one active Alex grant');
  if(action.grantTask==='invite') {
    const address=page.locator('main input[name=address]');
    const role=page.locator('main form').filter({has:page.locator('input[name=address]')}).locator('select[name=role]');
    if(await address.inputValue() || await role.inputValue()) throw Error('Expected a blank invitation');
    await address.fill('jordan@example.test');
    await role.selectOption('member');
  }
  if(action.grantTask==='send' && !(await page.locator('main').innerText()).includes('alex@example.test'))
    throw Error('Wrong recovery recipient');
  if (action.diskHold) {
    const shared=action.diskHold==='shared';
    const operation=world?.change?.operation;
    const project=operation?.railwayAppRemoval?.project;
    const panel=page.locator('details.app-project-removal');
    if (!operation || operation.state!=='uncertain' || operation.action!=='remove' ||
        operation.railwayAppRemoval?.disksHeldForDeletion!==1 ||
        operation.scope.teamId!=='product-engineering' ||
        operation.scope.appId!=='product-engineering-'+(shared?'workbench':'field-notes') ||
        operation.scope.environment!==(shared?'staging':'production') ||
        !(await page.getByText('Railway is holding 1 disk for deletion.',{exact:true}).isVisible()) ||
        await panel.count()!==(shared?0:1)) throw Error('Wrong removal scope');
    if (shared) {
      if (project || await page.locator('[name=projectName]').count()) throw Error('Shared project removal exposed');
    } else {
      if (project?.name!=='field-notes' || project.confirmedAt || await panel.evaluate(el=>el.hasAttribute('open')))
        throw Error('Expected unconfirmed dedicated project');
      await panel.getByText('Review permanent project removal',{exact:true}).click({timeout:3000});
      if (await panel.locator('strong').innerText()!==project.name) throw Error('Mismatched project name');
      await panel.getByRole('textbox',{name:'Type the Railway project name to confirm',exact:true}).fill(project.name);
    }
  }
  const group = grantReview ? grant : action.destination==='marketplace-workbench-releases-0-4-0-deploy-7398223c'
    ? container.locator('article.release-entry').filter({has:page.getByRole('link',{name:'0.4.0',exact:true})})
    : action.shortlistLink
    ? container.locator('details[open] li').filter({has:page.locator('input[data-credits="guided-custom-domains"]')})
    : action.control?.capturedAt
    ? container.locator('ul.recovery-list > li')
      .filter({has:page.locator('time[datetime="'+action.control.capturedAt+'"]')})
      .filter({has:page.getByText('Verified',{exact:true})})
    : action.control?.pinnedRedeploy
    ? container.getByRole('row')
      .filter({has:page.getByText('Pinned redeploy · Deployment assistant',{exact:true})})
      .filter({has:page.locator('.status-chip[data-tone=success]')})
    : action.control?.record==='invitation' || action.teamEvent==='invite-expired' || action.teamEvent==='invite-recalled'
    ? container.locator('ul.workspace-list > li').filter({has:page.getByText('Fractal Synapse',{exact:true})})
    : action.control?.record==='monthlyOrder'
    ? container.locator('ul > li').filter({hasText:/^\s*Fulfilled\s*·\s*[$]2[.]00\s*$/})
    : action.control?.record==='extendedOrder'
    ? container.locator('ul > li').filter({hasText:/^\s*Fulfilled\s*·\s*[$]5[.]00\s*$/})
    : action.control?.record==='purchase'
    ? container.locator('ul > li').filter({hasText:/^\s*Fulfilled\s*·\s*[$]1[.]00\s*$/})
    : action.control?.record==='starterListing'
    ? container.locator('ul.workspace-list > li').filter({has:page.getByText('Starter Web',{exact:true})})
    : action.control?.record==='deliveryRecord'
    ? container.locator('ul.workspace-list > li').filter({has:page.getByText('0.2.1',{exact:true})})
      .filter({has:page.getByText('published',{exact:true})})
    : action.control?.record==='fieldListing' || action.control?.record==='listing' || action.control?.record==='publishedRelease'
    ? container.locator('ul.workspace-list > li').filter({has:page.getByText('Field Notes',{exact:true})})
    : action.control?.record==='identity'
    ? container.locator('ul.service-results > li').filter({has:page.getByText('Northline Identity',{exact:true})})
    : action.control?.record==='provider'
    ? container.locator('.service-record').filter({has:page.getByText('Northline Identity',{exact:true})})
    : action.control?.record==='recoveredUpload'
    ? container.locator('ul.deployment-history > li')
      .filter({has:page.getByText('9c1f4c2',{exact:true})})
      .filter({has:page.getByRole('link',{name:'View build',exact:true})})
      .filter({has:page.locator('.status-chip[data-tone=success]')})
    : action.control?.record==='applied'
    ? container.locator('ul.deployment-history > li')
      .filter({has:page.getByText('9c1f4c2',{exact:true})})
      .filter({has:page.getByText('Applied deployment',{exact:true})})
      .filter({has:page.locator('.status-chip[data-tone=success]')})
    : action.control?.verifiedSource
    ? container.locator('ul.deployment-history > li')
      .filter({has:page.getByText(action.control.verifiedSource,{exact:true})})
      .filter({has:page.getByText('Pinned redeploy · Deployment assistant',{exact:true})})
      .filter({has:page.locator('.status-chip[data-tone=success]')})
    : action.control?.verifiedRelease
    ? container.locator('ul.deployment-history > li')
      .filter({has:page.getByText(action.control.verifiedRelease,{exact:true})})
      .filter({has:page.locator('.status-chip[data-tone=success]').and(page.getByText('Verified',{exact:true}))})
    : action.control?.shortlist
    ? container.locator('[data-priority-workspace] details[open]').filter({hasText:'Shortlisted proposals'})
    : action.control?.releaseMenu ? releases : action.control?.intro
    ? container.locator('section').filter({ has: page.getByRole('heading', { level: 1 }) })
    : navigation
      ? container.getByRole('navigation', { name: navigation, exact: true })
      : container;
  const evidence = page.locator('details.release-verification');
  const summary = action.control?.role === 'summary';
  const expanding = summary && !before.searchParams.has('verification');
  const candidates = roles.map((role) => role === 'summary'
    ? evidence.locator(':scope > summary').and(page.getByText(name,{exact:true}))
    : group.getByRole(role, { name, exact: true }));
  const control = candidates.reduce((a, b) => a.or(b)).filter({ visible: true });
  const count = await control.count();
  if (count !== 1) {
    // Report alternate accessible labels only to help repair the specification.
    // A link to the expected path never counts as an activation.
    const target = catalog.screens[action.destination]!.url!;
    const candidates = await page.locator('a[href]:visible').evaluateAll(
      (links, { prefix, target }) =>
        links.flatMap((link) => {
          const url = new URL((link as HTMLAnchorElement).href);
          if (
            url.origin !== location.origin ||
            ![target, prefix + target].includes(url.pathname + url.search)
          )
            return [];
          return [
            (link.getAttribute('aria-label') || link.textContent || '')
              .trim()
              .replace(/\s+/g, ' ')
              .slice(0, 100),
          ];
        }),
      { prefix, target },
    );
    return { status: count ? 'ambiguous control' : 'missing control', count, candidates };
  }
  if (!(await control.isEnabled())) return { status: 'disabled control' };
  if (action.editionLink) {
    const w=world;
    const team='product-engineering';
    const coverage=w?.editions.coverage.get(team);
    if (!w || w.installation.id!=='studio' || w.installation.role!=='spoke' || w.session.installationId!==w.installation.id ||
        !w.teams.some(t=>t.id===team && t.role==='owner') || w.editions.teamId!==team ||
        !w.editions.listings.some(l=>l.id==='field-notes' && l.status==='published') ||
        !w.editions.releases.some(r=>r.listingId==='field-notes' && r.id==='0.2.3' && r.status==='published') ||
        coverage?.listingId!=='field-notes' || coverage.state!=='active' || coverage.initialReleaseId!=='0.2.1' ||
        !w.editions.receipts.some(r=>r.teamId===team && r.id==='field-021' && r.orderId==='PF-1048') ||
        w.writes.size) throw Error('Missing active Field Notes publication');
    if (action.editionLink==='pins' || action.editionLink==='published') {
      const history=fieldHistory(w,'published');
      const release=history?.releases.find(r=>r.id==='0.2.1');
      const main=page.locator('main');
      if (w.scenario!=='edition-record' || before.pathname+before.search!==prefix+listingPath+'?release=0.2.1' ||
          !release?.pin.images?.length || !await main.getByText('Field Notes 0.2.1 is published',{exact:true}).isVisible() ||
          !await main.getByRole('heading',{name:'Published delivery',exact:true}).isVisible() ||
          !await main.getByRole('heading',{name:'Buyer experience',exact:true}).isVisible())
        throw Error('Missing published Field Notes 0.2.1 delivery');
      const pins=await main.locator('.delivery-record code').allTextContents();
      if (!isDeepStrictEqual(pins,[release.pin.digest,...(release.pin.recipeDigest?[release.pin.recipeDigest]:[]),
          ...release.pin.images.flatMap(image=>image.repository?[image.repository,image.digest]:[image.digest])]))
        throw Error('Published pin or service image mismatch');
    }
  }
  if (action.supportVisit || action.workerEvent || action.domainVisit || action.editionLink || action.exactLink || action.grantLoss || action.importExpired || action.uploadChoice) {
    const path=catalog.screens[action.destination]!.url!;
    if (action.control?.record==='recoveredUpload') {
      const history=world?.deployments.entries.filter(d=>d.scope.appId==='product-engineering-studio-web' &&
        d.scope.teamId==='product-engineering' && d.scope.environment==='staging' && d.scope.installationId==='studio');
      const failed=history?.find(d=>d.id==='build-9c1f4c2');
      const recovered=history?.find(d=>d.id==='retry-9c1f4c2');
      const applied=history?.find(d=>d.id==='786bb67b-d5fd-4cce-ab06-129924ff26dd');
      if (!world || world.scenario!=='source-applied' || world.writes.size ||
          failed?.state!=='failed' || recovered?.state!=='succeeded' || applied?.state!=='succeeded' ||
          failed.desired?.sourceCommit!=='9c1f4c2' || recovered.desired?.sourceCommit!=='9c1f4c2' ||
          !failed.evidence.some(e=>e.source==='registry' && e.result==='failed') ||
          !recovered.evidence.some(e=>e.source==='registry' && e.result==='verified') ||
          recovered.desired.digest!==applied.applied?.digest || failed.desired.digest!==recovered.desired.digest ||
          !path.endsWith('/deployments/retry-9c1f4c2')) throw Error('Wrong retained upload history');
    }
    if (action.control?.record==='monthlyOrder' || action.control?.record==='extendedOrder') {
      const monthly=action.control.record==='monthlyOrder';
      const id=monthly?'pf-1051':'pf-1059';
      const row=world?.commerce.orders.get(id);
      if (!row || row.teamId!=='harbor-studio' || row.state!=='fulfilled' || row.coverage?.state!=='active' ||
          row.price.currency!=='usd' || row.price.amountMinor!==(monthly?200:500) ||
          row.offerId!==(monthly?'field-notes-monthly':'coverage-90') ||
          (monthly?row.renewal?.state!=='renewing':row.coverage.endsAt!=='2027-04-01T00:00:00Z') ||
          path!=='/dashboard/teams/harbor-studio/orders/'+id) throw Error('Unexpected order terms');
    }
    const href=await control.evaluate(node=>(node as HTMLAnchorElement).href);
    if (action.control?.role!=='link' || ![before.origin+prefix+path,before.origin+path].includes(href))
      throw Error('Wrong local link');
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    if (response?.status()!==200 || response.request().method()!=='GET' || response.request().redirectedFrom() ||
        page.url()!==before.origin+prefix+path || await page.locator('[data-preview-error]').count())
      throw Error('Wrong destination for '+name);
    const integration=catalog.screens[action.destination]?.scenario;
    if (action.exactLink && action.destination===integrationTabs[0]) {
      if (world?.scenario!=='private-marketplace' || world.store.teamId!=='product-engineering' ||
          world.store.pins.length!==6 || world.store.pins.some(p=>p.platformId!=='product-engineering-workbench' ||
            p.state!=='enabled' || p.revision!==2) ||
          world.writes.size || world.change || before.pathname!==prefix+catalog.screens[teamMarketplace]?.url ||
          before.search || await storefront(page,world,path)) throw Error('Unexpected team catalog navigation');
    }
    if (action.exactLink && (integration==='store-spoke-github-enable' || integration==='store-spoke-railway-enable')) {
      const form=page.locator('main form[method=post]').first();
      const field=form.locator('select[name=platformId]');
      const release=integration.split('-')[2]+'-1.4.0';
      if (world?.scenario!=='store-spoke-all-marketplace' || world.store.teamId!=='product-engineering' ||
          world.installation.role!=='spoke' || world.writes.size || await field.inputValue()!=='' ||
          await form.locator('input[name=releaseId]').inputValue()!==release ||
          !await form.getByRole('button',{name:'Review activation',exact:true}).isVisible())
        throw Error('Unexpected hosted platform or release');
      await field.selectOption('product-engineering-workbench',{timeout:3000});
      if (await field.inputValue()!=='product-engineering-workbench' || page.url()!==before.origin+prefix+path ||
          world.writes.size || world.change) throw Error('Platform selection must not approve a change');
    }
    if (action.supportVisit) {
      const event=action.supportVisit;
      if (!world || world.triage.queueVisit!==event || world.writes.size) throw Error('Wrong queue event');
      const steps:string[]=[];
      if (event==='priority' || event==='technical') {
        if (!await technicalQueue(page,world,path)) throw Error('Wrong technical queue');
      } else if (event==='boost') {
        const {follow:prepare}=await import('./reach.ts');
        await prepare(page,catalog.screens[action.destination]!,steps,async()=>{throw Error('Unexpected ballot')});
        if (await page.locator('#kind').inputValue()!=='substantive' ||
            await page.locator('#message').inputValue()!=='We reproduced the missing status and are checking the refresh.')
          throw Error('Missing unsent response');
      } else if (event==='text' || event==='redacted') {
        const file=event==='text'?'dns-check.txt':'redacted-dns-report.txt';
        const link=page.getByRole('link',{name:file,exact:true});
        if (!await link.isVisible() || await link.getAttribute('href')!==path+'/files/note' ||
            world.triage.file.name!==file) throw Error('Wrong private report file');
        const address=page.url();
        const responses:string[]=[];
        const record=(r:import('@playwright/test').Response)=>{
          if (r.request().isNavigationRequest()) responses.push([r.url()===address+'/files/note'?'scoped':'unexpected',r.status(),r.headers()['content-type']].join(' '));
        };
        page.on('response',record);
        const [download]=await Promise.all([page.waitForEvent('download',{timeout:5000}),link.click({timeout:3000})])
          .catch(error=>{throw Error('Attachment navigation '+JSON.stringify(responses)+' '+String(error));})
          .finally(()=>page.off('response',record));
        try {
          const bytes=readFileSync(await download.path());
          const expected='Redacted DNS report · preview.studio.example'+(event==='redacted'?'\nPrivate values removed.':'');
          if (download.suggestedFilename()!==file || download.url()!==address+'/files/note' ||
              !bytes.equals(Buffer.from(expected)) || page.url()!==address) throw Error('Wrong attachment body or scope');
          steps.push('Download '+file,createHash('sha256').update(bytes).digest('hex'));
        } finally {await download.delete();}
      } else if (event==='fallback' && !await page.getByText('received · normal · Queue age · Credit check unavailable',{exact:true}).isVisible())
        throw Error('Offline priority was not reported');
      return {status:'ambiguous destination',path,requests:[response.status()],methods:[response.request().method()],link:name,steps};
    }
    if (action.workerEvent) {
      const {follow:prepare}=await import('./reach.ts');
      const target=catalog.screens[action.destination]!;
      const steps:string[]=[];
      if (!world || world.triage.workerEvent!==action.workerEvent || world.writes.size) throw Error('Missing worker history');
      const agent=world.triage.agent;
      const content=page.locator('[data-region=content]');
      if (!await content.getByRole('heading',{name:'Support agent',exact:true}).isVisible() ||
          !await content.getByRole('button',{name:agent.state==='awaiting_auth'?'Connect support account':'Disconnect support account',exact:true}).isVisible() ||
          await content.locator('textarea[name=yaml]').inputValue()!==agent.config.yaml)
        throw Error('Wrong private worker state');
      if (await content.locator('section.workspace-block details[open]').count()) throw Error('Source disclosure leaked into the new worker report');
      if (target.parity) await prepare(page,target,steps,async()=>{throw Error('Unexpected ballot')});
      if (!isDeepStrictEqual(await content.locator('section.workspace-block details li code').allTextContents(),
          [...agent.sources??[],...agent.tools??[]])) throw Error('Wrong draft tools or observation');
      return {status:'ambiguous destination',path,requests:[response.status()],methods:[response.request().method()],link:name,steps};
    }
    if (action.domainVisit) {
      const d=world?.domains;
      const item=d?.items[0];
      if (!world || world.scenario!=='spoke' || world.installation.id!=='studio' || world.writes.size ||
          !world.teams.some(t=>t.id==='product-engineering' && t.role==='owner') ||
          d?.items.length!==1 || d.history.length || d.pending || item?.hostname!=='preview.studio.example' ||
          item.service!=='web' || item.dns!=='verified' || item.https!=='ready' || item.endpoint!=='verified' ||
          !isDeepStrictEqual(item.records.map(r=>[r.type,r.status]),[['CNAME','verified'],['TXT','verified']]) ||
          !item.evidence?.some(e=>e.source==='provider' && e.result==='verified')) throw Error('Missing existing verified web address');
      if (action.domainVisit==='records') {
        await page.locator('.domain-records-block, .domain-records').first().evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
      }
      const moved=await page.locator('.domain-records-block, .domain-records').first().evaluate(el=>{
        for (let parent=el.parentElement;parent;parent=parent.parentElement) if (parent.scrollTop>0) return true;
        return false;
      });
      if (moved!==(action.domainVisit==='records')) throw Error('Wrong DNS scroll position');
    }
    if (action.uploadChoice) {
      const defaults=page.locator('main input[type=file][name=hostingDefaults]');
      const compose=page.locator('main input[type=file][name=compose]');
      const expected=action.uploadChoice==='defaults';
      if (!await compose.isVisible() || !await defaults.isVisible() || await defaults.inputValue() || await compose.inputValue())
        throw Error('Expected a blank Compose upload');
      if (expected) await defaults.setInputFiles({name:'hosting.yaml',mimeType:'application/yaml',buffer:Buffer.from('services: {}\n')});
      const files=await defaults.evaluate(async node=>Promise.all(Array.from((node as HTMLInputElement).files??[],
        async file=>[file.name,file.type,await file.text()])));
      if (await compose.inputValue() || !isDeepStrictEqual(files,expected?[['hosting.yaml','application/yaml','services: {}\n']]:[]))
        throw Error('Wrong local hosting file');
      return {status:'ambiguous destination',path,requests:[response.status()],methods:[response.request().method()],files};
    }
    if (action.importExpired && (!await page.getByRole('link',{name:'Connect GitHub',exact:true}).isVisible() ||
        await page.getByRole('button',{name:'Inspect Compose',exact:true}).count())) throw Error('Missing import blocker');
    if (action.control.record==='starterListing') {
      const {follow:prepare}=await import('./reach.ts');
      const steps:string[]=[];
      const pin=world?.apps.find(a=>a.id==='product-engineering-starter-web')?.source;
      if (pin?.kind!=='source' || pin.sourceTag!=='v0.2.0' || pin.sourceCommit!=='a'.repeat(40) ||
          !await page.getByText('Starter Web · v0.2.0',{exact:true}).isVisible() ||
          await page.locator('textarea[name=changes]').inputValue()!=='') throw Error('Wrong source project');
      await prepare(page,catalog.screens[action.destination]!,steps,async()=>{throw Error('Unexpected ballot')});
      return {status:'ambiguous destination',path,requests:[response.status()],methods:[response.request().method()],link:name,steps};
    }
    return {status:'ambiguous destination',path,requests:[response.status()],methods:[response.request().method()],link:name};
  }
  if (action.firstAdministrator) {
    const form=control.locator('xpath=ancestor::form');
    const storage=await form.locator('[name=dependency-storage]').inputValue({timeout:3000});
    if (!storage.includes('treedx') || await form.locator('[name=dependency-identity]').inputValue()!=='team-identity')
      return {status:'wrong workspace dependencies',storage};
    await form.locator('input[name=firstAdministrator]').fill(action.firstAdministrator,{timeout:3000});
  }
  if (action.ownerEntry==='bootstrap') {
    if (before.hostname!=='127.0.0.1' || before.pathname!==prefix+'/setup/server-owner') throw Error('Expected isolated owner form');
    for (const name of ['password','confirm']) {
      const field=page.locator('main input[type=password][name='+name+']');
      if (await field.inputValue() || await field.getAttribute('minlength')!=='12') throw Error('Incorrect password requirement');
      await field.fill('sample-owner-only');
    }
  }
  if (action.memoryChange) {
    const form=control.locator('xpath=ancestor::form');
    await form.locator('select[name=service]').selectOption(action.memoryChange.service,{timeout:3000});
    await form.locator('input[name=memoryMiB]').fill(String(action.memoryChange.memoryMiB),{timeout:3000});
  }
  const dns=page.locator('[data-domain-results]');
  const priorDns=action.dnsProbe ? await dns.ariaSnapshot() : undefined;
  const beforeHeading = await page.locator('main h1, #kc-page-title').first().innerText({ timeout: 3000 });
  let grantSubmitted=false;
  if (action.providerGrant) {
    const task=action.providerGrant;
    const {resource,subject}=providerTasks[task];
    const field=control.locator('xpath=ancestor::form').getByLabel('Authorized resource');
    if (!world || before.pathname!==prefix+grantPath(task) || before.search!=='?grant='+task ||
        !await page.getByRole('heading',{name:subject,exact:true}).isVisible() ||
        await field.inputValue({timeout:3000})!==(task==='import'?'other':'') ||
        (task==='import' && !await page.getByRole('alert').filter({hasText:'does not match'}).isVisible()))
      throw Error('Wrong initial provider resource');
    await field.selectOption(resource,{timeout:3000});
    if (!prefix && !observeGrant(world,task,await field.inputValue())) throw Error('Unexpected provider scope');
  }
  const requests: number[] = [];
  const methods: string[] = [];
  page.on('response', (r) => {
    const request = r.request();
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      if (action.providerGrant && request.url()===before.href && request.method()==='POST') {
        const form=new URLSearchParams(request.postData()??'');
        grantSubmitted=form.getAll('resource').length===1 && form.get('resource')===providerTasks[action.providerGrant].resource &&
          form.get('next')==='review';
      }
      requests.push(r.status());
      methods.push(request.method());
    }
  });
  if (action.integrationReview==='release-changed') {
    const digest='sha256:'+createHash('sha256').update('@northline/zone-tools1.0.6').digest('hex');
    if (world?.editions.invalidatedDigest!==digest || before.pathname+before.search!==prefix+catalog.screens[action.destination]?.url ||
        await page.locator('input[name=expectedDigest]').inputValue()!==digest ||
        await page.locator('input[name=expectedStatus]').inputValue()!=='in_review' ||
        await page.locator('textarea[name=reason]').inputValue()!=='The release matches the declared capabilities and verified digest.')
      throw Error('Missing reviewed Northline artifact');
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    if (page.url()!==before.href || methods.join()!=='POST' || requests.join()!=='200' ||
        !await page.getByRole('alert').filter({hasText:'This release changed. Reload the current evidence before deciding.'}).isVisible() ||
        await page.locator('input[name=expectedStatus]').inputValue()!=='in_review' ||
        await page.locator('input[name=expectedDigest]').inputValue()!==digest)
      throw Error('Expected the stale decision to be blocked');
    return {status:'ambiguous destination',path:before.pathname.slice(prefix.length)+before.search,methods,requests};
  }
  if (action.repositoryConflict) {
    const form=control.locator('xpath=ancestor::form');
    const input=form.locator('[name=repositoryName]');
    const path=catalog.screens[action.destination]!.url!;
    if (before.href!==before.origin+prefix+path || await input.inputValue()!=='studio-notes' ||
        !world?.editions.receipts.some(row=>row.teamId==='product-engineering' && row.id==='starter-010' &&
          row.pin.kind==='source' && row.pin.sourceTag==='v0.1.0')) throw Error('Missing organization draft');
    await input.fill('studio-web');
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    if (page.url()!==before.href || !await page.getByText('This repository name is taken.',{exact:true}).isVisible() ||
        await input.inputValue()!=='studio-web') throw Error('Wrong repository conflict');
    return {status:'ambiguous destination',methods,requests,path,conflict:'studio-web'};
  }
  if (action.editionDraft) {
    const {follow:prepare}=await import('./reach.ts');
    const target=catalog.screens[action.destination]!;
    const steps:string[]=[];
    const path=target.url!;
    if (before.href!==before.origin+prefix+path || !await control.isVisible()) throw Error('Wrong Field Notes entry');
    const form=control.locator('xpath=ancestor::form');
    const expected=action.editionDraft==='grant'
      ? {buyerTeamId:'product-engineering',localEnd:'2027-04-01T12:00'}
      : {version:'0.2.4',delivery:'hub_registry',changes:action.editionDraft==='upload'?'':'Keep the verified application state after reopening the workspace.'};
    await prepare(page,target,steps,async()=>{throw Error('Unexpected ballot')});
    for (const [key,value] of Object.entries(expected)) {
      const field=form.locator('[name='+key+']');
      if (await field.count()!==1 || await field.inputValue()!==value) throw Error('Incorrect draft field '+key+' '+steps);
    }
    if (page.url()!==before.href || methods.length) throw Error('Field Notes draft submitted');
    return {status:'ambiguous destination',methods,requests,path,steps};
  }
  if (action.packageDraft) {
    const {follow:prepare}=await import('./reach.ts');
    const target=catalog.screens[action.destination]!;
    const steps:string[]=[];
    const path=target.url!;
    const rejected=action.packageDraft==='rejected';
    const form=control.locator('xpath=ancestor::form');
    if (page.url()!==before.origin+prefix+path || await form.locator('input[name=package]').inputValue()!=='')
      throw Error('Expected an empty package submission');
    await prepare(page,target,steps,async()=>{throw Error('Unexpected ballot')});
    if (page.url()!==before.href || !steps.includes('Edit package') || steps.includes('Submit package')!==rejected ||
        (!rejected && methods.length) || (rejected && (methods.join()!=='POST' ||
          !await page.getByText('Official releases require a provenance attestation.',{exact:true}).isVisible())))
      throw Error('Wrong integration draft '+JSON.stringify([steps,requests,methods,page.url()]));
    return {status:'ambiguous destination',methods,requests,path,steps};
  }
  if (action.composeDraft) {
    const {follow:prepare}=await import('./reach.ts');
    const target=catalog.screens[action.destination]!;
    const steps:string[]=[];
    const path=target.url!;
    const invalid=action.composeDraft==='invalid';
    const form=control.locator('xpath=ancestor::form');
    if (page.url()!==before.origin+prefix+path || await form.locator('input[name=displayName]').inputValue()!=='')
      throw Error('Expected an empty GitHub import');
    await prepare(page,target,steps,async()=>{throw Error('Unexpected ballot')});
    if (page.url()!==before.href || !steps.includes('Edit tag') || steps.includes('Submit displayName')!==invalid ||
        (!invalid && methods.length) || (invalid && (methods.join()!=='POST' ||
          !await page.getByText('The hosting file refers to a missing service.',{exact:true}).isVisible())))
      throw Error('Wrong Compose draft '+JSON.stringify([steps,requests,methods,page.url()]));
    return {status:'ambiguous destination',methods,requests,path,steps};
  }
  if (action.settingReview) {
    const label=action.settingReview==='label';
    const path=catalog.screens[action.destination]!.url!;
    const base=before.origin+prefix;
    const form=control.locator('xpath=ancestor::form');
    if (label) {
      const field=form.locator('input[name=variableValue]');
      if (await field.inputValue()!=='Studio Field Log' || !await form.locator('[name=configurationRevision]').inputValue())
        throw Error('Missing versioned Studio Web draft');
    } else {
      const role=form.locator('select[name=role][required]');
      if (await role.count()!==1 || !await role.isVisible()) throw Error('Missing public role selector '+await form.innerText());
      if (await role.inputValue()!=='' || await control.getAttribute('value')!=='public') throw Error('Wrong enrollment form');
      await role.selectOption('member');
    }
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    const review=page.url().slice((base+'/dashboard/changes/').length);
    if (page.url()!==base+'/dashboard/changes/'+review || !new RegExp('^app-[0-9]+-'+(label?'apply_configuration':'change_enrollment')+'$').test(review) ||
        methods.join()!=='POST,GET' || requests.join()!=='303,200') throw Error('Unexpected plan '+page.url()+' '+requests);
    if (label) {
      if (!(await page.locator('main').innerText()).includes('Studio Field Log')) throw Error('Incorrect label review');
      await page.goBack({waitUntil:'load',timeout:5000});
      if (page.url()!==before.href) throw Error('Wrong editor history');
    } else {
      if (!await page.getByRole('heading',{name:'Review public app registration',exact:true}).isVisible() ||
          !await page.getByText('member',{exact:true}).isVisible()) throw Error('Incorrect role review '+JSON.stringify(await page.getByRole('heading').allTextContents()).slice(0,175));
      await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),
        page.getByRole('button',{name:'Enable public registration',exact:true}).click({timeout:3000})]);
      if (page.url()!==base+'/dashboard/operations/'+review ||
          !await page.getByRole('heading',{name:'Public registration verified',exact:true}).isVisible())
        throw Error('Unverified registration '+page.url());
    }
    const link=page.getByRole('link',{name:label?'App settings':'Back to app access',exact:true}).filter({visible:true});
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
    if (page.url()!==base+path) throw Error('Wrong setting return '+page.url());
    return {status:'ambiguous destination',methods,requests,path,review};
  }
  if (action.settingStep) {
    const step=action.settingStep;
    if (step==='header') {
      const path=catalog.screens[action.destination]!.url!;
      const href=await control.evaluate(node=>(node as HTMLAnchorElement).href);
      if (![before.origin+prefix+path,before.origin+path].includes(href)) throw Error('Wrong display editor');
      await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
      const input=page.getByRole('textbox',{name:'Public header label',exact:true});
      if (page.url()!==before.origin+prefix+path || await input.inputValue()!=='Studio Web') throw Error('Incorrect saved label');
      await input.fill('Studio Field Log');
      await input.blur();
      if (await input.inputValue()!=='Studio Field Log' || methods.join()!=='GET' || requests.join()!=='200') throw Error('Incorrect draft');
      return {status:'ambiguous destination',path,requests,methods,draft:'Studio Field Log'};
    }
    const edit=step.endsWith('-editor');
    const variable=step==='save-brand' || step==='variable-editor';
    const field=variable?'#variable-editor input[name=variableValue]':'#secret-editor textarea.secret-entry';
    const target=page.locator(field);
    const path=catalog.screens[action.destination]!.url!;
    const fragment=edit?'#'+step:variable?'#environment-variables':'#environment-secrets';
    const destination=before.origin+prefix+path+fragment;
    if (edit) {
      const href=await control.evaluate(node=>(node as HTMLAnchorElement).href);
      if (![destination,before.origin+path+fragment].includes(href)) throw Error('Wrong editor link '+href);
    } else {
      if (!await target.isVisible() || await target.inputValue()!==(variable?'Workbench':'') ||
          !await target.locator('xpath=ancestor::form').getByRole('button',{name,exact:true}).and(control).isVisible())
        throw Error('Unexpected initial setting '+step);
      await target.fill(variable?'Studio Field Log':'example-app-secret');
    }
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    if (page.url()!==destination || !await page.locator(fragment).isVisible() ||
        methods.join()!==(edit?'GET':'POST,GET') || requests.join()!==(edit?'200':'303,200') ||
        (edit ? !await target.isVisible() || await target.inputValue()!==(variable?'Workbench':'') : await target.count()!==0) ||
        (!edit && variable && !await page.getByText('Studio Field Log',{exact:true}).first().isVisible()) ||
        (await page.content()).includes('example-app-secret')) throw Error('Wrong setting result '+step+' '+page.url());
    return {status:'ambiguous destination',path,requests,methods,arrivalAnchor:fragment};
  }
  if (action.label==='Verify registry connection') {
    const path='/dashboard/teams/product-engineering/connections/registry';
    const base=before.origin+prefix;
    const form=page.locator('#upstream-registry');
    if (before.href!==base+path+'?connect=1' || !world || world.scenario!=='access-upstream-new' ||
        world.installation.id!=='studio' || !world.teams.some(t=>t.id==='product-engineering' && t.role==='owner'))
      throw Error('Unexpected registry attachment scope');
    await form.locator('input[name=origin]').fill('https://registry.example');
    await form.locator('input[name=repository]').fill('workbench/web');
    await page.locator('input[form=upstream-registry][name=digest]').fill('sha256:'+'5'.repeat(64));
    await form.locator('input[data-private][type=text]').fill('example-reader');
    await form.locator('input[data-private][type=password]').fill('synthetic-pull-only');
    const [arrival]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    const post=arrival?.request().redirectedFrom();
    const data=new URLSearchParams(post?.postData()??'');
    if (arrival?.status()!==200 || arrival.request().method()!=='GET' || post?.method()!=='POST' || post.url()!==before.href ||
        post.redirectedFrom() || (await post.response())?.status()!==303 || !data.get('encryptedHandoff')?.startsWith('v1.') ||
        [...data.values()].some(v=>v.includes('synthetic-pull-only') || v.includes('example-reader')) ||
        page.url()!==base+'/dashboard/operations/registry-1' ||
        !await page.getByRole('heading',{name:'Upstream image verified',exact:true}).isVisible())
      throw Error('Missing registry verification '+JSON.stringify([page.url(),methods,requests]));
    const link=page.getByRole('link',{name:'Back to container registry',exact:true});
    const [back]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
    if (back?.status()!==200 || back.request().redirectedFrom() || page.url()!==base+path ||
        !await page.getByRole('link',{name:'Verify another registry image',exact:true}).isVisible())
      throw Error('Missing saved registry');
    return {status:'ambiguous destination',path,requests,methods};
  }
  const clicked = await control.evaluateHandle((element) => {
    const events: string[] = [String(element.getBoundingClientRect().y)];
    for (const type of ['pointerdown', 'pointerup', 'click'])
      document.addEventListener(
        type,
        (event) => {
          const target = event.target as Element;
          events.push(
            type +
              ' ' +
              (event as PointerEvent).clientY +
              ' / ' +
              element.getBoundingClientRect().y +
              ' ' +
              target.localName +
              ' ' +
              (element.contains(target) ? 'inside' : 'outside'),
          );
        },
        { capture: true, once: true },
      );
    const outcome = {
      events,
      activated: false,
      kind: element.localName,
      wrapped: element.getClientRects().length > 1,
    };
    element.addEventListener(
      'click',
      (event) => {
        outcome.activated = event.isTrusted;
      },
      { once: true },
    );
    return outcome;
  });
  if (reply) {
    if (!(await title.isVisible()) || !(await support.isVisible()) || (await sent.count()) || !(await editor.isEditable()))
      return {status:'wrong initial conversation'};
    await editor.fill(answer);
  }
  const filters = page.locator('main form.catalog-form');
  if (action.setupChoice) {
    const choice=page.locator('input[name=marketplace]');
    const failed=action.setupChoice==='retry';
    if (world?.owner?.setup.currentStep!=='connect_services' ||
        world.owner.setup.marketplace!==(failed?'failed':'unconnected') ||
        await control.getAttribute('value')!=='services' || !await choice.isChecked() ||
        await page.getByText('Platfolio could not verify the marketplace connection. Retry from setup or connect later.',{exact:true}).isVisible()!==failed)
      throw Error('Wrong starting marketplace choice');
    if (action.setupChoice==='defer') await choice.uncheck({timeout:3000});
  }
  if (action.proposalFilter) {
    if (await filters.locator('[name=state]').inputValue() || await filters.locator('[name=q]').inputValue())
      return {status:'unexpected initial filters'};
    if (action.proposalFilter==='accepted') await filters.locator('[name=state]').selectOption('accepted');
    else await filters.locator('[name=q]').fill('zebra');
  }
  if (summary && (await evidence.evaluate(el=>el.hasAttribute('open')))===expanding)
    return {status:'wrong initial disclosure'};
  if (action.promotionReview) {
    const form=control.locator('xpath=ancestor::form');
    const pin='sha256:'+(action.promotionReview==='replace'?'3':'b').repeat(64);
    if (before.pathname!==prefix+'/dashboard/teams/product-engineering/apps/field-notes/environments/staging/deployments/field-notes-022-staging' ||
        before.search || await form.locator('[name=productionDigest]').inputValue()!==pin ||
        await control.getAttribute('value')!=='promote_release') return {status:'unexpected staging promotion form'};
  }
  if (action.starterImport==='prepare') {
    if (world?.scenario!=='managed' || world.installation.role!=='spoke' ||
        !world.teams.some(t=>t.id==='product-engineering' && t.role==='owner') ||
        before.pathname!==prefix+'/dashboard/teams/product-engineering/apps/new' ||
        before.search!=='?receipt=starter-web' || world.apps.some(a=>a.id==='product-engineering-starter-web'))
      throw Error('Missing initial starter receipt or duplicate app');
    await page.locator('main input[name=displayName]').fill('Starter Web',{timeout:3000});
    await page.locator('main select[name=repository]').selectOption('platfolio-fixtures/research-web',{timeout:3000});
  }
  if (action.label==='Pay invoice on Stripe' &&
      (before.pathname!==prefix+'/dashboard/teams/fractalsynapse/development' ||
       before.search!=='?invoice=INV-1301&due=1' || !await page.getByRole('heading',{name:'Payment due',exact:true}).isVisible() ||
       !(await page.locator('main').innerText()).includes('0 paid credits · 100 total')))
    throw Error('Missing pending January invoice');
  const archives=action.destination==='managed-app-storage-wait';
  if (archives && (world?.scenario!=='managed' ||
      before.pathname!==prefix+'/dashboard/teams/product-engineering/apps/research-library/environments/production/configuration' ||
      before.search!=='?setup=services' || world.services.bindings.some(b=>b.serviceId==='archives') ||
      !world.teams.some(team=>team.id==='product-engineering' && team.role==='owner')))
    throw Error('Expected a new Archives request from Research Library');
  const proposalTeam=before.pathname===prefix+'/dashboard/create-team' && before.search==='?next=/proposals/guided-custom-domains' && name==='Create team';
  if (proposalTeam) {
    const display=page.getByRole('textbox',{name:'Team name',exact:true});
    const address=page.getByRole('textbox',{name:'Team address',exact:true});
    if (await display.inputValue() || await address.inputValue() || !prefix && (world?.scenario!=='newcomer' || world.teams.length))
      throw Error('Expected a new owner without teams');
    await display.fill('Harbor Studio');
    if (await address.inputValue()!=='harbor-studio') throw Error('Missing suggested address');
  }
  if (action.removalScope) await confirmRemoval(page,prefix,world,action.removalScope);
  const reservation=action.destination==='priority-credits-feedback-pf-1047-credit-review-team-credits-draft-confirmed-7d001fe5';
  if (reservation) {
    const form=page.locator('main form[method=post]');
    if (before.pathname!==prefix+'/priority-credits/feedback/review-dns' || before.search ||
        name!=='Reserve from Fractal Synapse' || !await form.getByRole('button',{name,exact:true}).and(control).isVisible() ||
        await form.locator('[name=teamId]').inputValue()!=='fractalsynapse' ||
        !await form.getByText((world && paidReview(world)?'50':'150')+' credits available · december-2026 UTC',{exact:true}).isVisible() ||
        !await page.getByText('Reserve '+(action.approveCredits??3)+' credits for this feedback.',{exact:true}).isVisible())
      throw Error('Incorrect funding review');
  }
  const optionalSecret=world?.scenario==='app-applied' && before.search==='?secret=EXCHANGE_SECRET';
  if (optionalSecret) {
    const form=page.getByRole('form',{name:'Set EXCHANGE_SECRET',exact:true});
    const input=form.locator('textarea.secret-entry');
    if (before.pathname!==prefix+'/dashboard/teams/product-engineering/apps/field-notes/environments/staging/configuration' ||
        !await form.isVisible() || await input.inputValue() ||
        !await form.getByRole(name==='Cancel'?'link':'button',{name,exact:true}).and(control).isVisible())
      throw Error('Incorrect Field Notes secret editor');
    await input.fill('example-app-secret');
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
  } else if (action.vaultStep) {
    const {submitVault}=await import('./vault.ts');
    await submitVault(page,control,action.vaultStep);
  } else if (action.privateLogin) {
    const variant=action.privateLogin;
    const form=page.locator('#kc-form-login');
    if (!world || world.installation.role!=='spoke' || world.scenario!=='identity-private' ||
        !await form.locator('#kc-login').and(control).isVisible() || await page.locator('#kc-register').count() ||
        await page.locator('#social-github').isVisible()!==(variant==='provider') ||
        await page.locator('#platfolio-hub-link').isVisible()!==(variant==='hub') ||
        await form.locator('input[type=password]').inputValue()!=='') throw Error('Unexpected private options '+variant);
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    if (response?.status()!==200 || response.request().redirectedFrom() || response.request().method()!=='GET')
      throw Error('Unexpected local sign-in response');
    await page.locator('astro-island[client="load"][ssr]').first().waitFor({state:'detached',timeout:5000});
  } else if (action.control?.name==='Save private draft') {
    const path='/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-014';
    const outcome=page.getByRole('textbox',{name:'Proposed outcome',exact:true});
    const revision=control.locator('xpath=ancestor::form').locator('[name=etag]');
    const initial=await revision.inputValue({timeout:3000});
    const revised='Show the last verified result with a refresh indicator and a retry action.';
    if (!initial || before.href!==before.origin+prefix+path+'?edit=1' ||
        !await page.getByText('draft · Revision 1',{exact:true}).isVisible() ||
        await outcome.inputValue()!=='Keep the last verified result visible while refreshing domain status.')
      throw Error('Expected original private draft');
    await outcome.fill(revised);
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    if (requests.join()!=='303,200' || methods.join()!=='POST,GET' || page.url()!==before.origin+prefix+path ||
        !await page.getByText('draft · Revision 2',{exact:true}).isVisible() ||
        await outcome.inputValue()!==revised || !await revision.inputValue() || await revision.inputValue()===initial)
      throw Error('Draft save failed '+JSON.stringify([methods,requests,page.url(),await page.locator('main [role=alert]').allTextContents()]));
    return {status:'ambiguous destination',path,methods,requests};
  } else if (action.validatePackage) {
    const {entry,status}=packageHistory(action.validatePackage,action.destination);
    if (before.pathname!==prefix+'/dashboard/teams/product-engineering/marketplace' || before.search!=='?view='+entry)
      throw Error('Wrong package entry');
    const path='/dashboard/teams/product-engineering/marketplace?view=integrations&add=1';
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    const main=page.locator('main');
    const pkg=main.getByLabel('Package',{exact:true});
    const version=main.getByLabel('Exact version',{exact:true});
    if (page.url()!==before.origin+prefix+path || requests.join()!=='200' || !await pkg.isVisible() ||
        await pkg.inputValue()!=='' || await version.inputValue()!=='' || await main.locator('input[name=validationId]').count())
      throw Error('Expected a fresh private package form');
    await pkg.fill('@northline/dns');
    await version.fill(action.validatePackage.split('@')[2]!);
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),
      main.getByRole('button',{name:'Validate package',exact:true}).click({timeout:3000})]);
    if (status===422) {
      const error=main.getByRole('alert');
      if (page.url()!==before.origin+prefix+path || methods.join()!=='GET,POST' || requests.join()!=='200,200' ||
          !await error.isVisible() || !(await error.innerText()).includes('Unsupported integration SDK') ||
          await main.locator('input[name=validationId],select[name=platformId]').count() ||
          await main.getByText('Package verified',{exact:true}).count() ||
          !await main.getByRole('button',{name:'Validate package',exact:true}).isVisible())
        throw Error('Wrong package rejection '+JSON.stringify([methods,requests,await error.allTextContents()]));
      return {status:'ambiguous destination',path,methods,requests,entry};
    }
    const platform=main.getByRole('combobox',{name:'Hosted platform',exact:true});
    const digest='sha256:'+createHash('sha256').update(action.validatePackage).digest('hex');
    if (page.url()!==before.origin+prefix+path || methods.join()!=='GET,POST' || requests.join()!=='200,200' ||
        !await main.getByText('Package verified',{exact:true}).isVisible() ||
        !await main.getByText(action.validatePackage,{exact:true}).isVisible() ||
        !await main.getByText(digest,{exact:true}).isVisible() ||
        !await main.getByText('Manage DNS records in an approved zone',{exact:true}).isVisible() ||
        !await platform.isVisible() || await platform.inputValue()!=='' ||
        await main.locator('input[name=validationId]').inputValue()!=='package-0')
      throw Error('Unverified package '+JSON.stringify([methods,requests,await platform.count(),
        await main.locator('input[name=validationId]').getAttribute('value',{timeout:1000}),
        await main.locator('code').allTextContents(),await platform.allTextContents()]));
    await platform.selectOption('product-engineering-workbench');
    await platform.blur();
    if (!await main.getByRole('button',{name:'Review activation',exact:true}).isEnabled()) throw Error('Missing activation review');
    return {status:'ambiguous destination',path,methods,requests,entry};
  } else if (action.loginFailure) {
    const form=page.locator('form#kc-form-login[method=post]');
    const retry=before.pathname.endsWith('/invalid') || before.search==='?step=invalid';
    const invalid=page.getByText('Invalid username or password.',{exact:true});
    if (!await form.locator('input#kc-login[type=submit]').and(control).isVisible() ||
        await invalid.isVisible()!==retry || await form.locator('input[type=password]').inputValue()!=='')
      throw Error('Wrong login form before failure');
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    const path=page.url().slice((before.origin+prefix).length);
    if (response?.status()!==200 || response.request().method()!=='GET' || response.request().redirectedFrom() ||
        response.request().postData() || requests.join()!=='200' || methods.join()!=='GET' ||
        page.url()!==before.origin+prefix+catalog.screens[action.destination]?.url ||
        !await page.locator('#kc-page-title').isVisible() ||
        action.loginFailure==='credentials-rejected' && (!await invalid.isVisible() ||
          await form.locator('[aria-invalid=true]').count()!==2))
      throw Error('Wrong login failure '+JSON.stringify([path,requests,methods,await page.locator('h1').allTextContents()]));
    return {status:'ambiguous destination',path,requests,methods,loginFailure:action.loginFailure,retry};
  } else if (action.standaloneIssuer) {
    const link=action.control?.role==='link';
    const recovery=action.destination==='keycloak-update-password';
    if (!link) {
      const form=recovery?'kc-reset-password-form':action.destination==='keycloak-verify-email'?'kc-register-form':'kc-passwd-update-form';
      if (!await control.and(page.locator('#'+form+'[method=post] button[type=submit]')).isVisible())
        throw Error('Missing standalone issuer form '+form);
    }
    const navigate=async (button:typeof control)=> {
      const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),button.click({timeout:3000})]);
      if (response?.status()!==200 || response.request().method()!=='GET') throw Error('Standalone issuer navigation failed');
      return response.request();
    };
    let request=await navigate(control);
    if (recovery) {
      if (request.redirectedFrom() || request.url()!==before.origin+prefix+'/identity/action-result?step=sent' ||
          !/email/i.test(await page.locator('#kc-page-title').innerText())) throw Error('Missing reset receipt');
      request=await navigate(page.getByRole('link',{name:'Continue to Platfolio',exact:true}));
    }
    const redirect=request.redirectedFrom();
    const initial=redirect?.redirectedFrom();
    const path=catalog.screens[action.destination]!.url!;
    const step={'/identity/register':'register','/identity/forgot-password':'recovery','/identity/verify-email':'verify',
      '/identity/update-password':'update','/identity/action-result':'updated'}[path];
    if (!step || !redirect || redirect.url()!==before.origin+prefix+path+'?step='+step ||
        (await redirect.response())?.status()!==303 || request.url()!==before.origin+prefix+path ||
        page.url()!==request.url() || !await page.locator('#kc-page-title').isVisible() ||
        (link && !prefix ? !initial || initial.redirectedFrom() || (await initial.response())?.status()!==303 ||
          new URL(initial.url()).pathname!=='/realms/platfolio/login-actions/'+(step==='register'?'registration':'reset-credentials') :
          !!initial)) throw Error('Unexpected standalone issuer handoff '+JSON.stringify([page.url(),redirect?.url(),initial?.url()]));
    return {status:'ambiguous destination',standalone:step,path,requests,methods};
  } else if (action.identityForm) {
    const step=action.identityForm;
    const form={register:'kc-register-form',update:'kc-passwd-update-form',recovery:'kc-reset-password-form'}[step];
    const submit=page.locator('#'+form+'[method=post] button[type=submit]');
    if (await submit.count()!==1 || !await submit.and(control).isVisible()) throw Error('Wrong Keycloak form');
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    if (response?.status()!==200 || response.request().method()!=='GET' || response.request().redirectedFrom())
      throw Error('Unexpected local issuer submission');
    if (step==='recovery') {
      const link=page.getByRole('link',{name:'Continue to Platfolio',exact:true});
      if (page.url()!==before.origin+prefix+'/identity/action-result?step=sent' ||
          !/email/i.test(await page.locator('#kc-page-title').innerText()) || !await link.isVisible())
        throw Error('Missing reset instructions');
      await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
    }
  } else if (action.label==='Continue to Stripe') await paymentDocument(page,control);
  else if (name==='Continue with GitHub') {
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}), control.click({timeout:3000})]);
    const cancel=action.label==='Cancel GitHub consent';
    const form=page.locator('main form[method="post"]');
    const allow=form.getByRole('button',{name:'Continue',exact:true});
    const decline=form.getByRole('button',{name:'Cancel',exact:true});
    if (page.url()!==before.origin+prefix+'/identity/provider' || requests.join()!=='200' ||
        !await page.getByRole('heading',{name,exact:true}).isVisible() ||
        !await page.getByText('Share your verified email with Platfolio to continue signing in.',{exact:true}).isVisible() ||
        !await allow.isVisible() || !await decline.isVisible() || await allow.getAttribute('name')!=='allow' ||
        await allow.getAttribute('value')!=='yes' || await form.locator('input').count())
      throw Error('Unexpected local GitHub permission prompt '+JSON.stringify([page.url(),requests,
        await page.locator('h1').allTextContents(), await form.count(),await allow.count(),await decline.count(),
        await form.locator('input').count()]));
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),
      (cancel?decline:allow).click({timeout:3000})]);
    if (requests.join()!=='200,303,200' || methods.join()!=='GET,POST,GET' ||
        page.url()!==before.origin+prefix+(cancel?'/sign-in?step=retry':'/identity/action-result?step=linked') ||
        (cancel ? !await page.getByRole('link',{name,exact:true}).isVisible() ||
          !await page.getByRole('button',{name:'Sign in',exact:true}).isVisible() ||
          !await page.getByText('GitHub sign-in could not finish. Try GitHub again or use your local Platfolio account.',{exact:true}).isVisible()
        : !await page.getByRole('heading',{name:'GitHub account verified',exact:true}).isVisible() ||
          await page.getByRole('link',{name:'Continue to Platfolio',exact:true}).getAttribute('href')!=='/integrations'))
      throw Error('Unexpected local GitHub return '+JSON.stringify([methods,requests,page.url()]));
  } else if (action.destination==='fractal-saved-release-draft' || action.destination==='fractal-saved-service-draft') {
    return {...await saveSellerDraft(page,control,prefix,action.destination==='fractal-saved-service-draft',methods,requests,world)};
  } else if (action.destination==='fractal-development-november-refund' || action.destination==='fractal-development-january-unpaid') {
    return {...await returnToBilling(page,control,prefix,action.destination==='fractal-development-january-unpaid',methods,requests,world)};
  } else if (action.label==='Configure hosting' && action.control?.name==='Configure staging') {
    const base='/dashboard/teams/product-engineering/apps/';
    const path=base+'workbench/environments/staging/configuration?hosting=edit';
    const mode=action.destination==='workbench-hosting-from-file'?'inspect-file':'inspect';
    if (before.href!==before.origin+prefix+base+'new?draft=product-engineering-workbench' || world?.appRecords.mode!==mode)
      throw Error('Wrong inspected Workbench source');
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    if (page.url()!==before.origin+prefix+path || requests.join()!=='200' || methods.join()!=='GET')
      throw Error('Wrong Workbench editor '+page.url());
    return {status:'ambiguous destination',path,requests,methods,inspected:mode};
  } else if (action.label==='Configure hosting' && action.control?.name==='Choose hosting') {
    const base='/dashboard/teams/product-engineering/apps/';
    const app='product-engineering-studio-web';
    const path=base+'studio-web/environments/staging/configuration?hosting=edit';
    const form=control.locator('xpath=ancestor::form');
    if (before.href!==before.origin+prefix+base+'new?draft='+app ||
        !await form.getByRole('heading',{name:'Studio Web',exact:true}).isVisible() ||
        !await form.getByText('Staging and Production',{exact:true}).isVisible()) throw Error('Wrong starter environment');
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    if (methods.join()!=='POST,GET' || requests.join()!=='303,200' || page.url()!==before.origin+prefix+path ||
        !isDeepStrictEqual(world?.apps.find(a=>a.id===app)?.environments,['staging','production']))
      throw Error('Incorrect starter preparation '+JSON.stringify([page.url(),methods,requests,world?.apps.find(a=>a.id===app)?.environments]));
    return {status:'ambiguous destination',path,methods,requests,starter:app};
  } else if (action.destination==='dashboard-teams-fractalsynapse-publishing-published-4b840460') {
    const base='/dashboard/teams/fractalsynapse/publishing';
    const editor=base+'/field-notes';
    const release=world?.editions.releases.find(row=>row.listingId==='field-notes' && row.version==='0.2.1');
    if (before.href!==before.origin+prefix+base || world?.editions.teamId!=='fractalsynapse' ||
        release?.status!=='published' || release.id!=='0.2.1' || await control.getAttribute('href')!==editor)
      throw Error('Missing published Field Notes 0.2.1 for Fractal Synapse');
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    const row=page.locator('main ul.workspace-list > li').filter({has:page.getByText(release.version,{exact:true})});
    const record=row.getByRole('link',{name:'View delivery record',exact:true});
    const path=editor+'?release='+release.id;
    if (page.url()!==before.origin+prefix+editor || !await row.getByText('published',{exact:true}).isVisible() ||
        await record.getAttribute('href')!==path) throw Error('Missing release in listing editor '+page.url());
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),record.click({timeout:3000})]);
    if (page.url()!==before.origin+prefix+path || methods.join()!=='GET,GET' || requests.join()!=='200,200' ||
        !await page.getByRole('navigation',{name:'Breadcrumb'}).getByText('Release 0.2.1',{exact:true}).isVisible())
      throw Error('Missing published release record '+page.url());
    return {status:'ambiguous destination',path,methods,requests,editor};
  } else if (action.destination==='publishing-tagged-compose-blocked') {
    const tag=page.getByLabel('Git tag',{exact:true});
    if (await page.getByRole('alert').count() || !await tag.isVisible() ||
        await tag.inputValue()!=='0.0.0-platfolio.63db8d5.ghcr' ||
        await page.locator('input[name=repository]').inputValue()!==before.searchParams.get('repository'))
      throw Error('Missing exact release source before review');
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    const alert=page.locator('main [role=alert]');
    const message='The pinned image could not be pulled from the public registry.';
    if (response?.status()!==200 || response.request().redirectedFrom() || page.url()!==before.href ||
        methods.join()!=='POST' || requests.join()!=='200' || !await alert.isVisible() ||
        (await alert.innerText()).trim()!==message || await tag.inputValue()!=='0.0.0-platfolio.63db8d5.ghcr' ||
        await page.getByRole('button',{name:'Approve and publish',exact:true}).count())
      throw Error('Missing registry blocker '+JSON.stringify([page.url(),methods,requests,await alert.allTextContents()]));
    return {status:'ambiguous destination',registryBlocker:message,path:before.pathname.slice(prefix.length)+before.search,methods,requests};
  } else if (action.destination==='dashboard-teams-workspace-connections-railway-token-discovery-confirm-122a879a') {
    const form=page.getByRole('form',{name:'Railway workspace token',exact:true});
    const path='/dashboard/teams/product-engineering/connections/railway';
    if (before.href!==before.origin+prefix+path || !await form.isVisible() ||
        await form.locator('input[type=password]').inputValue()!=='example-only-workspace')
      throw Error('Expected the offline Railway workspace example');
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    const review=page.getByRole('form',{name:'Confirm Railway workspace',exact:true});
    if (response?.status()!==200 || response.request().redirectedFrom() || page.url()!==before.href ||
        requests.join()!=='200' || methods.join()!=='POST' || !await review.isVisible() ||
        !await review.getByRole('button',{name:'Connect Internal Platfolio',exact:true}).isVisible() ||
        !await review.getByText('Internal Platfolio',{exact:true}).isVisible() ||
        await page.locator('.workspace-error,[data-preview-error]').count())
      throw Error('Unexpected Railway review '+JSON.stringify([requests,methods,await review.allTextContents()]));
    await page.locator('astro-island[client="load"][ssr]').first().waitFor({state:'detached',timeout:5000});
    await page.mouse.move(0,0);
    await page.evaluate(async()=>{await document.fonts.ready});
    return {status:'ambiguous destination',path,requests,methods,tokenReview:'connect'};
  } else if (action.quantityReview || action.quantityReturn) {
    const path='/dashboard/changes/change-development-capacity';
    const scope=world?.commerce.teamId;
    if (!world || !scope || !['fractalsynapse','harbor-studio'].includes(scope)) throw Error('Wrong renewal team');
    const base='/dashboard/teams/'+scope+'/development';
    const planning=!!action.quantityReview;
    const quantity=action.quantityReview??world.commerce.subscriptions[0]?.nextCapacity;
    const initial=structuredClone([world.commerce.subscriptions,world.commerce.budget,world.commerce.invoices,world.commerce.orders]);
    if (!quantity || before.pathname!==prefix+(planning?base:path) ||
        planning && (await page.locator('[name=paidCreditQuantity]').inputValue()!==String(quantity) ||
          await page.locator('[name=action][value=change_next_quantity]').count()!==1)) throw Error('Wrong subscription form');
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    const target=planning?path:base;
    if (page.url()!==before.origin+prefix+target || requests.join()!==(planning?'303,200':'200') ||
        methods.join()!==(planning?'POST,GET':'GET') ||
        !isDeepStrictEqual(initial,[world.commerce.subscriptions,world.commerce.budget,world.commerce.invoices,world.commerce.orders]))
      throw Error('Subscription changed during review');
    if (!prefix && (world.change?.plan.scope.teamId!==scope || world.change.plan.id!=='change-development-capacity' ||
        world.change.approval || world.change.operation || !isDeepStrictEqual(world.change.plan.changes,
          [quantity+' paid credits next month · $'+(quantity/2).toFixed(2),'Current credits remain available until 2027-01-01.'])))
      throw Error('Unverified renewal plan');
    return {status:'ambiguous destination',path:target,requests,methods};
  } else if (action.scheduledReview) {
    const planning=action.scheduledReview==='plan';
    const base='/dashboard/teams/fractalsynapse/development';
    const path='/dashboard/changes/change-development-capacity';
    const sub=world?.commerce.subscriptions[0];
    const order=world?.commerce.orders.get('development-inv-1042');
    if (!sub || !order || order.teamId!=='fractalsynapse' || order.state!=='processing' ||
        sub.status!=='pending' || sub.capacity!==0 || sub.nextCapacity!==50 || sub.revision!==1 ||
        before.href!==before.origin+prefix+(planning?base:path)) throw Error('Expected pending Fractal Synapse subscription');
    const initial=structuredClone({sub,order});
    if (planning && (await page.locator('[name=paidCreditQuantity]').inputValue()!=='50' ||
        await page.locator('[name=action][value=change_next_quantity]').count()!==1)) throw Error('Wrong renewal inputs');
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    if (page.url()!==before.origin+prefix+(planning?path:base) ||
        requests.join()!==(planning?'303,200':'200') || methods.join()!==(planning?'POST,GET':'GET') ||
        !isDeepStrictEqual(initial,{sub,order})) throw Error("Pending subscription changed");
    if (!prefix && (world?.change?.plan.scope.teamId!=='fractalsynapse' || world.change.plan.id!=='change-development-capacity' ||
        world.change.approval || world.change.operation ||
        !isDeepStrictEqual(world.change.plan.changes,['50 paid credits next month · $25.00','Current credits remain available until 2027-01-01.'])))
      throw Error('Unexpected scheduled renewal '+JSON.stringify([page.url(),requests,world?.change?.plan.changes]));
    return {status:'ambiguous destination',path:planning?path:base,requests,methods};
  } else if (action.resumeSubscription) {
    const form=control.locator('xpath=ancestor::form');
    const base='/dashboard/teams/'+action.resumeSubscription+'/development';
    const path='/dashboard/changes/resume-development-renewal';
    if (before.href!==before.origin+prefix+base || await form.locator('[name=action]').inputValue()!=='resume_renewal' ||
        await form.locator('[name=paidCreditQuantity]').inputValue()!=='50' ||
        await form.locator('[name=subscriptionId]').inputValue()!=='development') throw Error('Expected an ending subscription');
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    const cancel=page.getByRole('link',{name:'Cancel',exact:true});
    if (page.url()!==before.origin+prefix+path || methods.join()!=='POST,GET' || requests.join()!=='303,200' ||
        !await page.getByRole('button',{name:'Approve renewal change',exact:true}).isVisible() ||
        !await cancel.isVisible() || await cancel.getAttribute('href')!==base ||
        world?.change?.plan.scope.teamId!==action.resumeSubscription || world.change.plan.id!=='resume-development-renewal' ||
        world.change.approval || world.change.operation || world.commerce.subscriptions[0]?.status!=='ending')
      throw Error('Wrong renewal review '+JSON.stringify([page.url(),requests,await page.locator('h1').allTextContents(),
        await cancel.evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href'))),world?.change?.plan.scope]));
    return {status:'ambiguous destination',path,requests,methods};
  } else if (action.monthlyCredits) {
    const quantity=page.getByRole('spinbutton',{name:'Monthly paid credits',exact:true});
    const checkout=page.getByRole('button',{name:'Continue to Stripe',exact:true});
    const amount=checkout.locator('xpath=ancestor::form').locator('input[name=amount]');
    const next=action.monthlyCredits;
    const prior=before.searchParams.get('quantity');
    const query='?quantity='+next;
    if (!await quantity.isVisible() || await quantity.inputValue()!==(prior??'50') ||
        (prior ? before.search!==(next===50?'?quantity=25':'?quantity=50') || !await checkout.isVisible() ||
          await amount.inputValue()!==String(Number(prior)*50) : await checkout.count()!==0))
      throw Error('Wrong initial credit quote');
    await quantity.fill(String(next));
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    if (requests.join()!=='200' || methods.join()!=='GET' || page.url()!==before.origin+before.pathname+query ||
        await quantity.inputValue()!==String(next) || !await checkout.isVisible() || await amount.inputValue()!==String(next*50))
      throw Error('Incorrect credit quote '+JSON.stringify([page.url(),requests,await quantity.inputValue()]));
    return {status:'ambiguous destination',path:before.pathname.slice(prefix.length)+query,requests,methods};
  } else if (action.launchConsent || action.cancelLaunchGrant) {
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    const allow=page.getByRole('button',{name:'Allow access',exact:true});
    const provider=new URL(page.url());
    if (methods.join()!=='POST,GET' || requests.join()!=='303,200' ||
        (prefix ? provider.href!==before.origin+prefix+'/provider?team=fractalsynapse&step=railway' :
          provider.hostname!=='127.0.0.1' || provider.origin===before.origin || provider.pathname!=='/authorize/fractalsynapse/railway') ||
        !await page.getByRole('heading',{name:'Authorize Railway',exact:true}).isVisible() ||
        !await allow.isVisible() || await allow.getAttribute('name')!=='next' || await allow.getAttribute('value')!=='authorize')
      throw Error('Missing Railway consent '+JSON.stringify([methods,requests,page.url(),await page.locator('h1').allTextContents()]));
    if (action.cancelLaunchGrant) {
      const cancel=page.getByRole('button',{name:'Cancel',exact:true});
      if (await cancel.getAttribute('value')!=='cancel') throw Error('Missing explicit consent cancellation');
      await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),cancel.click({timeout:3000})]);
      if (page.url()!==before.href || requests.join()!=='303,200,303,200' || methods.join()!=='POST,GET,POST,GET' ||
          !await page.getByRole('button',{name:'Connect Railway',exact:true}).isVisible() ||
          await page.locator('input[name=name]').count()) throw Error('Expected grant to remain expired');
      return {status:'ambiguous destination',path:before.pathname.slice(prefix.length),methods,requests,consent:'cancelled'};
    }
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),allow.click({timeout:3000})]);
    const input=page.locator('input[name=name]');
    if (page.url()!==before.href || requests.join()!=='303,200,303,200' || methods.join()!=='POST,GET,POST,GET' ||
        !await input.isVisible() || await input.inputValue()!=='' || await page.locator('select[name=connection]').inputValue()!=='railway')
      throw Error('Missing launch return '+JSON.stringify([methods,requests,page.url()]));
    await input.fill('studio-sandbox');
    await input.blur();
    return {status:'launch authorized',path:before.pathname.slice(prefix.length),methods,requests};
  } else if (action.dnsProbe) {
    const [read]=await Promise.all([
      page.waitForResponse(r=>r.url()===before.href && r.request().method()==='GET' &&
        r.request().resourceType()==='fetch',{timeout:5000}),
      control.click({timeout:3000}),
    ]);
    if (!read.ok()) throw Error('Domain refresh failed '+read.status());
    await page.locator('[data-domain-check] button[aria-disabled=false]').waitFor({state:'visible',timeout:5000});
  } else if (action.observeThrough && (action.control?.name==='Review and connect' || action.control?.name==='Review identity replacement')) {
    if (action.control.name==='Review identity replacement') {
      const choice=page.locator('#replacement-service');
      if (await choice.inputValue() || await choice.locator('option[value=successor]').innerText()!=='Northline Identity 2 · 2.0.0')
        throw Error('Wrong replacement candidate');
      await choice.selectOption('successor');
    }
    // A navigation response can precede the new document's controls. Require
    // the exact submission and the completed review before testing approval.
    const [review]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    const post=review?.request().redirectedFrom();
    if (review?.status()!==200 || review.request().method()!=='GET' || post?.url()!==before.href ||
        post.method()!=='POST' || post.redirectedFrom() || (await post.response())?.status()!==303)
      throw Error('Incorrect service review redirect '+JSON.stringify({requests,methods}));
  } else if (action.label === 'Review refund') {
    // A completed click can precede the new document's approval controls.
    // Observe the actual submission once, including its redirect chain.
    const [review] = await Promise.all([
      page.waitForNavigation({ waitUntil: 'load', timeout: 5000 }),
      control.click({ timeout: 3000 }),
    ]);
    const post = review?.request().redirectedFrom();
    if (review?.url() !== before.origin + prefix + '/dashboard/changes/refund-pf-1048' ||
        review.status() !== 200 || review.request().method() !== 'GET' ||
        post?.url() !== before.href || post.method() !== 'POST' || post.redirectedFrom() ||
        (await post.response())?.status() !== 303)
      throw Error('Unexpected seller refund redirect ' + JSON.stringify({ methods, requests }));
  } else if (action.agentApply) {
    // The approval POST redirects to the same URL. The GET response event
    // alone does not mean the replacement approval document has loaded.
    const [approval]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
    const post=approval?.request().redirectedFrom();
    if (approval?.url()!==before.href || approval.status()!==200 || approval.request().method()!=='GET' ||
        post?.url()!==before.href || post.method()!=='POST' || post.redirectedFrom() || (await post.response())?.status()!==303)
      throw Error('Unexpected human approval redirect '+JSON.stringify([post?.url(),approval?.url(),requests]));
  } else await control.click({timeout:3000});
  if (action.dnsProbe) {
    const ready=action.dnsProbe==='ready';
    const message=ready?'Domain checks updated.':'Checking automatically every 10 seconds.';
    const observed=await page.locator('[data-domain-status]').innerText();
    if (observed!==message) throw Error('Domain status was '+observed+' on '+before.pathname);
    const live=await dns.ariaSnapshot();
    if (!priorDns || !live || live===priorDns || requests.length || before.href!==page.url() ||
        await dns.locator('[data-domain-pending=true]').count()!==Number(!ready) ||
        await control.getAttribute('aria-disabled')!=='false' || !(await clicked.jsonValue()).activated)
      throw Error('DNS check did not produce the expected live result');
    const response=await page.reload({waitUntil:'load',timeout:5000});
    if (response?.status()!==200 || methods.join()!=='GET' || before.href!==page.url() ||
        await dns.ariaSnapshot()!==live) throw Error('DNS evidence did not survive refresh');
    await page.mouse.move(0,0);
    await page.evaluate(async()=>{await document.fonts.ready});
    return {status:'domain observed',requests,methods,path:before.pathname.slice(prefix.length)};
  }
  if (action.inboxEvent) {
    const select=page.getByRole('combobox',{name:'Activity',exact:true});
    if (page.url()!==before.origin+prefix+'/dashboard/notifications?view=unread' ||
        await select.inputValue()!=='' || !world?.notifications.some(n=>!n.read && n.event.type===action.inboxEvent) ||
        !await page.getByText('Field Notes 0.2.3 is available',{exact:true}).isVisible())
      throw Error('Expected the unfiltered unread inbox with a new marketplace release '+page.url());
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),select.selectOption(action.inboxEvent)]);
    if (page.url()!==before.origin+prefix+'/dashboard/notifications?view=unread&event=release_published' ||
        requests.join()!=='200,200' || methods.join()!=='GET,GET' || await select.inputValue()!==action.inboxEvent ||
        !await page.getByText('Field Notes 0.2.3 is available',{exact:true}).isVisible() ||
        await page.getByText('Studio Sandbox launch stopped partway',{exact:true}).count())
      throw Error('Incorrect unread marketplace filter');
  }
  if (action.label==='Review refund') {
    const path='/dashboard/changes/refund-pf-1048';
    if (requests.join()!=='303,200' || methods.join()!=='POST,GET' || page.url()!==before.origin+prefix+path ||
        !await page.getByRole('button',{name:'Approve change',exact:true}).isVisible() ||
        world?.commerce.pending?.id!=='refund-pf-1048' || world.change?.approval || world.change?.operation)
      throw Error('Refund preview was not held for approval');
    return {status:'ambiguous destination',path,requests,methods};
  }
  if (action.agentApply) {
    if (!world || methods.join()!=='POST,GET' || requests.join()!=='303,200')
      throw Error('Expected a human approval only');
    const {agentHandoff}=await import('./agent.ts');
    const operation=await agentHandoff(page,prefix,world,before);
    const failure=await watch(operation,before);
    if (failure) return failure;
    const heading=await page.locator('main h1').innerText();
    const path=operation.slice(prefix.length);
    if (heading!==action.expectedHeading || path!==catalog.screens[action.destination]?.url ||
        methods.join()!=='POST,GET,GET,GET,GET' || requests.join()!=='303,200,200,200,200')
      throw Error('Unexpected agent operation '+JSON.stringify([heading,path,methods,requests]));
    return {status:'ambiguous destination',heading,path,methods,requests};
  } else if (action.observeThrough && (action.control?.name==='Review and connect' || action.control?.name==='Review identity replacement')) {
    const change=world?.change;
    const id=change?.plan.id;
    const binding=world?.services.bindings.find(b=>b.id==='access');
    const swapping=action.control.name==='Review identity replacement';
    const submit=page.getByRole('button',{name:swapping?'Switch identity provider':'Connect service',exact:true});
    if ((!prefix && (world?.scenario!==(swapping?'service-replace':'service-approved') || id!=='service-change-1' || !change ||
        change.plan.action!==(swapping?'replace':'bind') || change.plan.scope.appId!=='product-engineering-workbench' ||
        change.plan.scope.environment!=='staging' || change.plan.scope.teamId!=='product-engineering' ||
        binding?.serviceId!=='identity' || binding.state!==(swapping?'ready':'approved') || change.approval || change.operation)) ||
        methods.join()!=='POST,GET' || requests.join()!=='303,200' ||
        page.url()!==before.origin+prefix+'/dashboard/changes/service-change-1' || !await submit.isVisible() ||
        !(await page.locator('main').innerText()).includes('Northline Identity')) throw Error('Wrong service review');
    const operation=prefix+'/dashboard/operations/service-change-1';
    await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),submit.click({timeout:3000})]);
    if (page.url()!==before.origin+operation || methods.join()!=='POST,GET,POST,GET' || requests.join()!=='303,200,303,200')
      throw Error('Wrong service approval redirect');
    const failure=await watch(operation,before);
    if (failure) return failure;
    if (swapping) {
      const path=before.pathname.slice(prefix.length);
      const back=page.locator('main section').getByRole('link',{name:'Back to team',exact:true});
      if (await back.getAttribute('href')!==path || !await page.locator('.title-status').getByText('Verified',{exact:true}).isVisible())
        throw Error('Missing verified replacement return');
      for(const [link,dest] of [[back,path],[page.getByRole('link',{name:'Manage connection',exact:true}),path+'?binding=access']] as const) {
        const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
        if (response?.status()!==200 || response.request().method()!=='GET' || response.request().redirectedFrom() ||
            page.url()!==before.origin+prefix+dest) throw Error('Wrong verified replacement link '+page.url());
      }
      if (!prefix && (world?.services.bindings.length!==1 || binding?.state!=='ready' || binding.serviceId!=='successor' ||
          binding.contractVersion!=='2.0.0' || binding.credentialPresence?.status!=='set' ||
          !binding.evidence?.some(e=>e.source==='application' && e.result==='verified' && e.freshness==='current')))
        throw Error('Successor missing verified binding');
      return {status:'ambiguous destination',path:path+'?binding=access',methods,requests};
    }
    const back=page.locator('main section').getByRole('link',{name:'Back to Dependencies',exact:true});
    if (await back.getAttribute('href')!==before.pathname.slice(prefix.length)+before.search ||
        !await page.locator('.title-status').getByText('Verified',{exact:true}).isVisible())
      throw Error('Missing verified service return');
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),back.click({timeout:3000})]);
    const saved=world?.services.bindings.find(b=>b.id==='access');
    if (page.url()!==before.href || response?.status()!==200 || (!prefix && (saved?.state!=='ready' ||
        !saved.evidence?.some(e=>e.reference==='Sign-in and callback verified.' && e.result==='verified'))) ||
        !(await page.locator('main').innerText()).includes('Credential verified in Railway · web'))
      throw Error('Unverified identity binding');
    return {status:'binding verified',path:before.pathname.slice(prefix.length)+before.search,methods,requests};
  } else if (action.observeThrough) {
    const worker=before.pathname.startsWith(prefix+'/dashboard/changes/worker-');
    const operation = worker ? prefix+catalog.screens[action.destination]!.url :
      before.pathname.replace('/changes/', '/operations/');
    if (methods.join() !== 'POST,GET' || requests.join() !== '303,200' ||
        new URL(page.url()).pathname !== operation) return {status:'incorrect operation submission',requests,methods};
    const failure=await watch(operation,before);
    if (failure) return failure;
    if (action.label==='Disconnect registry') {
      const change=world?.change, job=change?.operation;
      const main=page.locator('main');
      if (job?.id!=='disconnect-studio-oci-studio' || job.planId!==job.id || job.action!=='disconnect_registry' ||
          job.state!=='succeeded' || job.scope.teamId!=='product-engineering' || change?.approval?.planId!==job.id ||
          change.approval.digest!==change.plan.digest || !job.evidence.some(e=>e.source==='application' &&
            e.result==='verified' && e.reference==='Access to the upstream repository was revoked.') ||
          !await main.getByRole('heading',{name:'Registry disconnection',exact:true}).isVisible() ||
          !(await main.innerText()).includes('Access to the upstream repository was revoked.'))
        throw Error('Missing approved registry revocation evidence');
      return {status:'ambiguous destination',path:operation.slice(prefix.length),requests,methods};
    }
    if (operation===prefix+'/dashboard/operations/refund-pf-1048') {
      const note=decisionScenarios['job-refund-pf-1048'].note;
      const job=world?.change?.operation;
      if (job?.state!=='uncertain' || job.planId!=='refund-pf-1048' || job.scope.teamId!=='fractalsynapse' ||
          job.blockers[0]?.message!==note || !(await page.locator('main').innerText()).includes(note))
        throw Error('Unconfirmed Stripe refund was not held '+JSON.stringify([job?.state,job?.blockers]));
      return {status:'ambiguous destination',path:operation.slice(prefix.length),requests,methods};
    }
    if (operation.startsWith(prefix+'/dashboard/operations/provider-')) {
      const task=operation.split('provider-').at(-1)! as keyof typeof providerTasks;
      const spec=providerTasks[task];
      const change=world?.change;
      const job=change?.operation;
      const connection=world?.access.byTeam.get('product-engineering')?.find(c=>c.id===spec.provider);
      if (task==='bucket' && action.observeThrough==='verifying') {
        if (!change || !job || job.state!=='verifying' || job.id!=='provider-bucket' || job.action!=='verify_bucket' ||
            job.planId!==change.plan.id || change.approval?.digest!==change.plan.digest || change.approval?.planId!==job.planId ||
            job.scope.appId!=='product-engineering-studio-web' || job.scope.installationId!=='studio' ||
            job.scope.teamId!=='product-engineering' || job.scope.environment!=='staging' ||
            connection?.allowedResources?.join()!==spec.resource || connection.evidence?.reference!==spec.resource ||
            job.evidence.some(e=>e.source==='application' && e.result==='verified') ||
            await page.locator('main h1').innerText()!==spec.subject+' · '+spec.resource ||
            !job.evidence.some(e=>e.source==='application' && e.result==='pending' && e.reference===spec.proof) ||
            !(await page.getByRole('listitem').filter({has:page.getByText(spec.proof,{exact:true})}).innerText()).includes('In progress'))
          throw Error('Unexpected R2 verification boundary '+JSON.stringify([job?.state,connection?.evidence,job?.evidence]));
        return {status:'ambiguous destination',path:operation.slice(prefix.length),requests,methods};
      }
      if (!change || !job || job.state!=='succeeded' || job.id!=='provider-'+task ||
          job.action!=='verify_'+task || change.approval?.digest!==change.plan.digest ||
          job.planId!==change.plan.id || change.approval?.planId!==job.planId ||
          job.scope.teamId!=='product-engineering' || job.scope.environment!=='staging' ||
          connection?.allowedResources?.join()!==spec.resource || connection.evidence?.reference!==spec.proof ||
          !connection.usedBy?.some(c=>c.appId===job.scope.appId && c.environment===job.scope.environment) ||
          !job.evidence.some(e=>e.source==='application' && e.result==='verified' && e.reference===spec.proof) ||
          !(await page.locator('main').innerText()).includes(spec.proof))
        throw Error('Failed provider readback '+JSON.stringify([task,job?.state,job?.scope,connection?.evidence,job?.evidence]));
      return {status:'ambiguous destination',path:operation.slice(prefix.length),requests,methods};
    }
    if (worker && !prefix) {
      const change=world?.change;
      const job=change?.operation;
      const scope=job?.scope;
      if (!change || !job || before.pathname!=='/dashboard/changes/'+change.plan.id ||
          job.id!==operation.split('/').pop() || job.planId!==change.plan.id || job.state!=='succeeded' ||
          change.approval?.digest!==change.plan.digest || change.approval.planId!==job.planId ||
          scope?.teamId!=='product-engineering' || scope.appId!=='product-engineering-starter-worker' ||
          scope.environment!=='staging' || !job.evidence.some(e=>e.source==='application' && e.result==='verified'))
        throw Error('Invalid Starter Worker approval or verification evidence');
    }
    if (action.control?.name==='Stop workloads and keep data') {
      const change=world?.change;
      if (change?.plan.id!=='stop-workbench-staging' || change.plan.action!=='stop_keep_data' ||
          change.operation?.state!=='succeeded' || change.environment.state!=='stopped' ||
          change.approval?.digest!==change.plan.digest || !change.operation.evidence.some(e=>
            e.result==='verified' && e.link?.rel==='retained-volume' && e.reference==='PostgreSQL · workbench-staging'))
        throw Error('Missing retained staging storage');
      const back=page.getByRole('link',{name:'Back to Lifecycle',exact:true});
      const target='/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle';
      if (await back.getAttribute('href')!==target) throw Error('Wrong lifecycle return');
      const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),back.click({timeout:3000})]);
      if (response?.status()!==200 || page.url()!==before.origin+prefix+target) throw Error('Did not return to lifecycle');
    }
  }
  if (action.label==='Pay invoice on Stripe') {
    if (page.url()!==before.origin+prefix+'/payments/development' ||
        !await page.getByRole('heading',{name:'Confirm payment',exact:true}).isVisible() ||
        !await page.getByText('Order development · USD 25.00',{exact:true}).isVisible())
      throw Error('Wrong local invoice handoff '+page.url());
    await paymentDocument(page,page.getByRole('button',{name:'Confirm payment',exact:true}));
    if (methods.join()!=='GET,POST,GET' || requests.join()!=='200,303,200' ||
        page.url()!==before.origin+prefix+catalog.screens[action.destination]?.url ||
        !await page.getByText('Invoice paid',{exact:true}).isVisible() ||
        !(await page.locator('main').innerText()).includes('50 paid credits · 150 total'))
      throw Error('Wrong January settlement '+JSON.stringify([page.url(),methods,requests]));
    const reload=await page.reload({waitUntil:'load',timeout:5000});
    if (reload?.status()!==200 || reload.request().redirectedFrom() || reload.request().method()!=='GET' ||
        page.url()!==before.origin+prefix+catalog.screens[action.destination]?.url ||
        !await page.getByText('Invoice paid',{exact:true}).isVisible())
      throw Error('Invoice did not persist');
    if (methods.join()!=='GET,POST,GET,GET' || requests.join()!=='200,303,200,200')
      throw Error('Unexpected payment submission or redirect');
    return {status:'ambiguous destination',path:catalog.screens[action.destination]!.url!,methods,requests};
  }
  if (action.label === 'Continue to Stripe') {
    const handoff = new URL(page.url());
    if (handoff.hostname !== '127.0.0.1' || handoff.protocol !== 'http:' ||
        handoff.pathname !== (prefix ? prefix+'/payments/' : '/pay/')+'development-inv-1042' ||
        !(await page.getByRole('heading',{name:'Confirm payment',exact:true}).isVisible()) ||
        !(await page.getByText('Order development-inv-1042 · USD 25.00',{exact:true}).isVisible()))
      return {status:'wrong checkout handoff'};
    await paymentDocument(page,page.getByRole('button',{name:'Confirm payment',exact:true}));
    const verifying=await page.getByText('Verifying payment',{exact:true}).isVisible();
    const order=await page.getByText('development-inv-1042',{exact:true}).isVisible();
    const receipts=await page.getByText('Receipt',{exact:true}).count();
    if (methods.join() !== 'POST,GET,POST,GET' || requests.join() !== '303,200,303,200' ||
        !verifying || !order || receipts)
      return {status:'incorrect payment return',methods:[...methods],requests:[...requests],verifying,order,receipts};
  }
  if (summary) {
    await page.waitForURL(url => url.pathname===before.pathname &&
      (expanding ? url.searchParams.get('verification')==='1' : !url.searchParams.has('verification')), {timeout:3000});
    const pin = evidence.locator('.release-pin dd code').first();
    const id = before.pathname.split('/').at(-1)!;
    const digest = 'sha256:' + createHash('sha256').update('design-fixture:' + id).digest('hex');
    if (!(await clicked.jsonValue()).activated || (await pin.isVisible()) !== expanding ||
        (await pin.textContent())!==digest || (await evidence.evaluate(el=>el.hasAttribute('open')))!==expanding)
      return {status:'incorrect release evidence'};
  }
  await page.waitForLoadState('load', { timeout: 5000 });
  await page
    .locator('astro-island[client="load"][ssr]')
    .first()
    .waitFor({ state: 'detached', timeout: 5000 });
  if (action.enrollmentStep) {
    const expected=catalog.screens[action.destination]!;
    const team=before.pathname.split('/teams/')[1]?.split('/')[0];
    const step=new URL(expected.url!,before.origin).searchParams.get('step');
    if (!world || !team || !step || !world.teams.some(t=>t.slug===team && t.role==='owner') ||
        before.search!=='?step='+action.enrollmentStep || methods.join()!=='POST,GET' ||
        requests.join()!=='303,200' || page.url()!==before.origin+prefix+expected.url ||
        !await page.getByRole('heading',{name:(await import('../../../fixtures/scenarios/ssh.ts')).stages[step]![0],exact:true}).isVisible())
      throw Error('Wrong enrollment continuation for '+action.enrollmentStep);
  }
  if (archives) {
    const binding=world!.services.bindings.filter(b=>b.serviceId==='archives');
    const check=page.getByRole('link',{name:'Check Archives approval',exact:true});
    const target='/dashboard/teams/product-engineering/apps/research-library/environments/production/dependencies?binding=archives';
    if (page.url()!==before.href || methods.join()!=='POST' || requests.join()!=='200' ||
        binding.length!==1 || binding[0]!.state!=='requested' || binding[0]!.id!=='archives' ||
        binding[0]!.consumer.teamId!=='product-engineering' || binding[0]!.consumer.appId!=='product-engineering-research-library' ||
        binding[0]!.consumer.environment!=='production' || binding[0]!.contractVersion!=='1.0.0' ||
        !(await page.locator('main').innerText()).includes('Wait for the service owner to approve access') ||
        !await check.isVisible() || await check.getAttribute('href')!==target)
      throw Error('Incorrect pending Archives binding '+JSON.stringify([methods,requests,binding]));
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),check.click({timeout:3000})]);
    if (response?.status()!==200 || methods.join()!=='POST,GET' || requests.join()!=='200,200' ||
        page.url()!==before.origin+prefix+target || !(await page.locator('main').innerText()).includes('Archives') ||
        binding[0]!.state!=='requested') throw Error('Missing Archives approval status');
  }
  const after = new URL(page.url());
  if (after.origin !== before.origin || !after.pathname.startsWith(prefix + '/'))
    return { status: 'left session' };
  const path = after.pathname.slice(prefix.length) + after.search;
  if (action.destination==='workbench-staging-restored-lifecycle') {
    const change=world?.change;
    const links=await page.locator('.lifecycle-records a').evaluateAll(items=>items.map(item=>(item as HTMLAnchorElement).href));
    if (change?.operation?.state!=='succeeded' || change.operation.action!=='restore' ||
        change.environment.applied?.releaseId!=='0.3.8' || change.environment.applied.digest!=='sha256:'+'8'.repeat(64) ||
        before.pathname!==prefix+'/dashboard/operations/restore-previous-workbench-staging' ||
        path!==catalog.screens[action.destination]?.url || methods.join()!=='GET' || requests.join()!=='200' ||
        !isDeepStrictEqual(links,['latest','previous'].map(id=>after.origin+path+'?point='+id)))
      throw Error('Unexpected restored release or backup inventory '+JSON.stringify([!!prefix,change?.operation?.state,
        change?.environment.applied?.releaseId,methods,requests,links.map(link=>new URL(link).search)]));
    return {status:'ambiguous destination',path,methods,requests};
  }
  if (action.destination==='dashboard-operations-checkpoint-workbench-staging-a044b5a1') {
    if (path!==catalog.screens[action.destination]?.url || before.search!=='?checkpoint=1' ||
        methods.join()!=='POST,GET' || requests.join()!=='303,200' ||
        !await page.locator('[data-operation-progress]').isVisible() ||
        await page.getByRole('link',{name:'View restore point'}).count())
      throw Error('Incorrect checkpoint request '+JSON.stringify([methods,requests,path]));
    return {status:'ambiguous destination',path,requests,methods};
  }
  if (proposalTeam) {
    const members=world?.members.get('harbor-studio');
    if (methods.join()!=='POST,GET' || requests.join()!=='303,200' || path!=='/proposals/guided-custom-domains' ||
        path!==catalog.screens[action.destination]?.url || !prefix && (world?.teams.length!==1 ||
        world.teams[0]?.slug!=='harbor-studio' || world.priorities.allocations.size || members?.length!==1 || members[0]?.role!=='owner' ||
        members[0].id!==world.session.subjectId)) throw Error('Incorrect new team or proposal continuation');
    return {status:'ambiguous destination',path,requests,methods};
  }
  if (reservation) {
    if (before.href!==after.href || requests.join()!=='200' || methods.join()!=='POST' ||
        await page.locator('main form').count() ||
        !await page.getByText('Credit review complete. Return to the feedback panel to continue.',{exact:true}).isVisible())
      throw Error('Missing credit confirmation');
    return {status:'reservation confirmed',path,requests,methods};
  }
  if (action.destination==='dashboard-teams-fractalsynapse-connections-registry-rotate-key-98ed15fc') {
    const review=page.locator('#create-key[data-open]');
    const heading=review.getByRole('heading',{name:'Review access key rotation',exact:true});
    if (world?.scenario!=='access-included' || path!=='/dashboard/teams/product-engineering/connections/registry?rotate=build-key' ||
        path!==catalog.screens[action.destination]?.url || after.hash!=='#create-key' ||
        methods.join()!=='GET' || requests.join()!=='200' || !await heading.isVisible() ||
        !await review.getByRole('button',{name:'Create replacement key',exact:true}).isEnabled() ||
        !(await review.innerText()).includes('workbench/web · Pull only'))
      throw Error('Unexpected key scope '+JSON.stringify([path,after.hash,requests]));
    await settleLayout(page);
    if (!await heading.evaluate(el=>el.getBoundingClientRect().top>=0 && el.getBoundingClientRect().bottom<=innerHeight))
      throw Error('Rotation review outside viewport');
    return {status:'ambiguous destination',path,requests,methods,arrivalAnchor:after.hash};
  }
  if (optionalSecret) {
    const saved=name==='Save secret';
    const anchor=page.locator('#environment-secrets');
    if ((!saved && name!=='Cancel') || path!==catalog.screens[action.destination]?.url ||
        after.hash!=='#environment-secrets' || methods.join()!==(saved?'POST,GET':'GET') ||
        requests.join()!==(saved?'303,200':'200') || !await anchor.isVisible() ||
        !await page.getByRole('link',{name:(saved?'Replace':'Set')+' EXCHANGE_SECRET',exact:true}).isVisible() ||
        await page.getByText('Secret presence verified.',{exact:true}).isVisible()!==saved ||
        await page.locator('textarea.secret-entry').count() || (await page.content()).includes('example-app-secret'))
      throw Error('Incorrect optional secret result '+JSON.stringify([path,after.hash,methods,requests]));
    // Prove the anchored arrival, then inspect the entire page from its indexed origin.
    await settleLayout(page);
    if (!await anchor.evaluate(el=>el.getBoundingClientRect().top>=0 && el.getBoundingClientRect().bottom<=innerHeight))
      throw Error('Secrets heading outside viewport');
    return {status:'ambiguous destination',path,requests,methods,arrivalAnchor:after.hash};
  }
  if (catalog.screens[action.destination]?.scenario==='app-invite') {
    const form=page.locator('form[method=post]').filter({has:page.getByRole('heading',{name:'Invite app user',exact:true})});
    const email=form.getByRole('textbox',{name:'Email address (required)',exact:true});
    const role=form.getByRole('combobox',{name:'App role (required)',exact:true});
    if (world?.scenario!=='app-access' ||
        path!=='/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration?view=app-access&invite' ||
        path+'=1'!==catalog.screens[action.destination]?.url || requests.join()!=='200' || methods.join()!=='GET' ||
        !await form.isVisible() || await email.inputValue() || await role.inputValue())
      throw Error('Expected an empty Workbench Staging invitation');
    await email.fill('guest@studio.example');
    await role.selectOption('member');
    await email.blur();
    await role.blur();
    if (await email.inputValue()!=='guest@studio.example' || await role.inputValue()!=='member' ||
        !await form.getByRole('button',{name:'Send invitation',exact:true}).isEnabled())
      throw Error('Invitation draft missing');
    return {status:'ambiguous destination',path,requests,methods};
  }
  if (blockedPlacement(action.destination)) {
    if (world?.installation.role!=='hub' || path!==catalog.screens[action.destination]?.url ||
        requests.join()!=='200' || methods.join()!=='GET' ||
        await page.locator('main form[method=post]').count()) throw Error('Incorrect hub placement');
    const name=blockedPlacement(action.destination)!;
    const packages=name==='Northline DNS'?['@northline/dns@0.9.2']:
      ['1.4.0','1.3.0','1.2.0'].map(v=>'@platfolio/'+name.toLowerCase()+'@'+v);
    const rows=page.locator('main section').filter({has:page.getByRole('heading',{name,exact:true})}).locator('ul.workspace-list > li');
    if (await rows.count()!==packages.length) throw Error('Unexpected release count on '+name);
    for (const [i,pkg] of packages.entries()) {
      for (const text of [pkg,'Spokes only','Unavailable on the hub']) {
        if (!await rows.nth(i).getByText(text,{exact:true}).isVisible()) throw Error('Missing placement evidence '+pkg);
      }
    }
    return {status:'ambiguous destination',path,methods,requests};
  }
  if (action.integrationBrowse) {
    if (path!==catalog.screens[action.destination]?.url || methods.join()!=='GET' || requests.join()!=='200')
      throw Error('Incorrect integration navigation');
    const step=action.integrationBrowse;
    if (step.endsWith('-selection')) {
      if (await page.locator('article.integration-card').count()!==(step==='hub-selection'?2:4))
        throw Error('Incorrect catalog availability');
    } else {
      if (!await page.getByText('@platfolio/github@1.3.0',{exact:true}).isVisible() ||
          !await page.getByRole('heading',{name:'GitHub',exact:true}).isVisible() ||
          await page.getByRole('link',{name:'Choose destination',exact:true}).count())
        throw Error('Incorrect public GitHub listing');
    }
    return {status:'ambiguous destination',path,methods,requests};
  }
  if (action.integrationReview) {
    if (path!==catalog.screens[action.destination]?.url || methods.join()!=='GET' || requests.join()!=='200')
      throw Error('Wrong review navigation');
    const step=action.integrationReview;
    if (step==='reason' || step==='scope' || step==='withdrawal' || step==='challenge') {
      const version=step==='challenge'?'1.0.2':step==='withdrawal'?'1.0.3':'1.0.6';
      const digest='sha256:'+createHash('sha256').update('@northline/zone-tools'+version).digest('hex');
      const evidence=page.locator('main [aria-labelledby=integration-submission]');
      if (await page.locator('#integration-submission').innerText()!=='@northline/zone-tools@'+version ||
          !await evidence.getByText(digest,{exact:true}).isVisible()) throw Error('Wrong integration evidence');
      if (step==='challenge') {
        if (await evidence.locator('form').count() || !await evidence.getByText('Verification pending',{exact:true}).isVisible())
          throw Error('Unverified submission must be blocked');
      } else {
        const reason=page.locator('main textarea[name=reason]');
        if (await reason.inputValue()!=='' ||
            await page.locator('input[name=expectedStatus]').inputValue()!==(step==='withdrawal'?'published':'in_review') ||
            await page.locator('input[name=expectedDigest]').inputValue()!==digest)
          throw Error('Wrong artifact for decision');
        if (step!=='scope') {
          await reason.fill('The release matches the declared capabilities and verified digest.');
          await reason.blur();
        }
      }
    } else {
      const records=page.locator('main .integration-submissions > li');
      if (await records.count()!==7 || !(await records.filter({hasText:'@platfolio/github@1.0.4'}).getByText('Published',{exact:true}).isVisible()))
        throw Error('Missing synchronized decision history');
    }
    return {status:'ambiguous destination',path,methods,requests};
  }
  if (action.providerGrant) {
    const task=action.providerGrant;
    const pending=catalog.screens[action.destination]?.state==='authorize';
    const spec=providerTasks[task];
    const connection=world?.access.byTeam.get('product-engineering')?.find(c=>c.id===spec.provider);
    if (!grantSubmitted || requests.join()!=='303,200' || methods.join()!=='POST,GET' ||
        path!==catalog.screens[action.destination]?.url || world?.providerPhase!==(pending?'authorize':'review') ||
        connection?.status!==(pending?'pending':'verified') || connection.allowedResources?.join()!==(pending?'':spec.resource) ||
        world.change?.plan.id!=='provider-'+task || world.change.approval || world.change.operation ||
        (pending ? !await page.getByRole('status').filter({hasText:spec.changes[1]}).isVisible() :
          !await page.getByRole('button',{name:spec.submit,exact:true}).isVisible()))
      throw Error('Incorrect provider confirmation '+JSON.stringify([grantSubmitted,requests,methods,path,world?.providerPhase]));
  }
  if (action.previousDestination && action.destination==='keycloak-sign-in') {
    const restart=name==='Resume sign-in' && !prefix;
    if (path!=='/sign-in' || after.hash || requests.join()!==(restart?'303,200':'200') ||
        methods.join()!==(restart?'GET,GET':'GET') ||
        !(await page.getByRole('heading',{name:'Sign in to Platfolio',exact:true}).isVisible()) ||
        !(await page.getByRole('link',{name:'Forgot password?',exact:true}).isVisible()) ||
        !(await page.getByRole('link',{name:'Create an account',exact:true}).isVisible()))
      return {status:'wrong issuer restart',path,methods,requests};
  }
  if (action.revokeMembership) {
    const main=page.locator('main');
    if (!world || world.teams.some(t=>t.slug===action.revokeMembership) || path!=='/dashboard/teams/'+action.revokeMembership ||
        methods.join()!=='GET' || requests.join()!=='404' || await page.locator('[data-preview-error]').count() ||
        !await main.getByRole('heading',{name:'Page unavailable',exact:true}).isVisible() ||
        !await main.getByText('404',{exact:true}).isVisible() ||
        !await main.getByRole('link',{name:'Go to homepage',exact:true}).isVisible() ||
        (await main.innerText()).includes('Design Studio'))
      return {status:'wrong revoked team response',path,requests,methods};
    return {status:'ambiguous destination',path,requests,methods};
  }
  if (action.backupReturn || action.control?.capturedAt) {
    const review=action.control?.capturedAt;
    const recovery='/dashboard/administration/recovery';
    if (world?.installation.role!=='spoke' || world.installation.id!=='studio' ||
        before.pathname!==prefix+(review?recovery:'/dashboard/account') || before.search ||
        path!==recovery+(review?'?point=latest':'') || requests.join()!=='200' || methods.join()!=='GET' ||
        after.hash || await page.locator('header details.account-menu[open]').count())
      throw Error('Unexpected recovery return '+JSON.stringify({path,requests,methods}));
    const {mode,backup,points}=world.admin;
    if (review) {
      const point=points.find(p=>p.id==='latest');
      if (mode!==(action.label==='Review the latest point after policy verification'?'saved':'inventory') || point?.scope.installationId!==world.installation.id || point.capturedAt!==review ||
          point.status!=='verified' || !isDeepStrictEqual(point.dataScopes,backup.coverage) ||
          !point.evidence?.some(row=>row.reference===backup.policy?.storageConnectionId &&
            row.result==='verified' && row.link?.rel==='owner-recovery-runner') ||
          !await page.locator('main time[datetime="'+review+'"]').first().isVisible() ||
          !await page.getByText('Verified copy',{exact:true}).isVisible())
        throw Error('Incorrect retained point');
    } else {
      if (backup.policy?.enabled!==(mode!=='empty') || points.length!==(mode==='empty'?0:2) ||
          (mode==='overdue' && (backup.lastVerifiedAt!=='2026-12-22T14:00:00Z' || !backup.gaps.length)) ||
          (mode==='saved' && (backup.policy.storageConnectionId!=='studio-recovery' ||
            (await page.locator('[data-region=outcome]').innerText()).trim()!=='Backup policy saved. Storage verified on studio-recovery.')))
        throw Error('Recovery policy was lost on navigation');
    }
    return {status:'ambiguous destination',path,methods,requests};
  }
  if (action.acquisition) {
    if (path!==catalog.screens[action.destination]!.url || after.hash || requests.join()!=='200' ||
        methods.join()!=='GET' || !world || world.installation.role!=='spoke' ||
        !world.teams.some(team=>team.id==='product-engineering' && team.role==='owner'))
      throw Error('Wrong acquisition scope');
    const {receipts,retained,mode,coverage}=world.editions;
    const library=action.acquisition==='library';
    const latest=library || action.acquisition==='private';
    const id=latest?'field-023':'field-021';
    const item=receipts.find(row=>row.id===id);
    const copy=retained.get(id);
    const record=coverage.get('product-engineering');
    const release=latest?'0.2.3':'0.2.1';
    const ids=receipts.map(row=>row.id);
    if (!record || !item || !copy || item.teamId!=='product-engineering' || item.releaseId!==release ||
        item.platformTitle!=='Field Notes' || item.version!==release || copy.receiptId!==item.id ||
        copy.releaseId!==release || record.state!==(mode==='ended'?'expired':'active') ||
        !record.coveredReleaseIds?.includes(release) ||
        !isDeepStrictEqual(ids,[...(latest?['field-023']:['covered','update','pins'].includes(mode)?['field-022']:[]),
          'field-021','identity-130','workbench-040'])) throw Error('Changed receipt inventory');
    if (library) {
      for (const receipt of receipts) {
        const link=page.getByRole('link',{name:receipt.platformTitle+' '+receipt.version,exact:true});
        if (await link.count()!==1 || await link.getAttribute('href')!==path+'/'+receipt.id)
          throw Error('Lost receipt '+receipt.id);
      }
    } else {
      const status=page.locator('main .receipt-readiness');
      if (await status.getAttribute('data-ready')!==String(!latest) ||
          copy.status!==(latest?'upstream_only':'verified_offline') ||
          (!latest && (!copy.pin || copy.pin.digest!==item.pin.digest ||
            !await status.getByText('Ready to deploy',{exact:true}).isVisible())) ||
          await page.getByRole('link',{name:'Configure deployment',exact:true}).getAttribute('href')!==
            '/dashboard/teams/product-engineering/apps/new?receipt='+id)
        throw Error('Incorrect readiness for '+id+' '+await status.getAttribute('data-ready'));
    }
    return {status:'ambiguous destination',path,requests,methods};
  }
  if (action.accountStep) {
    const step=action.accountStep;
    const offline=step==='offline';
    const reset=step==='reset';
    const expected=catalog.screens[action.destination]!.url!;
    const expectedPath=offline?expected.split('?')[0]:expected;
    if (path!==expectedPath || after.hash || await page.locator('[data-preview-error]').count() ||
        world?.installation.role!==(['password','reset'].includes(step)?'hub':'spoke') ||
        requests.join()!==(offline?'503':reset?'303,200':'200') ||
        methods.join()!==(offline?'POST':reset?'POST,GET':'GET'))
      throw Error('Wrong account outcome '+JSON.stringify({path,methods,requests}));
    if (offline && (world.account.resetSent || world.account.relay ||
        !await page.getByRole('alert').filter({hasText:'Email delivery is unavailable'}).isVisible()))
      throw Error('Outage did not prevent the reset');
    if (reset && ((!prefix && !world.account.resetSent) ||
        !await page.getByText('Check your email for a password reset link.',{exact:true}).isVisible()))
      throw Error('Reset not sent');
    if (step==='password' && (world.session.verifiedPrimaryEmail || await page.getByRole('button',{name:'Send reset link'}).count()))
      throw Error('Unverified address can request reset');
    return {status:'ambiguous destination',path,requests,methods};
  }
  if (action.teamEvent==='invite-recalled') {
    if (path!=='/dashboard/invitations?invitationId=missing' || after.hash || requests.join()!=='404' ||
        methods.join()!=='GET' || world?.installation.role!=='hub' || world.invitations.some(i=>i.id==='missing') ||
        await page.locator('[data-preview-error],main form').count() ||
        !await page.getByRole('heading',{level:1,name:'Invitations',exact:true}).isVisible() ||
        !await page.getByText('This invitation is unavailable for your verified email address.',{exact:true}).isVisible())
      throw Error('Recalled invitation did not fail closed');
    return {status:'ambiguous destination',path,requests,methods};
  }
  if (requests.some((n) => n >= 400) || (await page.locator('[data-preview-error]').count()))
    return { status: 'error destination', requests };
  if (path === '/docs/launch-private') await launchGuideReady(page);
  const h = page.locator('main h1, #kc-page-title').first();
  if (!(await h.isVisible())) return { status: 'missing destination heading' };
  const heading = (await h.innerText()).trim();
  if (action.observeThrough==='waiting') {
    const change=world?.change;
    const starter=action.control?.name==='Approve and create project';
    const id=starter?'prepare-studio-web-review-ci':'publish-field-notes-020';
    if (path!=='/dashboard/operations/'+id || path!==catalog.screens[action.destination]?.url ||
        change?.plan.id!==id || change.plan.action!==(starter?'prepare_starter':'publish_release') ||
        change.operation?.state!=='waiting' || change.approval?.digest!==change.plan.digest ||
        methods.join()!=='POST,GET,GET' || requests.join()!=='303,200,200')
      throw Error('Unexpected handoff '+JSON.stringify([path,heading,methods,requests]));
    return {status:'ambiguous destination',path,heading,methods,requests};
  }
  if (action.removalScope) {
    const workspace=action.removalScope==='workspace';
    if (heading!==action.expectedHeading || path!==catalog.screens[action.destination]?.url ||
        requests.join()!==(workspace?'303,200,200':'303,200,200,200,200') ||
        methods.join()!==(workspace?'POST,GET,GET':'POST,GET,GET,GET,GET'))
      throw Error('Wrong removal result '+JSON.stringify([heading,path,methods,requests]));
    if (!prefix) removalResult(world,action.removalScope);
    return {status:'ambiguous destination',path,heading,methods,requests};
  }
  if (action.privateLogin) {
    const issue=world?await privateDashboard(page,world):'missing installation';
    if (issue || after.hash || path!=='/dashboard' || heading!=='Your workspaces' ||
        methods.join()!=='GET' || requests.join()!=='200') throw Error('Wrong private dashboard '+JSON.stringify({issue,heading,path}));
    return {status:'ambiguous destination',path,heading,requests,methods,privateLogin:action.privateLogin};
  }
  if (action.label==='Private spoke sign-in') {
    if (path!=='/sign-in?step=private' || path!==catalog.screens[action.destination]?.url ||
        methods.join()!=='GET,GET' || requests.join()!=='303,200' ||
        !await page.locator('#kc-form-login #kc-login').isVisible() ||
        await page.locator('#kc-register,#social-github,#platfolio-hub-link:visible').count())
      throw Error('Expected private sign-in after unavailable mail '+JSON.stringify({path,methods,requests}));
    return {status:'ambiguous destination',path,heading,requests,methods};
  }
  if (action.identityForm) {
    const count=action.identityForm==='recovery'?2:1;
    if (methods.length!==count || requests.length!==count || requests.some(n=>n!==200) ||
        methods.some(m=>m!=='GET') || path!==catalog.screens[action.destination]?.url || after.hash ||
        !await page.locator('#kc-page-title').isVisible()) throw Error('Wrong issuer result '+path);
    return {status:'ambiguous destination',path,heading,methods,requests};
  }
  if (action.integrationOwner) {
    const provider=before.pathname.slice(prefix.length).split('/')[2];
    const hub=provider==='github'||provider==='railway';
    const team=hub?'fractalsynapse':'product-engineering';
    const row=page.locator('main .workspace-list li');
    const review=row.getByRole('link',{name:'Review enable',exact:true});
    const href='/dashboard/teams/'+team+'/marketplace?view=integrations&integration='+provider;
    if (path!=='/integrations/'+provider+'?choose=1' || before.search || after.hash ||
        methods.join()!=='GET' || requests.join()!=='200' || await row.count()!==1 ||
        !await row.getByText(hub?'Fractal Synapse':'Product Engineering',{exact:true}).isVisible() ||
        !await row.getByText((hub?'Platfolio Hub':'Fractal Studio')+' · Owner',{exact:true}).isVisible() ||
        !await review.isVisible() || await review.getAttribute('href')!==href)
      return {status:'wrong integration owner destination',path,requests};
  }
  if (action.observeThrough && path==='/dashboard/operations/managed-renew') {
    const failed=action.observeThrough==='failed';
    const retry=action.control?.name==='Retry cold redeploy';
    const job=world?.change?.operation;
    const button=page.getByRole('button',{name:'Retry cold redeploy',exact:true});
    if (heading!==action.expectedHeading || path!==catalog.screens[action.destination]?.url ||
        requests.join()!==(retry?'303,200,200':'303,200,200,200,200') ||
        methods.join()!==(retry?'POST,GET,GET':'POST,GET,GET,GET,GET') ||
        await button.isVisible()!==failed || (!prefix && (job?.state!==(failed?'failed':'succeeded') ||
          job.planId!=='managed-renew' || job.retryable!==failed ||
          !job.evidence.some(e=>e.source==='application' && e.result===(failed?'failed':'verified')))))
      throw Error('Incorrect renewal result '+JSON.stringify({heading,requests,methods,state:job?.state}));
    return {status:retry?'renewal recovered':'ambiguous destination',path,heading,requests,methods};
  }
  if (action.starterImport) {
    const prepare=action.starterImport==='prepare';
    const app=world?.apps.find(a=>a.id==='product-engineering-starter-web');
    const source=app && world?.appRecords.sources.get(app.id);
    if (path!==catalog.screens[action.destination]?.url || after.hash ||
        requests.join()!==(prepare?'303,200':'200') || methods.join()!==(prepare?'POST,GET':'GET') ||
        world?.scenario!=='managed' || app?.teamId!=='product-engineering' || app.displayName!=='Starter Web' ||
        app.kind!=='starter_template' || app.environments.length || app.state!=='ready' ||
        source?.kind!=='starter' || source.connectionId!=='github' || source.releaseId!=='0.1.0' ||
        source.repository!=='platfolio-fixtures/research-web' || source.createRepository ||
        world.change || world.deployments.environments.get(app.id)?.length!==0)
      throw Error('Incorrect starter draft '+JSON.stringify({path,heading,requests,methods,app,source}));
    if (prepare ? heading!=='App and target' || !await page.getByText('Staging and Production',{exact:true}).isVisible() ||
          !await page.getByRole('heading',{name:'Starter Web',exact:true}).isVisible() ||
          !await page.getByRole('button',{name:'Choose hosting',exact:true}).isVisible()
        : heading!=='Start a project' || !await page.getByRole('button',{name:'Review starter import'}).isVisible())
      throw Error('Incorrect starter form');
    return {status:'ambiguous destination',path,heading,methods,requests};
  }
  if (action.privateTeam) {
    const accept=action.privateTeam==='accept';
    if (path!==catalog.screens[action.destination]?.url || after.hash || world?.installation.role!=='spoke' ||
        requests.join()!==(accept?'303,200':'200') || methods.join()!==(accept?'POST,GET':'GET'))
      throw Error('Wrong private team destination '+JSON.stringify({path,requests,methods}));
    if (accept && !prefix && (!world.teams.some(x=>x.id==='fractalsynapse' && x.role==='member') ||
        world.invitations.find(i=>i.id==='welcome')?.status!=='accepted'))
      throw Error('Invitation did not create a membership');
    return {status:'ambiguous destination',path,heading,requests,methods};
  }
  if (action.teamEvent || action.reviewOwner || action.control?.record==='invitation') {
    if (path!==catalog.screens[action.destination]?.url || after.hash || requests.join()!=='200' ||
        methods.join()!=='GET' || world?.installation.role!=='hub') throw Error('Wrong team return '+path);
    if (action.teamEvent==='invite-expired' && (await page.getByRole('button',{name:'Accept invitation'}).count() ||
        !await page.getByText('Invitation expired',{exact:true}).isVisible())) throw Error('Stale invitation is actionable');
    const role=page.locator('main select[name=role]');
    if (action.reviewOwner) {
      const {follow:prepare}=await import('./reach.ts');
      if (await role.count()!==1 || await role.inputValue()!=='member' ||
          await page.locator('main input[name=member]').inputValue()!=='sam') throw Error('Wrong role editor');
      await prepare(page,catalog.screens[action.destination]!,[],async()=>{throw Error('Unexpected role write')});
      if (await role.inputValue()!=='owner' || methods.join()!=='GET' ||
          world.members.get('fractalsynapse')?.find(m=>m.id==='sam')?.role!=='member')
        throw Error('Role draft was not local');
    } else if (action.teamEvent==='ownership-transferred' &&
        (await role.count() || await page.getByRole('link',{name:'Manage invitations'}).count()))
      throw Error('Members cannot edit roles or manage invitations');
    return {status:'ambiguous destination',path,heading,requests,methods};
  }
  if (action.label==='Inspect the included registry through Connections') {
    if (methods.join()!=='GET' || requests.join()!=='200' || path!==catalog.screens[action.destination]?.url ||
        after.hash || !await page.getByRole('link',{name:'Review rotation',exact:true}).isVisible())
      throw Error('Wrong registry or missing active key');
    return {status:'ambiguous destination',path,heading,requests,methods};
  }
  if (action.destination==='managed-app-hosting-repair') {
    const field=page.locator('form[aria-label="Railway workspace token"] input[type=password]');
    if (methods.join()!=='GET' || requests.join()!=='200' || path!==catalog.screens[action.destination]?.url ||
        after.hash || await field.count()!==1 || await field.inputValue()!=='')
      throw Error('Incorrect Railway repair page '+JSON.stringify({path,heading,requests,methods}));
    const {follow:prepare}=await import('./reach.ts');
    await prepare(page,catalog.screens[action.destination]!,[],async()=>{throw Error('Unexpected token submission')});
    if (await field.inputValue()!=='example-only-workspace' || page.url()!==after.href || methods.join()!=='GET')
      throw Error('Incorrect synthetic replacement input');
    return {status:'ambiguous destination',path,heading,requests,methods};
  }
  if (action.label==='Start from the Starter Web receipt') {
    if (methods.join()!=='GET' || requests.join()!=='200' || path!==catalog.screens[action.destination]?.url ||
        after.hash || heading!=='Start a project') throw Error('Incorrect starter release or import form');
    return {status:'ambiguous destination',path,heading,requests,methods};
  }
  if (action.serviceEvent) {
    if (methods.join()!=='GET' || requests.join()!=='200' || path!==catalog.screens[action.destination]?.url ||
        world?.scenario!=='managed' || heading!==(action.serviceEvent==='identity-renamed'?'Configuration':path.endsWith('target')?'App and target':'Workspace services') ||
        (action.serviceEvent==='alternative-connected' &&
           !world.services.bindings.some(b=>b.serviceId==='archives' && b.state==='requested')))
      throw Error('Wrong managed service return '+JSON.stringify({heading,path,methods,requests}));
    return {status:before.href===after.href?'service refreshed':'ambiguous destination',path,heading,requests,methods};
  }
  if (action.destination==='dashboard-teams-product-engineering-apps-studio-web-environments-staging-configuration-label-verified-34d286f7' && action.previousDestination) {
    const record=world?.appRecords.settings.get('product-engineering-studio-web/staging');
    if (world?.scenario!=='app-changed' || world.installation.role!=='spoke' ||
        record?.scope.teamId!=='product-engineering' || record.scope.appId!=='product-engineering-studio-web' ||
        record.scope.environment!=='staging' ||
        record.config.nonsecretValues.find(v=>v.name==='UI_BRAND')?.value!=='Studio Field Log' ||
        before.pathname!==after.pathname || before.search || after.search!=='?view=app-settings' ||
        path!==catalog.screens[action.destination]?.url || methods.join()!=='GET' || requests.join()!=='200' ||
        !await page.locator('main dt').filter({hasText:/^Saved public header label$/}).locator('+ dd')
          .filter({hasText:/^Studio Field Log$/}).isVisible())
      throw Error('Saved Studio Web label was not retained');
    return {status:'ambiguous destination',path,methods,requests};
  }
  if (action.configurationApp) {
    const slug=action.configurationApp;
    const env=slug==='shared-identity'?'production':'staging';
    const app='product-engineering-'+slug;
    const route='/dashboard/teams/product-engineering/apps/'+slug+'/environments/'+env+'/configuration';
    const record=world?.appRecords.settings.get(app+'/'+env);
    const brand=record?.config.nonsecretValues.find(v=>v.name==='UI_BRAND')?.value;
    const key=record?.config.secrets.find(v=>v.name==='SESSION_KEY');
    const mode=world?.appRecords.mode;
    const presence=mode==='set-secret'?'missing':mode==='unknown-secret'?'unverifiable':'set';
    const values=page.locator('main .config-values');
    const variable=values.locator('li').filter({has:page.getByText('UI_BRAND',{exact:true})});
    const secret=values.locator('li').filter({has:page.getByText('SESSION_KEY',{exact:true})});
    if (path!==route || path!==catalog.screens[action.destination]?.url || before.href===after.href ||
        methods.join()!=='GET' || requests.join()!=='200' || heading!=='Configuration' ||
        world?.installation.role!=='spoke' || record?.scope.appId!==app || record.scope.teamId!=='product-engineering' ||
        record.scope.environment!==env || !brand || key?.status!==presence ||
        ((mode==='saved-variable'||mode==='label') && brand!=='Studio Field Log') ||
        !await variable.getByText(brand,{exact:true}).isVisible() ||
        !await secret.locator('.config-state[data-state="'+presence+'"]').isVisible())
      throw Error('Configuration scope, saved variable or secret status changed '+JSON.stringify({slug,env,mode,path,methods,requests,presence,actual:key?.status}));
    // Even an otherwise unique URL must match its complete approved state.
    return {status:'ambiguous destination',path,heading,methods,requests};
  }
  if (action.localJourney==='administration') {
    if (before.pathname!==prefix+'/dashboard/account' || path!=='/dashboard/administration' || after.hash ||
        methods.join()!=='GET' || requests.join()!=='200' || heading!=='Administration' ||
        await page.locator('header details.account-menu[open]').count())
      throw Error('Unexpected administration return');
    return {status:'administration returned',heading,methods,requests,path};
  }
  if (action.localJourney==='connected' && (before.pathname!==prefix+'/dashboard/setup' ||
      world?.owner?.setup.marketplace!=='connected' || world.owner.setup.required ||
      world.owner.setup.registry!=='ready' || world.owner.setup.currentStep!=='ready'))
    throw Error('Enrollment changed on navigation');
  if (action.publisherEvent==='checkout-paused') {
    if (before.pathname!==prefix+'/marketplace/field-notes' || path!==catalog.screens[action.destination]?.url ||
        methods.join()!=='GET' || requests.join()!=='200' || !world?.commerce.checkoutPaused ||
        !await page.getByText('Checkout paused',{exact:true}).isVisible() ||
        !await page.getByRole('heading',{name:'Purchases are temporarily unavailable'}).isVisible() ||
        await page.getByRole('link',{name:'Deploy',exact:true}).count())
      throw Error('Missing paused purchase protection');
    return {status:'ambiguous destination',path,heading,requests,methods};
  }
  if (action.hubRelease==='starter-web/0.1.0' || action.label==='Choose a workspace' && action.via) {
    const product=action.destination==='marketplace-workbench-releases-0-4-0-deploy-7398223c'?'workbench':'starter-web';
    const releases='/marketplace/'+product+'/releases';
    const release=releases+(product==='workbench'?'/0.4.0':'/0.1.0');
    const form=page.locator('main form:has(select[name=workspace])');
    const picker=form.getByLabel('Private workspace',{exact:true});
    if (![release,releases].includes(before.pathname.slice(prefix.length)) ||
        path!==release+'/deploy' || methods.join()!=='GET' || requests.join()!=='200' ||
        heading!=='Choose a private workspace' || await form.getAttribute('action',{timeout:3000})!==path ||
        !await picker.isVisible() || !await picker.isEnabled() ||
        await picker.locator('option[value="fractalsynapse/fractal-studio"]').count()!==1 ||
        await picker.locator('option[value$="/studio-sandbox"]').count() ||
        !await form.getByRole('button',{name:'Continue to workspace',exact:true}).isEnabled() ||
        await form.getByRole('link',{name:'Back to release'}).getAttribute('href')!==release)
      throw Error('Incorrect marketplace destination or authorized workspace');
  }
  if (action.destination==='starter-web-production-add-domain') {
    const base='/dashboard/teams/product-engineering/apps/starter-web/environments/production/domains';
    const form=page.locator('form:has(#app-hostname)');
    if (before.pathname!==prefix+base || before.search || after.href!==before.href+'?add=1' ||
        heading!=='Domains' || methods.join()!=='GET' || requests.join()!=='200' ||
        !await form.isVisible() || await form.locator('#app-hostname').inputValue() ||
        !await form.getByRole('button',{name:'Review domain',exact:true}).isEnabled())
      throw Error('Starter Web production add-domain form did not open in context');
    return {status:'ambiguous destination',heading,path:path+after.search,requests,methods};
  }
  if (action.ownerEntry) {
    const bootstrap=action.ownerEntry==='bootstrap';
    if (heading!==action.expectedHeading || path!=='/dashboard/setup' ||
        requests.join()!==(bootstrap?'303,200':'200') || methods.join()!==(bootstrap?'POST,GET':'GET'))
      throw Error('Unexpected setup entry '+JSON.stringify([path,heading,requests,methods]));
    return {status:'owner setup',heading,path,requests,methods};
  }
  if (action.vaultStep) {
    // Navigation here is triggered by the island's 202 response.
    const expected=action.vaultStep==='initialize'?'Recovery file ready':'Secret storage verified';
    if (heading!==expected || path!=='/dashboard/operations/'+action.vaultStep+'-vault-1?from=setup' ||
        methods.join()!=='GET' || requests.join()!=='200')
      throw Error('Wrong vault receipt '+JSON.stringify([heading,path,methods,requests]));
    return {status:'vault receipt',heading,path,requests,methods};
  }
  if (action.verifyRelay) {
    if (heading!=='Mail relay verified' || path!=='/dashboard/operations/verify-mail-1?from=setup' ||
        methods.join()!=='POST,GET' || requests.join()!=='303,200' ||
        !await page.getByText('Your installation sent the verification email and saved the relay.',{exact:true}).isVisible())
      throw Error('Unexpected mail receipt '+JSON.stringify([path,heading,methods,requests]));
    return {status:'relay verified',path,heading,requests,methods};
  }
  if (action.setupChoice) {
    const enroll=action.setupChoice!=='defer';
    const next=enroll?'/dashboard/operations/enroll-marketplace-1?from=setup':'/dashboard/setup';
    if (methods.join()!=='POST,GET' || requests.join()!=='303,200' || path!==next ||
        heading!==(action.setupChoice==='outage'?'Connect marketplace':enroll?'Marketplace connected':'Your workspace is ready'))
      throw Error('Incorrect setup submission '+JSON.stringify([path,heading,methods,requests]));
    return {status:'setup saved',path,heading,methods,requests};
  }
  if (action.destination==='dashboard-teams-fractalsynapse-spokes-new-03e5ec0c' &&
      before.pathname+before.search!==prefix+'/dashboard/teams/fractalsynapse/spokes/new') {
    const input=page.locator('main input[name=name]');
    if (path!=='/dashboard/teams/fractalsynapse/spokes/new' || methods.join()!=='GET' || requests.join()!=='200' ||
        heading!=='Launch private workspace' || !await input.isEditable() || await input.inputValue()!=='' ||
        await input.getAttribute('placeholder')!=='studio-sandbox')
      return {status:'wrong launch form',path,heading};
    // Reproduce the approved editable draft. Nothing is submitted here.
    await input.fill('studio-sandbox');
    await input.blur();
    if (!await page.getByRole('button',{name:'Review launch',exact:true}).isEnabled())
      throw Error('Draft cannot be reviewed');
  }
  if (action.firstAdministrator) {
    const review=await page.locator('main').innerText();
    if (methods.join()!=='POST,GET' || requests.join()!=='303,200' || heading!=='Review production deployment' ||
        !review.includes(action.firstAdministrator) || !review.includes('TreeSeed 0.1.0 · Research Library · TreeDX and Team Keycloak') ||
        !await page.getByRole('button',{name:'Approve and deploy',exact:true}).isVisible())
      return {status:'wrong setup review',path,heading,requests};
  }
  if (action.promotionReview) {
    const phase=action.promotionReview;
    const prior=phase==='replace'||phase==='reopen';
    const base=catalog.screens[action.destination]!.url!;
    const id=base.split('/').pop()!+(prior?'-review-2':'');
    const from=before.pathname.slice(prefix.length).split('/field-notes-022-staging')[0]!;
    const address='/dashboard/changes/'+id+'?'+new URLSearchParams({from});
    if (methods.join()!=='POST,GET' || requests.join()!=='303,200' ||
        path!==address || heading!=='Review production promotion')
      return {status:'incorrect promotion return',path,heading,requests,methods,address};
    const plan=world?.change?.plan;
    const expected='sha256:'+(phase==='replace'?'3':'b').repeat(64);
    const staged='sha256:'+'c'.repeat(64);
    const main=page.locator('main');
    const old=world?.pastPromotions.get('promote-field-notes-022');
    const blocked=phase==='race';
    const approve=main.getByRole('button',{name:'Approve production promotion',exact:true});
    const message='The production release changed from 0.2.1 to 0.2.3. Review the new production state.';
    if (!plan || plan.id!==id || plan.action!=='promote_release' || plan.scope.installationId!=='studio' ||
        plan.scope.appId!=='product-engineering-field-notes' || plan.scope.environment!=='production' ||
        plan.scope.teamId!=='product-engineering' || plan.expected?.digest!==expected ||
        plan.proposed?.digest!==staged || plan.blockers.length!==Number(blocked) ||
        world?.change?.operation || world?.change?.approval || !!old!==prior ||
        (old && (old.plan.digest===plan.digest || (phase==='reopen' ? old.operation?.state!=='cancelled' :
          old.plan.blockers[0]?.message!==message)))) return {status:'wrong promotion record'};
    const pin=main.getByRole('heading',{name:'Current production pin',exact:true});
    const release=main.getByRole('heading',{name:'Proposed source or release',exact:true});
    if (!await pin.isVisible() || !await release.isVisible() ||
        (await pin.locator('+ p + p code').innerText())!==expected ||
        (await release.locator('+ p + p code').innerText())!==staged ||
        await main.locator('form.workspace-form input[name=digest]').inputValue()!==plan.digest ||
        await main.getByText(message,{exact:true}).isVisible()!==blocked ||
        (blocked ? await approve.count()!==0 : !await approve.isVisible() || !await approve.isEnabled()))
      return {status:'wrong promotion evidence'};
    return {status:'reached',path,heading,requests,methods,phase,expected,staged,id};
  }
  if (action.feedbackTask) {
    const inspect=action.feedbackTask==='inspect';
    if (path!==catalog.screens[action.destination]?.url || heading!=='Support' ||
        requests.join()!==(inspect?'200':'303,200') || methods.join()!==(inspect?'GET':'POST,GET'))
      throw Error('Incorrect feedback destination');
    if (action.feedbackTask==='clarify') {
      if (!await page.getByText('Does this also happen when you reopen the details without refreshing?',{exact:true}).isVisible())
        throw Error('Clarification not recorded');
    } else {
      // The initialized review opens the disposition panel on entry. Follow
      // the same task through the real disclosure after the redirect.
      const details=page.locator('main details').filter({hasText:'Review feedback status'});
      if (inspect || !prefix) {
        if (await details.evaluate(el=>el.hasAttribute('open'))) throw Error('Unexpected open disposition panel');
        await draftReview();
      }
      const decision=page.getByRole('combobox',{name:'Decision',exact:true});
      if (!await decision.isVisible() || await decision.inputValue()!==(action.feedbackTask==='acknowledge'?'reopen':'acknowledge'))
        throw Error('Unexpected saved disposition');
    }
  }
  if (action.reviewDraft==='decision') {
    if (methods.join()!=='GET' || requests.join()!=='200' || heading!=='Review and delivery' ||
        path!==catalog.screens[action.destination]?.url || !await page.getByText('Rank 1 · ready',{exact:true}).isVisible())
      return {status:'incorrect proposal selection'};
    await draftReview();
  }
  const started =
    stopped &&
    (await pause.isVisible()) &&
    !(await play.count()) &&
    (await clicked.jsonValue().catch(() => null))?.activated;
  if (inDock) {
    if (before.href !== after.href || beforeHeading.trim() !== heading || path !== catalog.screens[action.destination]?.url ||
        !action.expectedState ||
        !(await clicked.jsonValue()).activated)
      return {status:'wrong feedback transition'};
    if (thread || reply) {
      await (reply ? sent : title).waitFor({state:'visible', timeout:5000});
      if (!(await title.isVisible()) || !(await support.isVisible()) || !(await editor.isEditable()) ||
          (await editor.inputValue()) !== '' || (await sent.count()) !== (reply ? 1 : 0) ||
          !(await list.getByRole('button',{name:'Back to my feedback', exact:true}).isVisible()) ||
          (reply && !(await feedback.getByText('Reply sent.',{exact:true}).isVisible())))
        return {status:'wrong feedback conversation'};
      return {status:'reached',heading,path,requests,state:action.expectedState};
    }
    if (action.expectedState !== 'feedbackList' || !reports || reports.length < 3)
      return {status:'missing feedback records'};
    await list.locator('article button').first().waitFor({state:'visible', timeout:5000});
    const rows = list.locator('article');
    if ((await rows.count()) !== reports.length || (await list.locator('h2').count()) ||
        (await control.getAttribute('aria-pressed')) !== 'true' || (await feedback.locator('[data-feedback-submit]').isVisible()))
      return {status:'wrong feedback list'};
    for (const [i, report] of reports.entries()) {
      const row = rows.nth(i);
      const open = row.getByRole('button',{name:report.message, exact:true});
      if (!(await open.isVisible()) || !(await open.isEnabled()) || (await row.locator('p').innerText()) !== report.status)
        return {status:'wrong feedback record',index:i};
    }
    return {status:'reached', heading, path, requests, state:action.expectedState};
  }
  if (action.returnAfterRedeploy) {
    const target='/dashboard/operations/redeploy-studio-web-staging?'+new URLSearchParams({from:catalog.screens[action.destination]!.url!});
    if (path!==target || methods.join()!=='POST,GET,GET,GET,GET' || requests.join()!=='303,200,200,200,200' ||
        !await page.getByRole('link',{name:'View deployment evidence',exact:true}).isVisible())
      return {status:'wrong deployment return',methods,requests,path};
    return {status:'redeployment verified',methods,requests,path};
  }
  if (action.observeThrough==='succeeded' && world?.scenario.startsWith('launch-')) {
    const op=world.change?.operation;
    if (action.control?.name==='Approve and launch') {
      const sites=world.spokes.filter(s=>s.id==='studio-sandbox');
      if (op?.planId!=='launch-studio-sandbox' || sites.length!==1 || sites[0]?.state!=='succeeded' ||
          sites[0]?.site!=='https://studio-sandbox.studio.example' || heading!=='Private workspace ready' ||
          await page.getByRole('link',{name:'View private workspace',exact:true}).getAttribute('href')!=='/dashboard/teams/fractalsynapse/spokes/studio-sandbox')
        return {status:'wrong launch result',path,heading};
    }
    if (op?.state!=='succeeded' || op.scope.teamId!=='fractalsynapse' || op.scope.spokeId!=='studio-sandbox' ||
        op.blockers.length || world.spokes.find(s=>s.id==='studio-sandbox')?.packageReleaseId!=='studio-next')
      return {status:'wrong workspace update result',path,heading};
  }
  if (action.observeThrough==='succeeded' && world?.scenario==='managed') {
    const change=world.change;
    const provider=action.destination==='managed-app-provider-ready';
    if (provider && (change?.plan.id!=='managed-provide' || change.plan.scope.teamId!=='product-engineering' || change.plan.action!=='deploy' || change.plan.scope.appId!=='product-engineering-treedx' ||
        change.plan.scope.environment!=='production' || heading!=='Deployment verified' ||
        path!=='/dashboard/operations/managed-provide')) throw Error('Wrong TreeDX deployment');
    const evidence=provider?'TreeDX':change?.plan.id==='managed-resize'?'1536 MiB':'TreeDX credential verified';
    if (change?.operation?.state!=='succeeded' || change.operation.planId!==change.plan.id ||
        !change.approval || change.approval.digest!==change.plan.digest ||
        !(await page.locator('main').innerText()).includes(evidence))
      return {status:'missing cold redeployment evidence',heading,path};
  }
  if (action.destination==='managed-app-provider-review') {
    const change=world?.change;
    if (change?.plan.id!=='managed-provide' || change.plan.scope.teamId!=='product-engineering' ||
        change.plan.scope.appId!=='product-engineering-treedx' || change.plan.scope.environment!=='production' ||
        change.plan.action!=='deploy' || change.plan.blockers.length || change.approval || change.operation ||
        !change.plan.changes.includes('TreeDX 0.3.0 · Offer the workspace service') ||
        !await page.getByRole('button',{name:'Approve and deploy',exact:true}).isVisible())
      throw Error('Unexpected TreeDX review');
  }
  if (action.memoryChange && (methods.join()!=='POST,GET' || requests.join()!=='303,200' ||
      heading!=='Review memory change' || !(await page.locator('main').innerText()).includes('1024 MiB → 1536 MiB') ||
      !await page.getByRole('button',{name:'Approve memory change',exact:true}).isVisible()))
    return {status:'wrong memory review',path,heading,methods,requests};
  if (action.searchTask && action.searchTask!=='close') {
    if (path!==catalog.screens[action.destination]?.url || !world) return {status:'wrong search address',path};
    if (before.href===after.href && !(await clicked.jsonValue())?.activated) return {status:'missing search click'};
    const invalid = await searchResults(page,prefix,world,action.searchTask);
    if (invalid) return {status:'wrong search results',invalid};
    const title=await page.locator('.workspace-search h2').innerText();
    if (title!=='Search or go to' || (action.expectedHeading && action.expectedHeading!==title))
      return {status:'wrong search heading'};
    return {status:'reached',heading:title,path,requests,state:action.searchTask};
  }
  if (action.proposalFilter) {
    const accepted = action.proposalFilter==='accepted';
    const rows=page.locator('main .proposal-results li');
    if (heading!=='Proposals' || path!==catalog.screens[action.destination]?.url ||
        methods.join()!=='GET' || requests.join()!=='200' ||
        await filters.locator('[name=state]').inputValue()!==(accepted?'accepted':'') ||
        await filters.locator('[name=q]').inputValue()!==(accepted?'':'zebra') ||
        await rows.count()!==(accepted?1:0) || (accepted
          ? !(await rows.getByRole('link',{name:'Preview restore impact',exact:true}).isVisible())
          : !(await page.getByRole('link',{name:'Clear filters',exact:true}).isVisible())))
      return {status:'incorrect proposal filter',path,requests};
  }
  if (action.control?.shortlist || action.control?.name.startsWith('Revision ')) {
    const history=page.getByRole('region',{name:'Proposal revisions'});
    const revision=after.searchParams.get('revisionId');
    const edition=world?.priorities.editions.find(e=>e.id===(revision ?? 'current'));
    if (!edition || after.pathname!==before.pathname || after.searchParams.get('proposalId')!=='guided-custom-domains' ||
        !(await history.isVisible()) || await history.getByRole('link').count()!==world?.priorities.editions.length ||
        await history.getByRole('link',{name:'Revision '+edition.revision,exact:true}).getAttribute('aria-current')!=='page' ||
        !(await history.getByText(edition.changeNote!,{exact:true}).isVisible()) ||
        !(await page.getByText(revision==='original'?'Identify missing DNS records during custom domain setup.':
          'Show progress as the domain becomes available.',{exact:true}).isVisible()))
      return {status:'incorrect proposal edition',path};
  }
  if (action.diskHold) {
    const shared=action.diskHold==='shared';
    const operation=world?.change?.operation;
    const removal=operation?.railwayAppRemoval;
    if (before.href!==after.href || heading!==action.expectedHeading || path!==catalog.screens[action.destination]?.url ||
        !removal || await page.locator('details.app-project-removal,[name=projectName]').count() ||
        await page.locator('.railway-hold').count()!==(shared?1:0) ||
        removal.disksHeldForDeletion!==(shared?1:0) || operation?.state!==(shared?'uncertain':'succeeded') ||
        (shared ? !!removal.project || methods.join()!=='POST,GET' || requests.join()!=='303,200' ||
          !await page.getByText('Railway is holding 1 disk for deletion.',{exact:true}).isVisible() ||
          !await page.getByRole('button',{name:'Check removal again',exact:true}).isEnabled()
        : !removal.project?.confirmedAt || removal.project.name!=='field-notes'))
      return {status:'wrong project outcome',heading,path,requests};
    return {status:'removal observed',path,heading,requests};
  }
  if (action.progressEvent) {
    if ((action.expectedHeading && heading!==action.expectedHeading) || before.href !== after.href || methods.join(',')!=='GET' || requests.join(',')!=='200' ||
        path!==catalog.screens[action.destination]?.url) return {status:'invalid progress refresh'};
    return {status:'progress read',path,requests,heading};
  }
  if (action.control?.name==='Create replacement key') {
    const keys=world?.access.keys.get('product-engineering');
    if (world?.scenario!=='access-rotate-key' || before.href!==after.href || methods.join()!=='POST' || requests.join()!=='200' ||
        path!=='/dashboard/teams/product-engineering/connections/registry?rotate=build-key' ||
        keys?.length!==2 || keys[0]?.id!=='workspace-key-1' || keys[1]?.id!=='build-key' ||
        keys.some(key=>key.revokedAt || key.access!=='pull' || key.repository!=='workbench/web') ||
        await page.locator('#oci-key-username').textContent()!=='workspace-key-1' ||
        await page.locator('#oci-key-token').textContent()!=='example-only-workspace-key-1' ||
        !await page.getByRole('link',{name:'Review revoking the previous key',exact:true}).isVisible())
      throw Error('Unexpected registry replacement or original key revoked');
    return {status:'replacement issued',heading,path,methods,requests};
  }
  if (catalog.screens[action.destination]?.scenario==='app-invited') {
    const grant=page.locator('.grant-list li').filter({has:page.getByText('guest@studio.example',{exact:true})});
    if (world?.scenario!=='app-invite' || methods.join()!=='POST,GET' || requests.join()!=='303,200' ||
        !await grant.getByText('member',{exact:true}).isVisible() ||
        !await page.getByText('Invitation created',{exact:true}).isVisible())
      throw Error('Missing guest invitation');
  }
  if (before.href === after.href && beforeHeading?.trim() === heading && !started)
    return { status: 'no proven change', requests, methods, path, heading, click: await clicked.jsonValue().catch(() => undefined) };
  if (action.expectedState) {
    const state = action.expectedState;
    const validRoute = catalog.screens[action.destination]?.url === path;
    let matched = false;
    if (state === 'activeProposals' || state === 'publicProposals') {
      // A detail return preserves the ballot actor and current allocations.
      // Require the entire directory, including merged and delivered exclusions.
      if (!world || (state==='publicProposals' ? !['public','delivered'].includes(world.scenario) :
          !world.scenario.startsWith('priorities-')) || world.installation.role!=='hub' ||
          methods.join()!=='GET' || requests.join()!=='200' || heading!=='Proposals' || path!=='/proposals')
        return {status:'wrong proposal navigation'};
      const directory = page.locator('main');
      const tabs=directory.getByRole('navigation',{name:'Proposal delivery'});
      const active=tabs.getByRole('link',{name:'Active',exact:true});
      const delivered=tabs.getByRole('link',{name:'Delivered',exact:true});
      const rows=directory.locator('.proposal-results > li');
      const records=world.priorities.proposals.filter(p=>p.state!=='delivered')
        .sort((a,b)=>b.totalCredits!-a.totalCredits!);
      const ballot=before.searchParams.has('ballot');
      const signedOut=page.getByRole('link',{name:'Sign in',exact:true});
      const feedbackButton=page.getByRole('button',{name:'Feedback',exact:true});
      if (await feedbackButton.isVisible()!==ballot || await signedOut.isVisible()===ballot ||
          !(await active.isVisible()) || await active.getAttribute('aria-current')!=='page' ||
          await active.getAttribute('href')!=='/proposals' || await delivered.getAttribute('href')!=='/proposals?delivery=delivered' ||
          await delivered.getAttribute('aria-current')!==null || await rows.count()!==records.length || records.length!==(world.scenario==='delivered'?3:4) ||
          await directory.locator('[name=delivery]').inputValue()!=='active' || await directory.locator('[name=sort]').inputValue()!=='priority')
        return {status:'wrong active proposal context',ballot};
      for (const key of ['state','q','topic','changedSince'])
        if (await directory.locator('[name='+key+']').inputValue()!=='') return {status:'unexpected proposal filter',key};
      for (const [i,p] of records.entries()) {
        const row=rows.nth(i);
        const link=row.getByRole('link',{name:p.title,exact:true});
        const label=p.state[0]!.toUpperCase()+p.state.slice(1)+' · '+p.topicLabel;
        if (!(await link.isVisible()) || await link.getAttribute('href')!=='/proposals/'+encodeURIComponent(p.id) ||
            JSON.stringify(await row.locator('p').allInnerTexts())!==JSON.stringify([p.summary,label]))
          return {status:'wrong proposal record',index:i};
      }
      matched=true;
    } else if (state === 'walkthrough' || state === 'home') {
      if (action.control?.name==='Sign out' && (before.pathname!==prefix+'/dashboard' ||
          methods.join()!=='POST,GET' || requests.join()!=='303,200' ||
          !(await page.locator('header').getByRole('link',{name:'Sign in',exact:true}).isVisible()) ||
          await page.locator('header .account-menu').count()))
        return {status:'wrong sign-out result',methods,requests,path};
      matched =
        path === '/' &&
        heading.replace(/\s+/g, ' ') === 'Bring your apps. Run them privately.' &&
        (state === 'walkthrough'
          ? !!started
          : (await play.isVisible()) &&
            !(await pause.count()) &&
            (await walkthrough.getByRole('button', { name: 'Select a release', pressed: true }).isVisible()));
    } else if (state === 'pendingRailway' || state === 'includedRegistry') {
      const team = world?.teams.find(t=>path==='/dashboard/teams/'+t.slug+'/connections/'+
        (state==='pendingRailway'?'railway':'registry'));
      if (!world || !team || team.role!=='owner') return {status:'wrong connection scope'};
      if (state==='pendingRailway') {
        matched = heading==='Railway' && world.installation.role==='hub' &&
          world.access.byTeam.get(team.id)?.find(r=>r.integrationId==='railway')?.status==='pending' &&
          await page.getByText('Pending connection for '+team.displayName,{exact:true}).isVisible();
      } else {
        const keys = world.access.keys.get(team.id);
        const row = page.locator('main .registry-key-row');
        matched = heading==='Container registry' && world.installation.role==='spoke' &&
          world.access.registries.get(team.id)?.mode==='included' && keys?.length===1 &&
          keys[0]?.access==='pull' && !keys[0].revokedAt && await row.count()===1 &&
          await row.locator('strong').innerText()===keys[0].repository &&
          await row.getByText('Pull only',{exact:true}).isVisible() &&
          await row.getByText('Expires '+keys[0].expiresAt.replace('T',' ').slice(0,16)+' UTC',{exact:true}).isVisible() &&
          await row.getByRole('link',{name:'Review rotation',exact:true}).isVisible() &&
          await row.getByRole('link',{name:'Review revoke',exact:true}).isVisible();
      }
    } else if (state === 'hubConnections' || state === 'spokeConnections') {
      const invalid = world ? await connections(page, world, path, state === 'hubConnections' ? 'hub' : 'spoke') : 'fixture';
      if (invalid) return {status:'wrong connection records',invalid};
      matched = heading === 'Connections';
    } else if (state === 'stagingBuildBlocker') {
      const record=world?.deployments.entries.find(d=>d.id==='example-build' &&
        d.scope.appId==='product-engineering-workbench' && d.scope.environment==='staging');
      const blocker=page.getByRole('region',{name:'First blocker',exact:true});
      const review=blocker.getByRole('link',{name:'Review GitHub connection',exact:true});
      matched=!!record && world?.scenario==='spoke' && record.state==='failed' &&
        record.summary?.blocker==='GitHub access expired. Applied 0.3.9 remains active.' &&
        heading==='Build evidence' &&
        before.pathname===prefix+'/dashboard/teams/product-engineering/apps/workbench/environments/staging/deployments' &&
        await blocker.getByText(record.summary.blocker,{exact:true}).isVisible() &&
        await review.isVisible() && await review.getAttribute('href')==='/dashboard/teams/product-engineering/connections/github';
    } else if (state === 'spokeStorefront') {
      const invalid = world ? await storefront(page, world, path) : 'fixture';
      if (invalid) return {status:'wrong integration catalog',invalid};
      matched = heading === 'Marketplace';
    } else if (state === 'hubPins' || state === 'spokePins') {
      const invalid = world ? await installed(page, world, path, state === 'hubPins' ? 'hub' : 'spoke') : 'fixture';
      if (invalid) return {status:'wrong integration pins',invalid};
      matched = heading === 'Marketplace';
    } else if (state === 'technicalQueue') {
      matched = !!world && heading==='Technical review' && methods.join()==='GET' && requests.join()==='200' &&
        before.pathname===prefix+path+'/review-dns' && await technicalQueue(page,world,path);
    } else if (state === 'supportQueue') {
      matched = !!world && heading === 'Support' && await supportQueue(page, world, path);
    } else if (state==='privateDashboard') {
      const invalid=world ? await privateDashboard(page,world) : 'missing private installation';
      if (invalid) return {status:'wrong dashboard records',invalid};
      matched=path==='/dashboard' && heading==='Your workspaces' && methods.join()==='GET' && requests.join()==='200';
    } else if (state === 'hubDashboard' || state === 'inviteeDashboard') {
      const invalid = world ? await hubDashboard(page, world, state==='inviteeDashboard') : 'absent installation';
      if (invalid) return {status:'wrong dashboard records', invalid};
      matched = path === '/dashboard' && heading === 'Your workspaces';
    } else if (state.endsWith('Overview')) {
      const owner = page.getByRole('link', { name: 'Launch private workspace', exact: true });
      const ready = state === 'activeOverview' || state === 'launchedOverview';
      const sandbox = state === 'launchedOverview' ? 'https://sandbox.studio.example' : undefined;
      const workspaces = page.locator('.team-workspaces');
      const rows = workspaces.locator('.spoke-list > li');
      const records = [
        ['Fractal Studio', 'fractal-studio', 'Production ready', 'https://studio.example'],
        ['Studio Sandbox', 'studio-sandbox', ready ? 'Production ready' : 'Launch failed', sandbox],
      ] as const;
      matched =
        path === '/dashboard/teams/fractalsynapse' &&
        heading === 'Overview' &&
        !(await page.locator('[data-dock-app]:visible, dialog[open], [role="dialog"]:visible').count()) &&
        (state === 'memberOverview' ? !(await owner.count()) : await owner.isVisible()) &&
        (await workspaces.getByRole('heading', { name: 'Private workspaces', exact: true }).isVisible()) &&
        (await rows.count()) === records.length &&
        (await Promise.all(records.map(async ([name, id, status, site], i) => {
          const row = rows.nth(i);
          const link = row.getByRole('link', { name, exact: true });
          const launch = row.getByRole('link', { name: 'Open workspace', exact: true });
          return (await link.isVisible()) && (await link.getAttribute('href')) === path + '/spokes/' + id &&
            (await row.getByText(status, { exact: true }).isVisible()) &&
            (site ? (await launch.isVisible()) && (await launch.getAttribute('href')) === site : !(await launch.count()));
        }))).every(Boolean);
    } else if (state === 'release') {
      const deploy = page.locator('.release-title').getByRole('link', { name: 'Deploy', exact: true });
      matched =
        heading === '0.2.1' &&
        path === '/marketplace/field-notes/releases/0.2.1' &&
        (await deploy.isVisible()) &&
        (await deploy.getAttribute('href')) === path + '/deploy' &&
        !(await page.getByText('Checkout paused', { exact: true }).count());
    } else if (state==='remainingPlatforms') {
      if (!world || world.installation.role!=='hub' || !['unlisted','retired'].includes(world.scenario) ||
          world.listings.find(l=>l.id==='field-notes')?.status!==world.scenario)
        return {status:'unexpected publication context'};
      const cards=page.locator('main article.catalog-card');
      const visible=world.listings.filter(l=>l.status==='published');
      matched=path==='/marketplace' && heading==='Find your next platform.' &&
        visible.map(l=>l.id).join(',')==='starter-web,workbench' && await cards.count()===visible.length &&
        !await page.locator('main a[href="/marketplace/field-notes"]').count() &&
        (await Promise.all(visible.map(async(item,i)=>{
          const card=cards.nth(i);
          const link=card.getByRole('link',{name:item.title,exact:true});
          return await link.isVisible() && await link.getAttribute('href')==='/marketplace/'+item.id &&
            await card.getByText(item.summary!,{exact:true}).isVisible() &&
            await card.locator('a.publisher-link').getAttribute('href')==='/teams/'+item.publisher.handle;
        }))).every(Boolean);
    } else if (state === 'catalog') {
      // The basic, hub-only and private catalogs each omit providers.
      const providers = ['Railway', 'GitHub', 'Cloudflare', 'Codex', 'Server', 'Northline DNS'];
      const cards = page.locator('.integration-grid article');
      const ids = ['railway', 'github', 'cloudflare', 'codex', 'server', 'northline'];
      matched =
        path === '/integrations' &&
        heading === 'Integrations' &&
        (await page.getByRole('heading', { name: 'Categories', exact: true }).isVisible()) &&
        (await cards.count()) === providers.length &&
        (await Promise.all(providers.map(async (name, i) => {
          const link = cards.nth(i).getByRole('heading', {name, exact:true}).getByRole('link', {name, exact:true});
          return (await link.isVisible()) && (await link.getAttribute('href')) === '/integrations/' + ids[i];
        }))).every(Boolean);
    } else {
      const unlisted = await page.getByText('Unlisted platform', { exact: true }).isVisible();
      const retired = await page.getByText('This platform has been retired', { exact: true }).isVisible();
      const deploy = page.locator('.listing-head').getByRole('link', { name: 'Deploy', exact: true });
      // Public browse records list individual release links and need not
      // designate a default release. A retired listing cannot offer Deploy.
      const releases = page.locator('main .aside-release a[href^="/marketplace/field-notes/releases/"]');
      const offer =
        state === 'retired'
          ? !(await deploy.count())
          : (await releases.filter({ hasText: '0.2.1' }).isVisible()) &&
            (await releases.filter({ hasText: '0.2.0' }).isVisible());
      matched =
        path === '/marketplace/field-notes' &&
        heading === 'Field Notes' &&
        offer &&
        unlisted === (state === 'unlisted') &&
        retired === (state === 'retired');
    }
    if (!matched || !validRoute || (action.expectedHeading && action.expectedHeading !== heading))
      return { status: 'wrong indexed state', heading, path };
    return { status: 'reached', heading, path, requests, state };
  }
  if (heading === 'Recorded plan') {
    if (
      !receipt ||
      before.pathname !== prefix + '/dashboard/operations/' + encodeURIComponent(receipt.operationId) ||
      path !== '/dashboard/changes/' + encodeURIComponent(receipt.id)
    )
      return { status: 'wrong plan scope', heading };
    const values = await page.locator('main dd code').allInnerTexts();
    const changes = await page.locator('main .workspace-block li').allInnerTexts();
    const back = page.getByRole('link', { name: 'View operation', exact: true });
    if (
      values.length !== 2 ||
      values[0] !== receipt.id ||
      values[1] !== receipt.digest ||
      JSON.stringify(changes) !== JSON.stringify(receipt.changes) ||
      (await back.count()) !== 1 ||
      (await back.getAttribute('href')) !==
        '/dashboard/operations/' + encodeURIComponent(receipt.operationId) ||
      (await page.locator('main form[method=post]').count())
    )
      return { status: 'invalid submitted plan', heading };
  }
  return {
    status: (action.recoveryLink || action.shortlistLink || action.destination==='restore-comparison-delivered') &&
      destination(action,path,heading)==='reached'?'ambiguous destination':destination(action,path,heading),
    ...(after.search && {query:after.search}),
    ...(action.credentialReturn && {methods}),
    ...(heading ? { heading } : {}),
    path: after.pathname.slice(prefix.length),
    requests,
  };
}

// A shared URL alone is insufficient. Accept a specific state only when both
// live documents match its entire approved tree and no sibling shares it.
export function uniqueState(
  id: string,
  ids: string[],
  reference: Record<string, { semantics: string }>,
  hash: string,
) {
  const cell = (key: string) => reference[key + '/1440/light']?.semantics;
  return (
    ids.includes(id) &&
    cell(id) === hash &&
    ids.every((key) => !!cell(key) && (key === id || cell(key) !== hash))
  );
}
// Both flows render the same verified workspace. The signed-off review
// intent distinguishes a first connection from replacing an expired token.
export function railwayReceipt(id:string,intent:'connect'|'replace',siblings:string[],matches:string[]) {
  const connect='dashboard-teams-workspace-connections-railway-token-discovery-connected-eed969d3';
  const replace='managed-app-hosting-restored';
  return [siblings,matches].every(keys=>keys.length===2 && keys.includes(connect) && keys.includes(replace)) &&
    catalog.screens[connect]?.railwayReceipt==='connect' && catalog.screens[replace]?.railwayReceipt==='replace' &&
    id===(intent==='connect'?connect:replace);
}
export function postedHere(result: {status:string; path?:string; methods?:string[]; requests?:number[]}, path:string) {
  return result.status==='no proven change' && result.path===path &&
    result.methods?.join(',')==='POST,GET' && result.requests?.join(',')==='303,200';
}

async function lightSamples(web: Page, nav: Page, prefix: string,
  trees: [Awaited<ReturnType<typeof inspect>>, Awaited<ReturnType<typeof inspect>>]) {
  if (!trees.every(tree => tree.theme === 'light dark')) return trees;
  await Promise.all([web,nav].map(page=>page.evaluate(() => {
    if (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: light)').matches)
      document.documentElement.dataset.theme = 'light';
  })));
  return Promise.all([inspect(web,''), inspect(nav,prefix)]);
}
const semanticHash = (tree: Awaited<ReturnType<typeof inspect>>) =>
  createHash('sha256').update(JSON.stringify(tree)).digest('hex');

let baseline: Record<string, { semantics: string }> | undefined;
export async function transition(web: Page, nav: Page, prefix: string, action: Action, receipt?: Receipt, reports?: Reports, world?: World, entryFile?: string, source?: string, anonymousChecks:string[] = [], enrollmentPage?:Page) {
  // Some tasks leave a review through the team's directory. Require
  // actual, same-session links and paired UI on every intermediate page.
  const visited:string[]=[...anonymousChecks];
  if(action.workbenchEntry) {
    if (!world) throw Error('Missing operator session');
    return receiveWorkbench(web,nav,prefix,world,action.workbenchEntry);
  }
  if(action.enrollment) {
    if (!enrollmentPage || !world || !source || catalog.screens[source]?.scenario!=='enroll-'+action.enrollment)
      throw Error('Missing independent Workbench document');
    return exerciseEnrollment(web,nav,prefix,enrollmentPage,world,action.enrollment,action.label);
  }
  if (action.integrationBrowse) {
    const step=action.integrationBrowse;
    const scope=step==='private'||step==='hub'?step:'catalog';
    if (!source || !world || world.scenario!=='store-public-all-'+scope || world.installation.role!=='hub')
      throw Error('Missing public catalog');
    const initial=await Promise.all([inspect(web,''),inspect(nav,prefix)] as const);
    const keys=Object.keys(catalog.screens).filter(k=>catalog.screens[k]!.url==='/integrations');
    const pins=(baseline ??= JSON.parse(readFileSync('design/ui-approved.json','utf8')).cells);
    if (compare(...initial).length || !(await lightSamples(web,nav,prefix,initial)).every(tree=>
        uniqueState(source,keys,pins,semanticHash(tree)))) throw Error('Unexpected initial integration catalog');
    visited.push(source);
    if (step==='private'||step==='official') {
      const filter=step==='private'?'All integrations':'Source control & CI';
      const path=step==='private'?'/integrations':'/integrations?category=source_control_ci';
      const views=await Promise.all([web,nav].map(async(page,i)=>{
        const start=new URL(page.url());
        const root=i?prefix:'';
        const link=page.getByRole('navigation',{name:'Integration categories'}).getByRole('link',{name:filter,exact:true});
        if (start.pathname!==root+'/integrations' || await link.getAttribute('href')!==path ||
            (await page.getByRole('link',{name:'GitHub',exact:true}).count())!==(step==='private'?0:1))
          throw Error('Wrong initial catalog controls');
        const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load'}),link.click()]);
        if (response?.status()!==200 || response.request().method()!=='GET' || page.url()!==start.origin+root+path ||
            (await page.locator('article.integration-card').count())!==(step==='private'?6:1) ||
            !(await page.getByRole('link',{name:'GitHub',exact:true}).isVisible())) throw Error('Wrong GitHub filter results');
        await settleLayout(page);
        return inspect(page,root);
      }));
      if (compare(views[0]!,views[1]!).length) throw Error('Catalog mismatch');
      visited.push(path);
    }
  }
  if (action.integrationPlan?.startsWith('cloudflare-disable-')) {
    const spec=integrationPlan(action.integrationPlan);
    if (!source || catalog.screens[source]?.scenario!==spec.source || world?.scenario!==spec.source)
      throw Error('Wrong Cloudflare history');
    const siblings=Object.keys(catalog.screens).filter(k=>catalog.screens[k]!.url===catalog.screens[source]?.url);
    const reference=(baseline ??= JSON.parse(readFileSync('design/ui-approved.json','utf8')).cells);
    const initial=await Promise.all([inspect(web,''),inspect(nav,prefix)] as const);
    if (compare(...initial).length || !(await lightSamples(web,nav,prefix,initial)).every(tree=>
        uniqueState(source,siblings,reference,semanticHash(tree)))) throw Error('Unexpected Cloudflare activation history');
    visited.push(source);
  }
  if (action.integrationReview) {
    if (!source || world?.installation.role!=='hub') throw Error('Missing hub review');
    const siblings=Object.keys(catalog.screens).filter(k=>catalog.screens[k]!.url===catalog.screens[source]?.url);
    const reference=(baseline ??= JSON.parse(readFileSync('design/ui-approved.json','utf8')).cells);
    const initial=await Promise.all([inspect(web,''),inspect(nav,prefix)] as const);
    if (compare(...initial).length || !(await lightSamples(web,nav,prefix,initial)).every(tree=>
        uniqueState(source,siblings,reference,semanticHash(tree)))) throw Error('Unexpected integration review entry');
    visited.push(source);
  }
  if (action.serviceEvent==='realm-unconfigured') {
    if (source!=='managed-app-identity-setup' || !world || world.services.realm?.state!=='unconfigured')
      throw Error('Expected an unconfigured provider');
    const setup=catalog.screens[source]!.url!;
    for (const stage of ['unconfigured','saved']) {
      const views=await Promise.all([web,nav].map(async(page,index)=>{
        const url=new URL(page.url()).origin+(index?prefix:'')+setup;
        if (page.url()!==url) throw Error('Left identity setup');
        const button=page.getByRole('button',{name:'Provision application realm',exact:true});
        const status=page.getByRole('status');
        if (stage==='unconfigured') {
          if (!await status.filter({hasText:'Shared Identity is ready'}).isVisible())
            throw Error('Expected initial ready provider');
          const response=await page.reload({waitUntil:'load',timeout:5000});
          await page.locator('astro-island[client="load"][ssr]').first().waitFor({state:'detached',timeout:5000});
          if (response?.status()!==200 || response.request().method()!=='GET' || response.request().redirectedFrom() ||
              page.url()!==url || !await button.isVisible() ||
              await page.locator('#application-realm').inputValue()!=='applications')
            throw Error('Missing managed realm form');
        } else {
          const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),button.click({timeout:3000})]);
          const submit=response?.request().redirectedFrom();
          if (response?.status()!==200 || response.request().method()!=='GET' ||
              submit?.method()!=='POST' || submit.url()!==url || submit.redirectedFrom() ||
              (await submit.response())?.status()!==303 || page.url()!==url+'&saved=1' ||
              !await status.filter({hasText:'Shared Identity verified and saved'}).isVisible() ||
              !await page.getByText('https://identity.studio.example/realms/applications',{exact:true}).isVisible())
            throw Error('Realm was not saved '+JSON.stringify([response?.status(),page.url(),await status.allTextContents()]));
        }
        await page.mouse.move(0,0);
        await page.evaluate(async()=>{await document.fonts.ready});
        return inspect(page,index?prefix:'');
      }));
      const delta=compare(views[0]!,views[1]!);
      if (delta.length) throw Error('Identity setup mismatch '+JSON.stringify(delta[0]));
      visited.push('realm:'+stage);
    }
    if (!world.services.realm.managed || world.services.realm.issuer!=='https://identity.studio.example/realms/applications')
      throw Error('Provider did not verify the dedicated application realm');
  }
  let adminEntry: Awaited<ReturnType<typeof inspect>> | undefined;
  if (action.localJourney || action.backupReturn) {
    if (!source || !world || world.scenario!==catalog.screens[source]?.scenario ||
        world.installation.id!==world.session.installationId) throw Error('Unexpected installation context');
    const admin=action.localJourney==='administration' || action.backupReturn;
    const connected=action.localJourney==='connected';
    const here=catalog.screens[source]!.url!;
    const initial=await Promise.all([inspect(web,''),inspect(nav,prefix)]);
    const samples=await lightSamples(web,nav,prefix,initial);
    const reference=(baseline ??= JSON.parse(readFileSync('design/ui-approved.json','utf8')).cells);
    const siblings=Object.keys(catalog.screens).filter(key=>catalog.screens[key]!.url===here);
    if (!uniqueState(source,siblings,reference,semanticHash(samples[1])))
      throw Error('Unexpected local source '+source);
    if (action.backupReturn) {
      if (source!==action.destination || world.installation.role!=='spoke' ||
          samples.some(tree=>!uniqueState(source,siblings,reference,semanticHash(tree))))
        throw Error('Missing exact recovery entry');
    } else if (admin) {
      adminEntry=samples[1];
      const {isolate}=await import('./reach.ts');
      await isolate(nav,'synthetic-password');
    }
    if (compare(await inspect(web,''),await inspect(nav,prefix)).length)
      throw Error('Unpaired local source '+source);
    if (connected) {
      const setup=world.owner?.setup;
      if (setup?.marketplace!=='connected' || setup.currentStep!=='ready' || setup.registry!=='ready' ||
          setup.required || world.installation.role!=='spoke') throw Error('Missing connected installation');
      for (const page of [web,nav]) {
        if (!await page.getByText('Marketplace connected to fractalsynapse.',{exact:true}).isVisible() ||
            await page.getByRole('link',{name:'Open private workspace',exact:true}).getAttribute('href')!=='/dashboard')
          throw Error('The marketplace enrollment was not displayed');
      }
      visited.push(here);
    } else {
      const path=admin?'/dashboard/account':'/dashboard/teams/product-engineering';
      const views=await Promise.all([web,nav].map(async (page,i)=>{
        const base=i?prefix:'';
        const origin=new URL(page.url()).origin;
        if (page.url()!==origin+base+here) throw Error('Wrong local entry URL');
        const menu=page.locator('header details.account-menu');
        if (admin) await menu.locator('summary').click({timeout:3000});
        const link=(admin?menu:page.locator('main')).getByRole('link',{
          name:admin?'Profile':'Open team Product Engineering',exact:true});
        if (await link.count()!==1 || await link.getAttribute('href')!==path) throw Error('Wrong local handoff link');
        const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
        if (response?.status()!==200 || response.request().method()!=='GET' ||
            page.url()!==origin+base+path || await page.locator('[data-preview-error]').count() ||
            !await page.locator('main h1').first().isVisible()) throw Error('Wrong local handoff page');
        await page.locator('astro-island[client="load"][ssr]').first().waitFor({state:'detached',timeout:5000});
        await page.mouse.move(0,0);
        await page.evaluate(async()=>{await document.fonts.ready});
        return inspect(page,base);
      }));
      const diff=compare(views[0]!,views[1]!);
      if (diff.length) throw Error('Different local handoff page '+JSON.stringify(diff[0]));
      visited.push(path);
    }
  }
  if (action.initialInbox) {
    // Only vary off-page inbox data. Both sources must retain their complete
    // approved appearance before exercising the real header link.
    const initial=await Promise.all([inspect(web,''),inspect(nav,prefix)]);
    const hashes=(await lightSamples(web,nav,prefix,initial)).map(semanticHash);
    const reference=(baseline ??= JSON.parse(readFileSync('design/ui-approved.json','utf8')).cells);
    if (!source || !world || compare(...initial).length ||
        hashes.some(hash=>hash!==reference[source+'/1440/light']?.semantics))
      throw Error('Inbox setup changed the source screen '+source);
    const [notice]=world.notifications;
    if (action.initialInbox==='empty'?world.installation.role!=='hub' || world.notifications.length!==0 :
        world.installation.role!=='spoke' || world.notifications.length!==1 || !notice ||
        notice.alertState!=='open' || notice.read || notice.event.target.appId!=='product-engineering-workbench' ||
        notice.event.target.environment!=='staging') throw Error('Wrong starting inbox');
  }
  if (action.destination==='managed-app-provider-review' && source==='managed-app-provider-configure') {
    const app='/dashboard/teams/product-engineering/apps/treedx/environments/production/configuration';
    if (world?.scenario!=='managed' || world.change ||
        !world.teams.some(t=>t.id==='product-engineering' && t.role==='owner') ||
        !world.apps.some(a=>a.teamId==='product-engineering' && a.slug==='treedx' && a.kind==='shared_service'))
      throw Error('Expected a clean TreeDX setup');
    const choices=await Promise.all([web,nav].map(async(page,i)=>{
      const base=i?prefix:'';
      const origin=new URL(page.url()).origin;
      if (page.url()!==origin+base+app+'?setup=target') throw Error('Wrong TreeDX target');
      const link=page.getByRole('button',{name:'Continue to workspace services',exact:true});
      const [reply]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
      if (reply?.status()!==200 || reply.request().redirectedFrom()?.method()!=='POST' ||
          page.url()!==origin+base+app+'?setup=services' || await page.locator('[data-preview-error]').count())
        throw Error('Wrong provider services step '+page.url());
      return inspect(page,base);
    }));
    if (compare(choices[0]!,choices[1]!).length) throw Error('Provider services mismatch');
    visited.push(app+'?setup=services');
  }
  if (action.findWorkbench) {
    const team=action.findWorkbench;
    const app='/dashboard/teams/'+team+'/apps/workbench';
    if (!world || world.installation.role!=='spoke' || !world.teams.some(t=>t.slug===team) ||
        !world.apps.some(a=>a.teamId===team && a.slug==='workbench' && a.environments.includes('production')))
      throw Error('Missing authorized Workbench deployment');
    const views=await Promise.all([web,nav].map(async(page,i)=>{
      const base=i?prefix:'';
      const start=new URL(page.url());
      if (start.pathname!==base+'/dashboard') throw Error('Wrong search entry');
      const issue=await searchResults(page,base,world,'installation');
      if (issue) throw Error('Workbench search: '+issue);
      const result=page.locator('a[data-search-result]:is([href="'+app+'"],[href="'+start.origin+app+'"])');
      if (await result.count()!==1 || !await result.isVisible()) throw Error('Missing authorized app search result');
      // Closing the search dialog replaces its history entry before the link
      // navigates. Require the subsequent main document, not that history event.
      const [response]=await Promise.all([
        page.waitForResponse(r=>r.url()===start.origin+base+app && r.request().isNavigationRequest() &&
          r.request().method()==='GET' && r.request().frame()===page.mainFrame(),{timeout:5000}),
        result.click({timeout:3000}),
      ]);
      const title=page.locator('main [data-region=context] h1');
      await title.waitFor({state:'visible',timeout:3000});
      if (response?.status()!==200 || page.url()!==start.origin+base+app || await title.innerText()!=='Workbench')
        throw Error('Wrong Workbench app '+JSON.stringify([response?.status(),page.url(),await title.innerText()]));
      await page.locator('astro-island[client="load"][ssr]').first().waitFor({state:'detached',timeout:5000});
      return inspect(page,base);
    }));
    if (compare(views[0]!,views[1]!).length) throw Error('Workbench application mismatch');
    visited.push(app);
  }
  if (action.reviewRailway==='replace') {
    const team='product-engineering';
    const initial=world?.access.byTeam.get(team)?.find(c=>c.id==='railway');
    if (!world || initial?.status!=='expired' || world.access.reviews.size ||
        !world.teams.some(t=>t.id===team && t.role==='owner')) throw Error('Expected expired owner connection');
    const reviews=await Promise.all([web,nav].map(async (page,i)=>{
      const address=page.url();
      const form=page.locator('form[aria-label="Railway workspace token"]');
      if (await form.locator('input[type=password]').inputValue({timeout:3000})!=='example-only-workspace')
        throw Error('Missing synthetic Railway credential');
      const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),
        form.getByRole('button',{name:'Check token',exact:true}).click({timeout:3000})]);
      await page.locator('astro-island[client="load"][ssr]').first().waitFor({state:'detached',timeout:5000});
      if (response?.status()!==200 || response.request().method()!=='POST' || page.url()!==address ||
          !(await page.locator('main').innerText()).includes('Internal Platfolio') ||
          await page.locator('[data-preview-error]').count()) throw Error('Unexpected Railway token review');
      await page.mouse.move(0,0);
      await page.evaluate(async()=>{await document.fonts.ready});
      return inspect(page,i?prefix:'');
    }));
    const [pending]=world.access.reviews.values();
    const differences=compare(reviews[0]!,reviews[1]!);
    if (differences.length || !pending || pending.teamId!==team || pending.review.action!=='replace' ||
        pending.review.workspaceName!=='Internal Platfolio' || initial.status!=='expired')
      throw Error('Wrong workspace token review '+JSON.stringify(differences[0]));
  }
  if (action.reviewRailway) {
    const team='product-engineering';
    const [pending]=world?.access.reviews.values() ?? [];
    const initial=world?.access.byTeam.get(team)?.find(c=>c.id==='railway');
    if (!world || world.access.reviews.size!==1 || !pending || pending.teamId!==team ||
        pending.review.workspaceName!=='Internal Platfolio' || pending.review.action!==action.reviewRailway ||
        initial?.status!==(action.reviewRailway==='connect'?'pending':'expired') ||
        !world.teams.some(t=>t.id===team && t.role==='owner')) throw Error('Wrong Railway confirmation scope');
    for (const page of [web,nav]) {
      const confirm=page.locator('form').filter({has:page.locator('button[name=decision][value=confirm]')});
      if (await confirm.count()!==1 || await confirm.locator('[name=reviewId]').inputValue()!==pending.review.id ||
          await confirm.locator('[name=digest]').inputValue()!==pending.review.digest)
        throw Error('Railway confirmation does not match prepared review');
    }
    visited.push('railway-token-review:'+pending.review.action);
  }
  if (action.grantTask && source==='managed-app-reset-sent') {
    const views=await Promise.all([web,nav].map(async(page,i)=>{
      const link=page.getByRole('link',{name:'Back to app access',exact:true});
      const url=catalog.screens['managed-app-access']!.url!;
      const expected=new URL(page.url()).origin+(i?prefix:'')+url;
      if(await link.getAttribute('href')!==url) throw Error('Wrong grant list');
      const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click()]);
      if(response?.status()!==200 || page.url()!==expected) throw Error('Missing grant list');
      await page.mouse.move(0,0);
      await page.locator('astro-island[client="load"][ssr]').first().waitFor({state:'detached',timeout:5000});
      await page.evaluate(async()=>{
        document.documentElement.getBoundingClientRect();
        await document.fonts.ready;
      });
      await page.clock.runFor(32);
      return inspect(page,i?prefix:'');
    }));
    const differences=compare(views[0]!,views[1]!);
    if(differences.length) throw Error('Grant list mismatch '+JSON.stringify(differences[0]));
    visited.push('managed-app-access');
  }
  if(action.setupReturn) {
    const catalogUrl=catalog.screens[action.destination]!.url!;
    const views=await Promise.all([web,nav].map(async(page,i)=>{
      const base=i?prefix:'';
      const start=new URL(page.url());
      const from=start.pathname.slice(base.length)+start.search;
      const expected=catalogUrl+'?'+new URLSearchParams({from});
      const back=page.getByRole('link',{name:'Back to Platforms',exact:true});
      if(!await back.isVisible() || await back.getAttribute('href')!==expected)
        throw Error('Setup return lost the current tab '+expected);
      const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),back.click()]);
      if(response?.status()!==200 || page.url()!==start.origin+base+expected || await page.locator('[data-preview-error]').count())
        throw Error('Setup return lost the current team');
      await page.mouse.move(0,0);
      await page.evaluate(async()=>{await document.fonts.ready});
      return inspect(page,base);
    }));
    if(compare(views[0]!,views[1]!).length) throw Error('Different team catalog after setup return');
    // Navigate away from the URL carrying "from". The same return link
    // must survive a fresh request and clear only on the original tab.
    const restored=await Promise.all([web,nav].map(async(page,i)=>{
      const base=i?prefix:'';
      const origin=new URL(page.url()).origin;
      const setup=catalog.screens[source!]!.url!;
      const step=new URL(setup,origin).searchParams.get('setup');
      const label=step==='services'?'Return to workspace services':'Return to app and target';
      const resume=page.getByRole('link',{name:label,exact:true});
      const tab=page.getByRole('navigation',{name:'Marketplace sections'}).getByRole('link',{name:'Platforms',exact:true});
      const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),tab.click()]);
      if(response?.status()!==200 || page.url()!==origin+base+catalogUrl ||
          !await resume.isVisible() || await resume.getAttribute('href')!==setup)
        throw Error('Catalog lost the setup return '+setup);
      await page.mouse.move(0,0);
      await page.evaluate(async()=>{await document.fonts.ready});
      const catalogTree=await inspect(page,base);
      const [returnResponse]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),resume.click()]);
      if(returnResponse?.status()!==200 || page.url()!==origin+base+setup || await resume.count())
        throw Error('Did not return to the original setup tab');
      await page.mouse.move(0,0);
      await page.evaluate(async()=>{await document.fonts.ready});
      return [catalogTree,await inspect(page,base)] as const;
    }));
    for(const index of [0,1] as const) {
      const differences=compare(restored[0]![index],restored[1]![index]);
      if(differences.length) throw Error('Different setup context '+JSON.stringify(differences[0]));
    }
    visited.push('setup-return','catalog-tab','setup-resumed');

  }
  const task=action.teamBallot;
  if (task) {
    if (!world || world.priorities.personal!==0 || world.installation.role!=='hub' ||
        world.commerce.teamId!=='harbor-studio' || !world.teams.some(t=>t.id==='harbor-studio'&&t.role==='owner'))
      throw Error('Missing team owner or unexpected personal allocation');
    await Promise.all([teamHandoff(web,'',world,task),teamHandoff(nav,prefix,world,task)]);
    const views=await Promise.all([inspect(web,''),inspect(nav,prefix)]);
    const diffs=compare(...views);
    if (diffs.length) throw Error('Team editor mismatch '+JSON.stringify(diffs[0]));
    visited.push('dashboard-teams-harbor-studio-projects-platfolio-priorities-team-credits-draft-3749e2d8');
  }
  const inspectingRegistry=action.label==='Inspect the included registry through Connections';
  if (inspectingRegistry) {
    const team='product-engineering';
    const keys=world?.access.keys.get(team);
    if (source!=='dashboard-teams-product-engineering-d91ac6c7' || world?.installation.id!=='studio' ||
        world.session.installationId!=='studio' || world.access.registries.get(team)?.mode!=='included' ||
        keys?.length!==1 || keys[0]?.id!=='build-key' || keys[0].repository!=='workbench/web' || keys[0].revokedAt)
      throw Error('Expected Product Engineering registry and an active Workbench key');
    const initial=await Promise.all([inspect(web,''),inspect(nav,prefix)]);
    const cells=(baseline ??= JSON.parse(readFileSync('design/ui-approved.json','utf8')).cells);
    if (compare(...initial).length || !(await lightSamples(web,nav,prefix,initial)).every(t=>semanticHash(t)===cells[source+'/1440/light']?.semantics))
      throw Error('Incorrect team entry');
  }
  for (const step of action.via ?? []) {
    const key='screen' in step ? step.screen : step.path;
    const target='screen' in step ? catalog.screens[step.screen]!.url! : step.path;
    const resize=source==='managed-app-resize-verified';
    const picker=step.region==='page';
    const team=picker?'fractalsynapse':target.split('/')[3];
    if (!world?.teams.some(t=>t.slug===team && t.role==='owner') ||
        (world.change?.plan.scope.teamId && world.change.plan.scope.teamId!==team))
      throw Error('Missing owner scope for '+key);
    if (picker) {
      if (world.scenario!=='destination' || world.installation.role!=='hub' ||
          !world.spokes.some(s=>s.id==='fractal-studio' && s.state==='succeeded') ||
          !target.startsWith('/marketplace')) throw Error('Invalid signed-in marketplace context');
    } else if (action.label==='Backups') {
      const job=world.change?.operation;
      const mode=world.scenario.slice('service-'.length);
      const expected=['rolled-back','verified'].includes(mode)?'rollback_images':
        ['checkpoint','backed-up'].includes(mode)?'create_checkpoint':'restore';
      if (!world.scenario.startsWith('service-') || team!=='product-engineering' ||
          job?.state!=='succeeded' || job.action!==expected || job.planId!=='worker-'+mode ||
          job.scope.teamId!==team || job.scope.appId!==team+'-starter-worker' || job.scope.environment!=='staging')
        throw Error('Missing verified Starter Worker maintenance');
    } else if (resize) {
      const change=world.change;
      if (world.scenario!=='managed' || team!=='product-engineering' || change?.plan.id!=='managed-resize' ||
          change.operation?.state!=='succeeded' ||
          change.operation.planId!==change.plan.id || change.approval?.digest!==change.plan.digest ||
          change.plan.scope.appId!==team+'-team-keycloak' || change.plan.scope.environment!=='production' ||
          change.plan.serviceMemoryChange?.service!=='keycloak' || change.plan.serviceMemoryChange.memoryMiB!==1536)
        throw Error('Missing verified memory change');
    } else if (world.scenario==='managed' && !action.previousDestination &&
        (source==='managed-app-review' || source==='managed-app-provider-review')) {
      const provider=source==='managed-app-provider-review';
      const slug=provider?'treedx':'research-library';
      const change=world.change;
      if (team!=='product-engineering' || target.split('?')[0]!=='/dashboard/teams/'+team+'/apps/'+slug+'/environments/production/configuration' ||
          !world.apps.some(app=>app.slug===slug && app.teamId===team && app.id===change?.plan.scope.appId) ||
          change?.plan.id!==(provider?'managed-provide':'10000000-0000-4000-a000-000000000001') ||
          change.plan.scope.environment!=='production' || change.plan.action!=='deploy' ||
          change.plan.blockers.length || change.operation || change.approval)
        throw Error('Wrong configuration review for '+key);
    } else if (world.scenario==='managed' && action.hubRelease) {
      if (team!=='product-engineering' || visited.length<5 || world.installation.role!=='spoke')
        throw Error('Missing verified team release handoff');
    } else if (world.scenario==='managed' && ['Resume TreeSeed install','Back to saved install','Open Shared Identity setup'].includes(action.label)) {
      const library=team+'-research-library';
      const acquisition=world.appRecords.sources.get(library);
      const selected=world.deployments.environments.get(library)?.find(e=>e.name==='production');
      const hosting=world.access.byTeam.get(team!)?.find(c=>c.id==='railway');
      const provider=world.change?.operation;
      if (team!=='product-engineering' || selected?.state!=='unconfigured' || selected.applied || selected.webUrl ||
          acquisition?.kind!=='acquisition' || acquisition.releaseId!=='treeseed-0.1.0' ||
          hosting?.status!==(source==='managed-app-hosting-repair'?'expired':'verified') ||
          (source==='managed-app-provider-ready' && (provider?.state!=='succeeded' || provider.planId!=='managed-provide' ||
            provider.scope.appId!==team+'-treedx' || provider.scope.environment!=='production')) ||
          (source?.startsWith('managed-app-identity-') && world.services.catalog.some(c=>c.capability==='identity')))
        throw Error('Unexpected saved TreeSeed installation');
    } else if (action.destination==='managed-app-hosting-repair') {
      const connection=world.access.byTeam.get(team!)?.find(item=>item.id==='railway');
      if (source!=='managed-app-hosting-blocked' || world.installation.role!=='spoke' ||
          team!=='product-engineering' || connection?.status!=='expired' ||
          connection.railwayAccess?.method!=='workspace_token' || world.access.reviews.size)
        throw Error('Expected expired workspace token before repair');
    } else if (action.starterImport==='reopen') {
      const draft=world.appRecords.sources.get('product-engineering-starter-web');
      if (source!=='managed-app-starter-review' || world.scenario!=='managed' || team!=='product-engineering' ||
          draft?.kind!=='starter' || draft.repository!=='platfolio-fixtures/research-web' ||
          !world.editions.receipts.some(r=>r.id==='starter-web' && r.teamId===team && r.releaseId===draft.releaseId))
        throw Error('Wrong starter import source');
    } else if (action.label==='Start from the Starter Web receipt') {
      if (source!=='managed-app-catalog' || world.scenario!=='managed' || world.installation.role!=='spoke' ||
          team!=='product-engineering' || !world.editions.receipts.some(receipt=>receipt.teamId===team &&
            receipt.id==='starter-web' && receipt.version==='0.1.0' && receipt.pin.kind==='source'))
        throw Error('Missing team starter receipt');
    } else if (action.serviceEvent==='realm-unconfigured') {
      if (team!=='product-engineering' || world.services.realm?.state!=='ready' ||
          !world.services.catalog.some(c=>c.id==='team-keycloak' && c.publicationState==='published') ||
          !world.deployments.environments.get(team+'-research-library')?.some(e=>e.name==='production' &&
            e.state==='unconfigured' && !e.applied)) throw Error('Unexpected publication or deployment');
    } else if (action.serviceEvent==='identity-renamed') {
      if (source!=='managed-app-dependencies' || team!=='product-engineering' ||
          !world.apps.some(a=>a.teamId===team && a.slug==='team-keycloak' && a.displayName==='Shared Identity Smoke'))
        throw Error('Missing renamed service');
    } else if (action.serviceEvent==='alternative-connected') {
      if (world.scenario!=='managed' || !world.services.bindings.some(b=>b.serviceId==='archives' && b.state==='requested') ||
          !world.services.bindings.some(b=>b.serviceId==='treedx' && b.state==='ready'))
        throw Error('The alternative must retain the pending Archives request');
    } else if (world.scenario==='managed' && !action.previousDestination) {
      const env='/dashboard/teams/'+team+'/apps/research-library/environments/production';
      const job=world.change?.operation;
      if (!world.apps.some(app=>app.teamId===team && app.slug==='research-library') || !target.startsWith(env) ||
          (source!=='managed-app-dependencies' && (!job || job.planId!==world.change?.plan.id ||
            job.scope.appId!==team+'-research-library' || job.scope.environment!=='production' ||
            job.state!==(source==='managed-app-rotation-retry'?'failed':'succeeded'))))
        throw Error('Wrong managed installation or deployment for '+key);
    }
    const views=await Promise.all([web,nav].map(async (page,i)=>{
      const base=i?prefix:'';
      const origin=new URL(page.url()).origin;
      if (picker && !visited.length) {
        const release=source==='marketplace-starter-web-releases-0-1-0-deploy-f6c59171'?'starter-web/releases/0.1.0':'workbench/releases/0.4.0';
        const path='/marketplace/'+release+'/deploy';
        const form=page.locator('main form:has(select[name=workspace])');
        if (page.url()!==origin+base+path || await form.getAttribute('action',{timeout:3000})!==path ||
            await form.locator('option[value="fractalsynapse/fractal-studio"]').count()!==1)
          throw Error('Wrong initial release or workspace');
      }
      const region=page.locator('[data-region="'+step.region+'"]');
      const root=action.promotionReview && step.link==='View deployment'
        ? region.locator('ul.deployment-history > li')
          .filter({has:page.getByText('Release ccccccc',{exact:true})})
          .filter({has:page.locator('.status-chip[data-tone=success]').and(page.getByText('Verified',{exact:true}))})
        : region;
      const link=root.getByRole('link',{name:step.link,exact:true}).filter({visible:true});
      if (await link.count()!==1 || await link.getAttribute('href')!==target)
        throw Error('Missing or ambiguous intermediate link '+step.link+' to '+key+' found '+
          JSON.stringify(await link.evaluateAll(links=>links.map(a=>a.getAttribute('href')))));
      const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
      if (response?.status()!==200 || page.url()!==origin+base+target || await page.locator('[data-preview-error]').count())
        throw Error('Unexpected intermediate destination '+key);
      await page.locator('astro-island[client="load"][ssr]').first().waitFor({state:'detached',timeout:5000});
      await page.mouse.move(0,0);
      await page.evaluate(async()=>{await document.fonts.ready});
      return inspect(page,base);
    }));
    const differences=compare(views[0]!,views[1]!);
    if (differences.length) throw Error('Intermediate UI mismatch on '+key+': '+JSON.stringify(differences[0]));
    if (inspectingRegistry) {
      const cells=(baseline ??= JSON.parse(readFileSync('design/ui-approved.json','utf8')).cells);
      const samples=await lightSamples(web,nav,prefix,[views[0]!,views[1]!]);
      if (![key,'dashboard-teams-fractalsynapse-connections-spoke-9ce4a7ef'].every(k=>
          samples.every(t=>semanticHash(t)===cells[k+'/1440/light']?.semantics))) throw Error('Incorrect connections inventory');
    }
    visited.push(key);
  }
  if (action.deploymentFilters) {
    if (!source || world?.installation.role!=='spoke') throw Error('Missing deployment filter context');
    const [collection,query]=catalog.screens[source]!.url!.split('?');
    const values={appId:'',environment:'',state:'',...Object.fromEntries(new URLSearchParams(query))};
    for (const [name,value] of Object.entries(action.deploymentFilters)) {
      const from=new URLSearchParams(values);
      Reflect.set(values,name,value);
      const to=collection+'?'+new URLSearchParams(values);
      const views=await Promise.all([web,nav].map(async(page,i)=>{
        const base=i?prefix:'';
        const address=new URL(page.url());
        const form=page.getByRole('form',{name:'Deployment filters',exact:true});
        if (address.pathname!==base+collection || await form.count()!==1) throw Error('Wrong deployment collection');
        for (const [field,expected] of from) {
          if (await form.locator('select[name='+field+']').inputValue({timeout:3000})!==expected)
            throw Error('Wrong initial filter '+field);
        }
        const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),
          form.locator('select[name='+name+']').selectOption(value,{timeout:3000})]);
        if (response?.status()!==200 || response.request().method()!=='GET' || response.request().redirectedFrom() ||
            page.url()!==address.origin+base+to || await page.locator('[data-preview-error]').count())
          throw Error('Incorrect deployment filter submission '+name);
        await page.locator('astro-island[client="load"][ssr]').first().waitFor({state:'detached',timeout:5000});
        for (const [field,expected] of Object.entries(values)) {
          if (await form.locator('select[name='+field+']').inputValue({timeout:3000})!==expected)
            throw Error('Filter lost '+field);
        }
        await page.mouse.move(0,0);
        await page.evaluate(async()=>{await document.fonts.ready});
        return inspect(page,base);
      }));
      const differences=compare(views[0]!,views[1]!);
      if (differences.length) throw Error('Deployment results differ '+JSON.stringify(differences[0]));
      visited.push(to);
    }
  }
  // A POST can change state without changing either the address or heading.
  // Require exact unique approved trees on BOTH sides of such a transition.
  const url = catalog.screens[action.destination]?.url;
  let beforeHashes: string[] | undefined;
  if (action.replaceRelay) {
    if (!source || world?.scenario!=='admin-relay' || world.owner?.relay.host!=='smtp.studio.example' ||
        world.owner.relay.state!=='ready' || world.owner.jobs.size || world.installation.id!=='studio')
      throw Error('Unexpected replacement relay scope');
    const initial=await Promise.all([inspect(web,''),inspect(nav,prefix)]);
    const protectedHash=semanticHash((await lightSamples(web,nav,prefix,initial))[1]);
    const reference=(baseline ??= JSON.parse(readFileSync('design/ui-approved.json','utf8')).cells);
    if (protectedHash!==reference[source+'/1440/light']?.semantics) throw Error('Wrong relay editor');
    const {isolate}=await import('./reach.ts');
    await isolate(nav,'synthetic-password');
    if (compare(await inspect(web,''),await inspect(nav,prefix)).length) throw Error('Unpaired relay drafts');
    await nav.locator('[data-smtp-settings] input[name=password]').evaluate((f:HTMLInputElement)=>{f.readOnly=true});
    visited.push(source,protectedHash,'/dashboard/operations/verify-mail-1?from=administration');
  }
  if (action.verifyRelay) {
    if (!source || world?.owner?.setup.currentStep!=='verify_mail' || world.owner.relay.state!=='unconfigured')
      throw Error('Expected first relay verification');
    const password=(page:Page)=>page.locator('[data-smtp-settings] input[name=password][type=password]');
    if (!await password(web).isEditable() || await password(web).inputValue()!=='example-only' ||
        await password(nav).isEditable() || await password(nav).inputValue()!=='example-only')
      throw Error('Unexpected initial relay inputs');
    const initial=await Promise.all([inspect(web,''),inspect(nav,prefix)]);
    const reference=(baseline ??= JSON.parse(readFileSync('design/ui-approved.json','utf8')).cells);
    const hashes=(await lightSamples(web,nav,prefix,initial)).map(semanticHash);
    if (hashes[1]!==reference[source+'/1440/light']?.semantics) throw Error('Unexpected protected setup entry');
    await password(web).blur();
    const {isolate}=await import('./reach.ts');
    await isolate(nav,'synthetic-password');
    const differences=compare(await inspect(web,''),await inspect(nav,prefix));
    await password(nav).evaluate((field:HTMLInputElement)=>{field.readOnly=true});
    if (differences.length) throw Error('Unexpected relay input discrepancy '+JSON.stringify(differences[0]));
    for(const page of [web,nav]) {
      const port=page.locator('[data-smtp-settings] input[name=port]');
      await port.fill('587');
      if (await page.getByLabel('Encryption',{exact:true}).isVisible()) throw Error('Expected automatic STARTTLS');
    }
  }
  if (source && action.diskHold && catalog.screens[source]?.url===url) {
    const initial=await Promise.all([inspect(web,''),inspect(nav,prefix)]);
    if (compare(...initial).length) throw Error('Removal scope differs before submission');
    beforeHashes=(await lightSamples(web,nav,prefix,initial)).map(semanticHash);
    const siblings=Object.keys(catalog.screens).filter(k=>catalog.screens[k]!.url===url);
    const reference=(baseline ??= JSON.parse(readFileSync('design/ui-approved.json','utf8')).cells);
    if (!beforeHashes.every(hash=>uniqueState(source,siblings,reference,hash))) throw Error('Wrong disk hold entry');
  }
  if (source && (action.dnsChoice || action.resourceObservation || action.refundObservation || action.cancelLaunchGrant || action.launchConsent || action.control?.name==='Retry cold redeploy' || action.serviceEvent || action.kind==='submit' || action.reviewDraft || action.restartReplacement || action.removalStep || action.ballotStep || action.openSwitcher || action.agentStep || action.watchRemoval || action.watchDeployment || action.watchLifecycle || action.progressEvent || action.reviewObservation) && source!==action.destination &&
      url && catalog.screens[source]?.url===url && !action.expectedState && (!action.expectedHeading || action.control?.name==='Retry cold redeploy' || action.watchLifecycle || action.progressEvent || action.reviewObservation)) {
    const initial = await Promise.all([inspect(web,''),inspect(nav,prefix)]);
    if (!compare(...initial).length)
      beforeHashes = (await lightSamples(web,nav,prefix,initial)).map(semanticHash);
  }
  if (action.label==='Review the latest point after policy verification' || action.label==='Verify registry connection' || action.control?.name==='Review identity replacement' || action.dependencyVisit || action.accessStep==='queue' || action.resumeObservation || action.composeDeployment || action.receiptEvent || action.receiptCopy || action.repositoryConflict || action.requestWorkerCode || action.supportVisit || action.workerEvent || action.domainVisit || action.editionLink || action.editionDraft || action.packageDraft || action.composeDraft || action.settingReview || action.settingStep || action.uploadChoice || action.grantLoss || action.importExpired || action.buildStep || action.saveListing || action.studioPull || action.integrationPlan || action.feeSettlement || action.resumeHub || action.exactLink || action.providerNotice || action.sourceNotice || action.sellerNotice || action.settingNotice || action.ownerObservation || action.decisionNotice || action.agentNotice) {
    const initial=await Promise.all([inspect(web,''),inspect(nav,prefix)]);
    const mismatch=compare(...initial);
    if (action.ownerObservation && !observationDetails(action.ownerObservation).recovery) {
      const observation=observationDetails(action.ownerObservation);
      const section=observation.source==='admin-hub'?1:2;
      const expected={path:'@content/div:1/section:'+section+'/form:1/label:3/input:1',field:'controls',
        web:'type=password name=password required=',design:'type=password name=password readonly= required='};
      if (!source || catalog.screens[source]?.scenario!==observation.source ||
          JSON.stringify(mismatch)!==JSON.stringify([expected])) throw Error('Unexpected owner entry '+JSON.stringify(mismatch[0]));
      const samples=await lightSamples(web,nav,prefix,initial);
      const reference=(baseline ??= JSON.parse(readFileSync('design/ui-approved.json','utf8')).cells);
      const siblings=Object.keys(catalog.screens).filter(id=>catalog.screens[id]?.url===catalog.screens[source]?.url);
      if (!uniqueState(source,siblings,reference,semanticHash(samples[1]))) throw Error('Unrecognized owner settings');
      const {isolate}=await import('./reach.ts');
      await isolate(nav,'synthetic-password');
      const isolated=await Promise.all([inspect(web,''),inspect(nav,prefix)]);
      beforeHashes=isolated.map(semanticHash);
      if (compare(...isolated).length || beforeHashes[0]!==beforeHashes[1]) throw Error('Owner entry differs after SMTP isolation');
    } else {
    if (!source || mismatch.length) throw Error('Unequal link source '+source+' '+JSON.stringify(mismatch[0]));
    beforeHashes=(await lightSamples(web,nav,prefix,initial)).map(semanticHash);
    const signature=(baseline ??= JSON.parse(readFileSync('design/ui-approved.json','utf8')).cells)[source+'/1440/light']?.semantics;
    if (!signature || !beforeHashes.every(h=>h===signature)) throw Error('Unexpected link source '+source);
    }
  }
  if (action.checkpointReview || action.retainedStep) {
    if (!source) throw Error('No lifecycle source');
    const initial=await Promise.all([inspect(web,''),inspect(nav,prefix)]);
    if (compare(...initial).length) throw Error('Unequal Workbench lifecycle entry');
    beforeHashes=(await lightSamples(web,nav,prefix,initial)).map(semanticHash);
    const signature=(baseline ??= JSON.parse(readFileSync('design/ui-approved.json','utf8')).cells)[source+'/1440/light']?.semantics;
    if (!signature || !beforeHashes.every(h=>h===signature)) throw Error('Unrecognized lifecycle history '+source);
  }
  const renewal=action.scheduledReview==='plan' || action.destination==='fractal-credit-review-50';
  if (renewal) {
    const pending=action.scheduledReview==='plan';
    const sub=world?.commerce.subscriptions[0];
    const initial=await Promise.all([inspect(web,''),inspect(nav,prefix)]);
    if (!source || !sub || world?.commerce.teamId!=='fractalsynapse' ||
        sub.status!==(pending?'pending':'active') || sub.capacity!==(pending?0:50) || sub.nextCapacity!==50 ||
        sub.revision!==1 || compare(...initial).length) throw Error('Incorrect renewal entry');
    beforeHashes=(await lightSamples(web,nav,prefix,initial)).map(semanticHash);
  }
  if (action.retainRecord) {
    if (!source || source!==action.destination || !url) throw Error('Wrong retained record');
    const initial=await Promise.all([inspect(web,''),inspect(nav,prefix)]);
    if (compare(...initial).length) throw Error('Different starting records');
    beforeHashes=(await lightSamples(web,nav,prefix,initial)).map(semanticHash);
    if (action.retainRecord==='payment') for (const page of [web,nav]) {
      if (!await page.getByText('pf-1059',{exact:true}).isVisible() ||
          !await page.getByText('active · Through 2027-04-01 UTC',{exact:true}).isVisible())
        throw Error('Missing renewed PF-1059 term');
    }
  }
  if (action.dnsProbe && world?.domains.workspace && action.dnsProbe==='issuing') {
    if (!source) throw Error('Missing DNS source');
    await Promise.all([checkPending(web,world,source),checkPending(nav,world,source)]);
  }
  const planId='redeploy-studio-web-staging';
  const filteredReturn='?'+new URLSearchParams({from:url??''});
  async function pairedLink(label:string,target:string,scopeByHref=false) {
    await Promise.all(([ [web,''],[nav,prefix] ] as const).map(async ([page,base])=>{
      const links=page.getByRole('link',{name:label,exact:true});
      const link=scopeByHref?links.and(page.locator('main a[href="'+target+'"]')):links;
      const from=new URL(page.url());
      const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
      if (response?.status()!==200 || response.request().method()!=='GET' || response.request().redirectedFrom() ||
          page.url()!==from.origin+base+target || await page.locator('[data-preview-error]').count())
        throw Error('Wrong '+label+' navigation '+page.url());
      if (renewal && world?.scenario==='commerce-development-contributor') {
        // Restore the same indexed profile section after returning from review.
        await page.locator('#contributor').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
      }
    }));
    const differences=compare(await inspect(web,''),await inspect(nav,prefix));
    if (differences.length) throw Error('Unequal '+label+' state '+JSON.stringify(differences[0]));
    visited.push(target);
  }
  if (action.accountStep==='offline') await pairedLink('Reset password','/dashboard/account/password');
  if (action.privateTeam) {
    if (action.privateTeam==='accept') {
      if (world?.scenario!=='continue-to-app' || world.teams.some(t=>t.id==='fractalsynapse') ||
          !world.invitations.some(i=>i.id==='welcome' && i.teamId==='fractalsynapse' &&
            i.status==='pending' && i.address===world.session.verifiedPrimaryEmail)) throw Error('Missing verified invitee');
    } else if (world?.scenario!=='spoke' || !world.teams.some(t=>t.id==='product-engineering' && t.role==='owner'))
      throw Error('Missing private team owner');
    if (action.privateTeam==='deployment')
      await pairedLink('Open Staging','/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging',true);
  }
  if (action.returnAfterRedeploy) {
    const change=world?.change;
    if (!url || !beforeHashes || !change || change.plan.id!==planId || change.plan.action!=='redeploy' ||
        change.operation || change.approval || change.plan.blockers.length || !change.plan.expected?.digest)
      throw Error('Expected pending retained pin');
    await pairedLink('Review plan','/dashboard/changes/'+planId+filteredReturn);
    for (const page of [web,nav])
      if (!await page.getByRole('link',{name:'Return to deployments',exact:true}).isVisible() ||
          !(await page.locator('main').innerText()).includes(change.plan.expected.digest))
        throw Error('Missing review return or pin');
  }
  if (action.adminMenu) {
    if (!source || world?.installation.role!=='spoke' || url!=='/dashboard/administration')
      throw Error('Expected private administration');
    const initial=await Promise.all([inspect(web,''),inspect(nav,prefix)]);
    const samples=await lightSamples(web,nav,prefix,initial);
    const reference=(baseline ??= JSON.parse(readFileSync('design/ui-approved.json','utf8')).cells);
    const siblings=Object.keys(catalog.screens).filter(key=>catalog.screens[key]!.url===url);
    if (!uniqueState(source,siblings,reference,semanticHash(samples[1]))) throw Error('Unexpected account menu source');
    const {isolate}=await import('./reach.ts');
    await isolate(nav,'synthetic-password');
    if (compare(await inspect(web,''),await inspect(nav,prefix)).length) throw Error('Administration differs at entry');
    if (action.adminMenu==='open') {
      const left=await follow(web,'',action,receipt,reports,world);
      const right=await follow(nav,prefix,action,receipt,reports,world);
      if ([left,right].some(r=>r.status!=='account opened') || compare(await inspect(web,''),await inspect(nav,prefix)).length)
        throw Error('Account menu mismatch');
      // Restore the one fixture-only attribute removed for the paired comparison.
      await nav.locator('[data-smtp-settings] input[name=password]').evaluate((el:HTMLInputElement)=>{el.readOnly=true});
      const final=await lightSamples(web,nav,prefix,await Promise.all([inspect(web,''),inspect(nav,prefix)]));
      if (!uniqueState(action.destination,siblings,reference,semanticHash(final[1]))) throw Error('Wrong open menu');
      left.status=right.status='reached';
      return {web:left,design:right,differences:0,passed:true,examples:undefined,destinationAudit:undefined};
    }
  }
  if (action.vaultStep) {
    const {prepareVault}=await import('./vault.ts');
    if (!source || !url || !world) throw Error('Missing setup source');
    const initial=await Promise.all([inspect(web,''),inspect(nav,prefix)]);
    const hashes=(await lightSamples(web,nav,prefix,initial)).map(semanticHash);
    const reference=(baseline ??= JSON.parse(readFileSync('design/ui-approved.json','utf8')).cells);
    const siblings=Object.keys(catalog.screens).filter(id=>catalog.screens[id]!.url===url);
    if (compare(...initial).length || !hashes.every(hash=>uniqueState(source,siblings,reference,hash)))
      throw Error('Unexpected initial vault step');
    await prepareVault(web,nav,action.vaultStep,world);
  }
  const tokenCheck=action.destination==='dashboard-teams-workspace-connections-railway-token-discovery-confirm-122a879a';
  if (tokenCheck && (source!=='dashboard-teams-workspace-connections-railway-token-discovery-entry-961d7a74' ||
      world?.scenario!=='access-token' || world.access.reviews.size ||
      world.access.byTeam.get('product-engineering')?.find(row=>row.id==='railway')?.status!=='pending'))
    throw Error('Check token must start before workspace review');
  const blockedRelease=action.destination==='publishing-tagged-compose-blocked';
  const priorRelease=blockedRelease && world ? structuredClone([world.editions.releases,world.editions.listings]):undefined;
  // Both browser journeys start together. Only the web lane drives the World
  // passed to follow. Its worker must commit before either lane checks the
  // shared postconditions, even if the design server completes first.
  if ((action.accessStep==='approve' || action.accessStep==='deny') && (!world || world.scenario!=='service-review' ||
      !authorizedBinding(world,'requested'))) throw Error('Expected a single pending Workbench binding');
  const priorPair=action.pairingApproval && world?structuredClone(world.admin.pairing):undefined;
  const priorBudget=action.shortlistLink && world?structuredClone(world.commerce.budget):undefined;
  if (action.discloseOwner || action.ownerReport) {
    const provider=action.discloseOwner??(action.ownerReport==='runner'?'sandbox-runner':'sandbox-railway');
    const initial=await Promise.all([inspect(web,''),inspect(nav,prefix)] as const);
    const pins=(baseline ??= JSON.parse(readFileSync('design/ui-approved.json','utf8')).cells);
    const siblings=Object.keys(catalog.screens).filter(key=>catalog.screens[key]?.url===catalog.screens[source!]?.url);
    if (!source || world?.scenario!=='launch-ready' || compare(...initial).length ||
        !isDeepStrictEqual(visited,sandboxVisits(provider).slice(0,2))) throw Error('Missing first sign-in history');
    for (const sample of await lightSamples(web,nav,prefix,initial)) {
      const hash=semanticHash(sample);
      if (!siblings.every(k=>pins[k+'/1440/light']?.semantics) ||
          !sandboxMatches(provider,source,siblings.filter(k=>pins[k+'/1440/light']?.semantics===hash)))
        throw Error('Wrong initial provider record');
    }
    visited.push(source);
  }
  const webResult=follow(web, '', action, receipt, reports, world,undefined,document=>{web=document;});
  const [left, right] = await Promise.all([
    webResult,
    follow(nav, prefix, action, receipt, reports, world, action.observeThrough || action.saveListing || action.studioPull || action.integrationPlan ? webResult : undefined),
  ]);
  if (action.integrationReview==='release-changed') {
    const item=world?.editions.submissions.find(s=>s.id==='pending');
    if (!world?.editions.refreshed || item?.status!=='in_review' || item.releaseId ||
        item.bundleDigest!==world.editions.invalidatedDigest) throw Error('Stale decision altered the release');
  }
  if (action.pairingApproval) {
    if (!priorPair || !world || priorPair.state!=='pending' || priorPair.hubTeamId!=='fractalsynapse' ||
        priorPair.spokeId!=='studio-sandbox' || !world.spokes.some(row=>row.id===priorPair.spokeId) ||
        !isDeepStrictEqual(world.admin.pairing,{...priorPair,state:'approved'}))
      throw Error('Workspace pairing did not retain its reviewed key and owner');
    for (const page of [web,nav]) {
      if (!await page.getByText('Marketplace access approved. Return to the private workspace tab.',{exact:true}).isVisible() ||
          await page.getByRole('button',{name:'Approve marketplace access'}).count())
        throw Error('Missing marketplace-only approval');
    }
    visited.push('fractalsynapse:studio-sandbox:approved');
  }
  if (action.shortlistLink) {
    if (!world || !priorBudget || world.commerce.teamId!=='northstar-studio' || priorBudget.paidCredits!==0 ||
        !isDeepStrictEqual(priorBudget,world.commerce.budget)) throw Error('Lost Northstar credit balance');
    visited.push('northstar-studio:guided-custom-domains');
  }
  if (tokenCheck) {
    const [pending]=world!.access.reviews.values();
    if (!pending || world!.access.reviews.size!==1 || pending.teamId!=='product-engineering' ||
        pending.review.workspaceName!=='Internal Platfolio' || pending.review.action!=='connect' ||
        world!.access.byTeam.get('product-engineering')?.find(row=>row.id==='railway')?.status!=='pending')
      throw Error('Token check saved or lost the pending workspace review');
    for (const page of [web,nav]) {
      const confirm=page.getByRole('form',{name:'Confirm Railway workspace',exact:true});
      if (await confirm.locator('[name=reviewId]').inputValue()!==pending.review.id ||
          await confirm.locator('[name=digest]').inputValue()!==pending.review.digest)
        throw Error('Token check changed the review identity');
    }
    visited.push('railway-token-review:pending');
  }
  if (blockedRelease) {
    const validSource=action.registryRefusal
      ? source==='publishing-tagged-compose' && world?.scenario==='edition-hub-tagged' && world.editions.pullRefused
      : source===action.destination && world?.scenario==='edition-hub-tagged-blocked';
    if (!world || !validSource || world.change ||
        !isDeepStrictEqual(priorRelease,[world.editions.releases,world.editions.listings]) ||
        !('registryBlocker' in left && 'registryBlocker' in right && left.registryBlocker===right.registryBlocker))
      throw Error('Registry rejection changed the listing or created a review');
    const errors=await Promise.all([inspect(web,''),inspect(nav,prefix)]);
    const mismatch=compare(...errors);
    if (mismatch.length) throw Error('Unpaired release rejection '+JSON.stringify(mismatch[0]));
    visited.push('draftRelease:422',semanticHash(errors[0]),semanticHash(errors[1]));
    for (const page of [web,nav]) {
      const start=page.url();
      const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),
        page.getByRole('button',{name:'Find Git tags',exact:true}).click({timeout:3000})]);
      if (response?.status()!==200 || response.request().method()!=='GET' || response.request().redirectedFrom() ||
          page.url()!==start || await page.locator('main [role=alert]').count() || world.change ||
          !isDeepStrictEqual(priorRelease,[world.editions.releases,world.editions.listings]))
        throw Error('Tag discovery failed to restore the original editor '+page.url());
    }
  }
  async function returnFromReceipt(url:string) {
    // Hold the receipt before its 600 ms continuation while comparing both documents.
    await Promise.all([web,nav].map(async page=>{
      await page.mouse.move(0,0);
      await page.clock.runFor(32);
      const next=await page.locator('[data-operation-progress]').getAttribute('data-next',{timeout:3000});
      if (next!==url) throw Error('Wrong setup continuation '+next);
    }));
    const receiptDiff=compare(await inspect(web,''),await inspect(nav,prefix));
    if (receiptDiff.length) throw Error('Setup receipt mismatch '+JSON.stringify(receiptDiff[0]));
    await pairedLink('Return to setup',url);
  }
  if (action.vaultStep) {
    const first=action.vaultStep==='initialize';
    const owner=world?.owner;
    const receipt=owner?.jobs.get(action.vaultStep+'-vault-1');
    if (!url || !owner || owner.jobs.size!==1 || receipt?.state!=='succeeded' ||
        receipt.action!==action.vaultStep+'_vault' || owner.setup.vault!==(first?'sealed':'ready') ||
        owner.setup.currentStep!==(first?'prepare_vault':'connect_services') ||
        ![left,right].every(r=>r.status==='vault receipt'))
      throw Error('Invalid vault operation or verification result');
    await returnFromReceipt(url);
    const expected=first?'Save the vault recovery file':'Connect services';
    for (const page of [web,nav]) {
      await page.locator('astro-island[ssr]').first().waitFor({state:'detached',timeout:5000});
      if (await page.locator('main h1').innerText()!==expected ||
          (action.expectedHeading && action.expectedHeading!==expected)) throw Error('Unexpected next setup step');
    }
    left.path=right.path=url;
    left.heading=right.heading=expected;
    visited.push('setup:'+action.vaultStep);
  }
  if (action.verifyRelay) {
    const owner=world?.owner;
    if (!url || !owner || owner.setup.mail!=='ready' || owner.setup.currentStep!=='prepare_vault' ||
        owner.relay.port!==587 || owner.relay.transport!=='starttls' || owner.relay.state!=='ready' ||
        owner.jobs.size!==1 || owner.jobs.get('verify-mail-1')?.state!=='succeeded' ||
        ![left,right].every(r=>r.status==='relay verified'))
      throw Error('Unexpected saved relay or operation');
    await returnFromReceipt(url);
    for(const page of [web,nav]) {
      await page.locator('astro-island[ssr]').first().waitFor({state:'detached',timeout:5000});
      if ((await page.locator('main h1').innerText()).trim()!==action.expectedHeading)
        throw Error('Expected vault preparation after mail verification');
    }
    left.path=right.path=url;
    left.heading=right.heading=action.expectedHeading!;
    visited.push('setup:relay');
  }
  if (action.setupChoice) {
    const enroll=action.setupChoice!=='defer';
    const setup=world?.owner?.setup;
    const outage=action.setupChoice==='outage';
    if (!beforeHashes || !url || !source || !setup || setup.currentStep!==(outage?'connect_services':'ready') || setup.required!==outage ||
        setup.vault!=='ready' || setup.registry!=='ready' || setup.mail!=='ready' ||
        setup.marketplace!==(outage?'failed':enroll?'connected':'unconnected') || world?.owner?.jobs.size!==Number(enroll) ||
        ![left,right].every(r=>r.status==='setup saved') || compare(await inspect(web,''),await inspect(nav,prefix)).length)
      throw Error('Unexpected service settings or receipt');
    if (enroll) {
      const job=world?.owner?.jobs.get('enroll-marketplace-1');
      if (job?.action!=='enroll_marketplace' || job.state!==(outage?'failed':'succeeded') || job.scope.installationId!=='studio' ||
          job.evidence.length!==1 || job.evidence[0]?.source!=='provider' || job.evidence[0]?.result!==(outage?'failed':'verified'))
        throw Error('Missing enrollment operation');
      await pairedLink('Return to setup',url);
    }
    if (outage) {
      for (const page of [web,nav]) {
        if (!await page.getByRole('button',{name:'Retry marketplace connection',exact:true}).isVisible() ||
            !await page.getByText('Platfolio could not verify the marketplace connection. Retry from setup or connect later.',{exact:true}).isVisible())
          throw Error('Missing actionable enrollment failure');
      }
      left.heading=right.heading=await web.locator('main h1').innerText();
    } else {
      for (const page of [web,nav]) {
        const team=page.locator('.setup-marketplace-team');
        if (enroll ? !(await team.innerText({timeout:3000})).includes('fractalsynapse') : await team.count()!==0)
          throw Error('Wrong connected hub team');
      }
      for (const page of [web,nav]) {
        if (await page.locator('main h1').innerText()!=='Your workspace is ready') throw Error('Setup did not finish');
      }
      left.heading=right.heading='Your workspace is ready';
    }
    visited.push('setup:'+action.setupChoice);
    left.path=right.path=url;
  }
  if (action.returnAfterRedeploy) {
    const change=world?.change;
    if (!url || !change || change.operation?.state!=='succeeded' || change.operation.planId!==planId ||
        change.operation.blockers.length || change.environment?.applied?.digest!==change.plan.expected?.digest ||
        ![left,right].every(r=>r.status==='redeployment verified') ||
        compare(await inspect(web,''),await inspect(nav,prefix)).length)
      throw Error('Wrong scoped redeployment '+JSON.stringify([left,right]));
    await pairedLink('Return to deployments',url);
    left.path=right.path=url;
  }
  if (action.reviewRailway) {
    const connection=world?.access.byTeam.get('product-engineering')?.find(c=>c.id==='railway');
    if (world?.access.reviews.size || connection?.status!=='verified' ||
        connection.railwayAccess?.workspaceName!=='Internal Platfolio' ||
        connection.railwayAccess.method!=='workspace_token') throw Error('Replacement not persisted');
    for (const page of [web,nav]) {
      const summary=await page.locator('main').innerText();
      if (!summary.includes('Verified') || !summary.includes('Internal Platfolio') ||
          summary.includes('example-only-workspace')) throw Error('Unexpected Railway replacement receipt');
    }
  }
  if (action.grantTask) {
    for(const [page,result] of [[web,left],[nav,right]] as const) {
      if(result.status!=='reached' || !('requests' in result) || result.requests?.join(',')!=='303,200')
        throw Error('Grant submission mismatch '+JSON.stringify(result));
      if(action.grantTask==='invite') {
        const grant=page.locator('.grant-list li').filter({has:page.getByText('jordan@example.test',{exact:true})});
        if(!await grant.isVisible() || !await grant.getByText('member',{exact:true}).isVisible() ||
           !await page.getByText('Invitation created',{exact:true}).isVisible()) throw Error('Invitation missing');
      } else if (action.grantTask==='recover' && !(await page.locator('main').innerText()).includes('alex@example.test'))
        throw Error('Expected grant recovery for Alex');
    }
  }
  if (task==='save') {
    if (!world || world.priorities.personal!==0 || world.priorities.allocations.get('guided-custom-domains')!==7 ||
        world.priorities.allocations.get('dns-alert')!==2 || world.commerce.budget.usable!==141 ||
        ![left,right].every(result=>'requests' in result && JSON.stringify(result.requests)==='[303,200]' && result.status==='reached'))
      throw Error('Invalid team ballot write '+JSON.stringify([left,right]));
    const differences=compare(await inspect(web,''),await inspect(nav,prefix));
    if (differences.length) throw Error('Team receipt mismatch '+JSON.stringify(differences[0]));
    await Promise.all([readSavedTeam(web,''),readSavedTeam(nav,prefix)]);
    visited.push('team-ballot-readback');
  }
  const reserved=left.status==='reservation confirmed' && right.status==='reservation confirmed';
  if (reserved) {
    const intent=world?.intents.get('review-dns');
    const record=world?.reports.get('pf-1047')?.priorityCredits;
    const budget=world?.commerce.budget;
    const credits=action.approveCredits??3;
    const scenario=source==='review-paid-feedback-credits'?'report-review-paid':credits===3?'report-review':credits===1?'report-review-one':'report-review-two';
    if (!beforeHashes || world?.scenario!==scenario || world.commerce.teamId!=='fractalsynapse' ||
        !intent?.confirmed || intent.reportId!=='pf-1047' || intent.credits!==credits || record?.state!=='reserved' ||
        record.activeCredits!==credits || record.revision!==1 || budget?.usable!==(paidReview(world)?50:150)-credits || budget.reserved!==credits ||
        budget.periodId!==record.periodId || budget.revision!==2) throw Error('Incorrect funding allocation');
  }
  const posted = !!(beforeHashes && url && postedHere(left,url) && postedHere(right,url));
  const refreshed = !!(beforeHashes && (reserved ||
    action.control?.name==='Create replacement key' && left.status==='replacement issued' && right.status==='replacement issued' ||
    action.control?.name==='Review and connect' && left.status==='binding verified' && right.status==='binding verified' ||
    action.control?.name==='Retry cold redeploy' && left.status==='renewal recovered' && right.status==='renewal recovered' ||
    action.serviceEvent==='storage-connected' && left.status==='service refreshed' && right.status==='service refreshed' ||
    action.resourceObservation && left.status==='resource observed' && right.status==='resource observed' ||
    action.refundObservation && left.status==='refund received' && right.status==='refund received' ||
    action.launchConsent && left.status==='launch authorized' && right.status==='launch authorized' ||
    action.dnsProbe && left.status==='domain observed' && right.status==='domain observed' ||
    action.setupChoice && left.status==='setup saved' && right.status==='setup saved' ||
    action.returnAfterRedeploy && left.status==='redeployment verified' && right.status==='redeployment verified' ||
    action.openSwitcher && left.status==='switcher opened' && right.status==='switcher opened' ||
    action.agentStep && left.status==='agent transition' && right.status==='agent transition' ||
    action.watchBucket && left.status==='bucket verified' && right.status==='bucket verified' ||
    action.watchLifecycle && left.status==='lifecycle observed' && right.status==='lifecycle observed' ||
    action.watchRemoval && left.status==='removal checked' && right.status==='removal checked' ||
    action.watchDeployment && left.status==='deployment verified' && right.status==='deployment verified' ||
    action.progressEvent && left.status==='progress read' && right.status==='progress read' ||
    action.restartReplacement && left.status==='replacement reopened' && right.status==='replacement reopened' ||
    action.reviewObservation && left.status==='plan reread' && right.status==='plan reread'));
  const drafted=!!(beforeHashes && action.ballotStep && left.status==='ballot changed' && right.status==='ballot changed');
  const partial=!!(beforeHashes && action.removalStep && left.status==='confirmation edited' && right.status==='confirmation edited');
  const edited=partial || !!(beforeHashes && action.reviewDraft && left.status==='review draft edited' && right.status==='review draft edited');
  const removalRead=!!(action.diskHold && beforeHashes && left.status==='removal observed' && right.status==='removal observed');
  const filtered=!!(action.deploymentFilters && left.status==='filtered deployments' && right.status==='filtered deployments');
  const returnedToSetup=(action.vaultStep && left.status==='vault receipt' && right.status==='vault receipt') ||
    (action.verifyRelay && left.status==='relay verified' && right.status==='relay verified');
  const ambiguous = returnedToSetup || filtered || removalRead || edited || drafted || posted || refreshed || left.status === 'ambiguous destination' && right.status === 'ambiguous destination';
  let reached = left.status === 'reached' && right.status === 'reached';
  if (reached || ambiguous)
    await Promise.all(
      [web, nav].map(async (page) => {
        await page.mouse.move(0, 0);
        if (action.publisherEvent==='checkout-paused' || (source==='dashboard-teams-product-engineering-publishing-field-notes-preview-f1f5dc7d' &&
            action.destination==='marketplace-field-notes-releases-0-2-1-70d097eb')) {
          // Apply the entry preset before reading closed release details. A first
          // geometry read forces Chromium to lay out the hidden pin.
          await page.emulateMedia({colorScheme:'light'});
          await page.evaluate(async()=>{
            if (document.documentElement.dataset.theme) throw Error('Expected system theme');
            document.documentElement.dataset.theme='light';
          });
          await settleLayout(page);
        }
        await page.evaluate(async () => {
          // Keycloak obtains the review theme from its host. Use the
          // same explicit light preset as the entry capture on each form.
          if (document.body.classList.contains('platfolio-auth'))
            document.documentElement.dataset.theme = 'light';
          document.body.getBoundingClientRect();
          await document.fonts.ready;
        });
      }),
    );
  const monitor=action.ownerObservation && observationDetails(action.ownerObservation);
  const checked=action.studioMail==='checked';
  const issuer=action.publisherMail==='issuer';
  if (action.replaceRelay || checked || issuer || action.ownerEntry || action.inspectRelay || action.adminMenu==='return' || monitor?.protectedRelay) {
    if (action.adminMenu && (![left,right].every(result=>'methods' in result && result.methods?.join()==='GET') ||
        await web.locator('details.account-menu[open]').count() || await nav.locator('details.account-menu[open]').count()))
      throw Error('Administration did not close menu '+JSON.stringify([left,right,await web.locator('details.account-menu[open]').count(),await nav.locator('details.account-menu[open]').count()]));
    const id=action.destination;
    const target=catalog.screens[id]!;
    const hub=world?.installation.role==='hub';
    if (!world || target.parity?.exception!=='synthetic-password' || target.parity.journey!=='mail' ||
        (action.replaceRelay ? hub || target.scenario!=='admin-relay-saved' || world.owner?.relay.host!=='relay.studio.example' ||
          world.owner.relay.state!=='ready' || world.owner.relay.transport!=='tls' || world.owner.relay.port!==465 ||
          world.owner.jobs.size!==1 || world.owner.jobs.get('verify-mail-1')?.state!=='succeeded' ||
          ![left,right].every(r=>r.status==='relay replaced') :
        issuer ? !hub || world.scenario!=='admin-hub' || target.scenario!==world.scenario ||
          ![left,right].every(r=>r.status==='ambiguous destination' && r.path===target.url && r.requests?.join()==='200') :
        checked ? hub || world.scenario!=='admin-current' || target.scenario!==world.scenario ||
          ![left,right].every(r=>r.status==='ambiguous destination' && r.path===target.url && r.requests?.join()==='200') :
        monitor?.protectedRelay ? hub!==(monitor.source==='admin-hub') || target.scenario!==monitor.scenario || target.url!==monitor.path ||
          ![left,right].every(r=>r.status==='ambiguous destination' && r.path===monitor.path && r.requests?.join()==='200,200') :
        action.ownerEntry ? hub || world.owner?.setup.currentStep!=='verify_mail' ||
          target.scenario!=='setup-mail' || target.url!=='/dashboard/setup' ||
          ![left,right].every(r=>r.status==='owner setup') :
        action.localJourney==='administration' ?
          source!==id || target.scenario!==world.scenario || hub!==(world.scenario==='admin-hub') ||
          ![left,right].every(r=>r.status==='administration returned') :
        target.scenario!==(hub?'admin-hub':'admin-private') || target.url!=='/dashboard/administration' ||
        ![left,right].every(result=>result.status===(action.adminMenu?'no proven change':'ambiguous destination') &&
          result.heading==='Administration' && result.path===target.url && result.requests?.join()==='200')))
      throw Error('Unexpected Administration destination or installation');
    // Retain the untouched observation. Exercise the same protected-password
    // policy as the direct capture, with an exact approved destination tree.
    const draft=action.ownerObservation==='relay';
    const scrollMail=draft || action.ownerObservation==='hub-mail' || action.ownerObservation==='relay-status';
    if (scrollMail) for (const page of [web,nav]) {
      await page.locator('#mail').evaluate(el=>el.scrollIntoView({behavior:'instant'}));
      const host=page.locator('#mail input[name=host]');
      if (await host.inputValue()!=='smtp.studio.example') throw Error('Wrong saved relay');
      if (draft) await host.fill('mail.studio.example');
    }
    const initial=await Promise.all([inspect(web,''),inspect(nav,prefix)]);
    const raw=compare(...initial);
    const controlPath=action.ownerEntry?'@content/div:1/div:1/div:1/div:1/form:1/label:3/input:1':
      '@content/div:1/section:'+(hub?1:2)+'/form:1/label:3/input:1';
    const readonly={path:controlPath,field:'controls',web:'type=password name=password required=',
      design:'type=password name=password readonly= required='};
    const field=(p:Page)=>p.locator('[data-region=content] [data-smtp-settings] input[name=password][type=password]');
    if (raw.length!==2 || raw[0]?.path!=='document' || raw[0].field!=='aria' ||
        JSON.stringify(raw[1])!==JSON.stringify(readonly) ||
        !await field(web).isEditable() || await field(web).inputValue()!=='' ||
        await field(nav).isEditable() || await field(nav).inputValue()!=='example-only')
      throw Error('Unexpected SMTP control or unrelated administration difference');
    const protectedTree=(await lightSamples(web,nav,prefix,initial))[1];
    const hash=semanticHash(protectedTree);
    const reference=(baseline ??= JSON.parse(readFileSync('design/ui-approved.json','utf8')).cells);
    const mail=!!(adminEntry && mailReturns[id]);
    const delta=adminEntry ? compare(adminEntry,protectedTree) : [];
    if (adminEntry && (mail ? !activeAdministration(delta) : delta.length!==0))
      throw Error('Unexpected administration changes '+JSON.stringify(delta.slice(0,6)));
    // Keep the original source requirement above. On return compare against
    // every base route sibling plus both explicit mail continuation states.
    const siblings=Object.keys(catalog.screens).filter(key=>catalog.screens[key]!.url===(adminEntry || action.replaceRelay?'/dashboard/administration':target.url));
    const returns={...reference};
    if (adminEntry || action.replaceRelay) for(const [screen,semantics] of Object.entries(mailReturns)) {
      siblings.push(screen);
      returns[screen+'/1440/light']={semantics};
    }
    const matches=siblings.filter(key=>returns[key+'/1440/light']?.semantics===hash);
    await field(web).fill('example-only');
    await field(web).blur();
    if (draft) await web.locator('#mail input[name=host]').focus();
    if (scrollMail) await web.locator('#mail').evaluate(el=>el.scrollIntoView({behavior:'instant'}));
    else await web.locator('main').evaluate(main=>{
      for(let parent=main.parentElement;parent;parent=parent.parentElement) parent.scrollTo({top:0,behavior:'instant'});
    });
    const typed=compare(await inspect(web,''),protectedTree);
    if (JSON.stringify(typed)!==JSON.stringify([readonly])) throw Error('Unexpected typed password difference');
    const {isolate}=await import('./reach.ts');
    await isolate(nav,'synthetic-password');
    const isolated=compare(await inspect(web,''),await inspect(nav,prefix));
    const proven=uniqueState(id,siblings,returns,hash);
    if (proven && !isolated.length) left.status=right.status='reached';
    return {web:left,design:right,differences:isolated.length,passed:proven && !isolated.length,
      ...(action.replaceRelay || checked || issuer || action.localJourney==='administration'?{visited}:{}),
      ...(monitor?.protectedRelay?{visited,beforeHashes}:{}),
      destinationAudit:undefined, examples:(!proven && adminEntry ? compare(adminEntry,protectedTree) : isolated).slice(0,6), relayEvidence:{raw,typed,hash,matches,isolated,delta}};
  }
  const trees = reached || ambiguous ? await Promise.all([inspect(web, ''), inspect(nav, prefix)]) : null;
  const diffs = trees ? compare(...trees) : null;
  let destinationAudit;
  if (action.authenticatedPublic) {
    const id=action.destination;
    const pin=publicBodies[id];
    const proposal=source==='dashboard-create-team-team-credits-draft-06a700bf' &&
      id==='proposals-guided-custom-domains-4fb34af6';
    const reference=(baseline ??= JSON.parse(readFileSync('design/ui-approved.json','utf8')).cells);
    if (!pin || !trees || !ambiguous || !diffs || diffs.length || world?.installation.role!=='hub' ||
        reference[id+'/1440/light']?.semantics!==pin.entry ||
        ![left,right].every(r=>r.status==='ambiguous destination' &&
          r.requests?.join()===(proposal?'303,200':action.revokeMembership?'404':'200') &&
          r.path===(proposal?'/proposals/guided-custom-domains':action.revokeMembership?'/dashboard/teams/design-studio':'/marketplace')))
      throw Error('Unexpected authenticated public result '+JSON.stringify([left,right,diffs?.[0]]));
    for (const page of [web,nav]) {
      const menu=page.locator('header details.account-menu');
      if (!await menu.getByLabel('Account menu',{exact:true}).isVisible() ||
          await menu.getAttribute('open')!==null || await menu.locator('form[method=post][action="/sign-out"]').count()!==1 ||
          !await page.getByRole('button',{name:'Feedback',exact:true}).isVisible() ||
          await page.locator('dialog[open],header a[href^="/sign-in"]').count())
        throw Error('Wrong authenticated public controls');
    }
    const samples=await lightSamples(web,nav,prefix,trees);
    const bodies=samples.map(publicBody);
    const differences=compare(...samples);
    if (bodies.some(hash=>hash!==pin.body) || differences.length)
      throw Error('Unexpected signed-in public body '+JSON.stringify([bodies,differences[0]]));
    left.status=right.status='reached';
    return {web:left,design:right,differences:0,passed:true,
      publicEvidence:{entry:pin.entry,bodies,hashes:samples.map(semanticHash)}};
  }
  if (ambiguous && trees && diffs?.length === 0) {
    const id = action.destination;
    const siblings = Object.keys(catalog.screens).filter(
      (k) => catalog.screens[k]!.url === catalog.screens[id]!.url,
    );
    const reference = (baseline ??= JSON.parse(readFileSync('design/ui-approved.json', 'utf8')).cells);
    // Preserve the live comparison above, including every ThemeControl
    // aria-pressed value. Entry samples apply light after hydration with
    // System selected. Require that exact display as a second comparison.
    let entryTrees=trees;
    if (action.retainRecord==='hostname' || action.studioMail==='sandbox-host') {
      // The live focused trees were compared above. Clear only focus and
      // scroll for the separate comparison to the unfocused entry capture.
      await Promise.all([web,nav].map(page=>page.getByRole('textbox',{name:'Hostname',exact:true}).evaluate(el=>{
        if (document.activeElement!==el) throw Error('Hostname lost focus');
        (el as HTMLInputElement).blur();
      })));
    }
    if (action.studioMail==='sandbox-host' || partial || action.dependencyVisit==='draft' || action.retainRecord==='hostname') {
      // Compare the actual scroll after editing first, then return to the
      // top of the document for the independently approved entry sample.
      await Promise.all([web,nav].map(page=>page.locator('main').evaluate(main=>{
        for(let parent=main.parentElement;parent;parent=parent.parentElement) parent.scrollTo({top:0,behavior:'instant'});
      })));
      entryTrees=await Promise.all([inspect(web,''),inspect(nav,prefix)]);
      diffs.push(...compare(...entryTrees));
    }
    if ('arrivalAnchor' in left || 'arrivalAnchor' in right) {
      if (!('arrivalAnchor' in left && left.arrivalAnchor && 'arrivalAnchor' in right && right.arrivalAnchor===left.arrivalAnchor))
        throw Error('Mismatched arrival anchors');
      // Keep the exact anchored comparison above. The approved address has no fragment.
      await Promise.all([web,nav].map(page=>page.locator('main').evaluate(main=>{
        for(let parent=main.parentElement;parent;parent=parent.parentElement) parent.scrollTo({top:0,behavior:'instant'});
      })));
      entryTrees=await Promise.all([inspect(web,''),inspect(nav,prefix)]);
      diffs.push(...compare(...entryTrees));
    }
    const samples = await lightSamples(web,nav,prefix,entryTrees);
    if (samples !== trees) diffs.push(...compare(...samples));
    const hashes = samples.map(semanticHash);
    const entry = entryFile && readFileSync(entryFile, 'utf8');
    const explanation = entry && createHash('sha256').update(entry).digest('hex') === reference[id+'/1440/light']?.semantics
      ? compare(JSON.parse(entry), samples[1]).slice(0, 5) : undefined;
    destinationAudit = {
      ...((action.label==='Review the latest point after policy verification' || action.label==='Verify registry connection' || action.control?.name==='Review identity replacement' || action.dependencyVisit || action.accessStep==='queue' || action.resumeObservation || action.composeDeployment || action.receiptEvent || action.receiptCopy || action.providerNotice || action.sourceNotice || action.sellerNotice || action.settingNotice || action.ownerObservation || action.decisionNotice || action.agentNotice || action.repositoryConflict || action.requestWorkerCode || action.supportVisit || action.workerEvent || action.domainVisit || action.editionLink || action.editionDraft || action.packageDraft || action.composeDraft || action.settingReview || action.settingStep || action.uploadChoice || action.grantLoss || action.importExpired || action.resumeHub || action.exactLink || action.buildStep || action.saveListing || action.studioPull || action.integrationPlan || action.feeSettlement || action.checkpointReview || action.retainedStep || action.cancelLaunchGrant || action.cancelOnboarding || renewal || removalRead || posted || refreshed || drafted || edited || action.retainRecord) && {beforeHashes}),
      ...(entryFile && { explanation: explanation ?? 'unapproved reference',
        ...(entry && !explanation && {candidateDifferences:compare(JSON.parse(entry),samples[1]).slice(0,5)}) }),
      theme: trees.map(t => t.theme), width: trees.map(t=>t.width), hashes,
      matches: siblings.filter(key => hashes.every(hash=>reference[key+'/1440/light']?.semantics===hash)),
    };
    const initialProven = !(posted || refreshed || drafted || edited) || (source && beforeHashes?.every(hash =>
      uniqueState(source, siblings, reference, hash) && !hashes.includes(hash)));
    // The two receipts are the same shared UI. Require the exact approved
    // trees for both plus the distinct reviewed and consumed token intent.
    if (removalRead && (action.diskHold==='shared')!==hashes.every(hash=>beforeHashes!.includes(hash)))
      throw Error('Unexpected change to retained disk or dedicated project');
    if (action.ballotMail && merger(action.ballotMail)) {
      const key=action.ballotMail;
      if (source!==ballotMail['before-merge'].destination || id!==ballotMail[key].destination ||
          !isDeepStrictEqual(destinationAudit.matches,[ballotMail['merge-result'].destination,ballotMail.merged.destination]) ||
          ![left,right].every(side=>'notice' in side && side.notice===mergeReceipt(key)))
        throw Error('Expected the exact merged proposal pair with its original ballot receipt');
      left.status=right.status='reached';
      reached=true;
    } else if (action.retainRecord) {
      if (!source || id!==source || !beforeHashes || !isDeepStrictEqual(beforeHashes,hashes) ||
          !hashes.every(hash=>uniqueState(source,siblings,reference,hash)) ||
          (action.retainRecord==='payment'?!posted:![left,right].every(r=>'focus' in r && r.focus?.clicked && r.focus.focused)))
        throw Error('Retained record proof failed '+JSON.stringify({posted,beforeHashes,hashes,matches:destinationAudit.matches}));
      left.status=right.status='reached';
      reached=true;
    } else if (action.pinReview) {
      const reviewing=action.pinReview==='inspect';
      if (!source || !world || !olderPinReview(world) ||
          world.scenario!==(reviewing?'launch-current':'launch-previous-review') ||
          ![left,right].every(r=>r.requests?.join()===(reviewing?'303,200':'200')))
        throw Error('Unexpected package review '+JSON.stringify([world?.scenario,left.requests,right.requests]));
      visited.push(source,'installed:0.1.3','proposed:0.1.2');
      if (reviewing) {
        const target=catalog.screens[source]!.url!;
        await Promise.all(([ [web,''],[nav,prefix] ] as const).map(async([page,base])=>{
          const link=page.getByRole('link',{name:'Back to workspace',exact:true});
          const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
          if (response?.status()!==200 || response.request().method()!=='GET' || response.request().redirectedFrom() ||
              new URL(page.url()).pathname!==base+target || new URL(page.url()).search)
            throw Error('Lost workspace on leaving package review');
          await page.mouse.move(0,0);
          await page.locator('astro-island[client="load"][ssr]').first().waitFor({state:'detached',timeout:5000});
          await page.evaluate(async()=>{ await document.fonts.ready; });
        }));
        const arrivals=await Promise.all([inspect(web,''),inspect(nav,prefix)]);
        const returned=await lightSamples(web,nav,prefix,arrivals);
        if (!olderPinReview(world) || compare(...arrivals).length || compare(...returned).length ||
            returned.some(row=>semanticHash(row)!==reference[source+'/1440/light']?.semantics))
          throw Error('Installed 0.1.3 record changed on return');
        visited.push('returned:0.1.3');
      }
      if (hashes.every(hash=>uniqueState(id,siblings,reference,hash))) {
        left.status=right.status='reached';
        reached=true;
      }
    } else if (renewal) {
      // The same proposed 50 credits can follow an open order or a paid month.
      // Require both reviewed signatures and prove the distinct return state.
      const pending=action.scheduledReview==='plan';
      const path='/dashboard/teams/fractalsynapse/development';
      const scheduled='dashboard-teams-fractalsynapse-development-scheduled-16ac5fdd';
      const active='dashboard-teams-fractalsynapse-development-3146f801';
      if (!source || !beforeHashes || !beforeHashes.every(h=>h===reference[source+'/1440/light']?.semantics) ||
          !isDeepStrictEqual(destinationAudit.matches,['fractal-credit-review-50','fractal-pending-renewal']) ||
          id!==(pending?'fractal-pending-renewal':'fractal-credit-review-50') ||
          (source===scheduled)!==pending ||
          reference[source+'/1440/light']?.semantics===reference[(pending?active:scheduled)+'/1440/light']?.semantics)
        throw Error('Missing distinct subscription history '+JSON.stringify([source,beforeHashes,destinationAudit.matches]));
      visited.push(source,id);
      await pairedLink('Cancel',path);
      const returned=await lightSamples(web,nav,prefix,await Promise.all([inspect(web,''),inspect(nav,prefix)]));
      if (compare(...returned).length || !returned.every(r=>semanticHash(r)===reference[source+'/1440/light']?.semantics))
        throw Error('Wrong subscription on return '+JSON.stringify(returned.map(semanticHash)));
      visited.push(source);
      left.status=right.status='reached';
      reached=true;
    } else if (action.accessStep==='deny' || action.accessStep==='queue') {
      const deny=action.accessStep==='deny';
      if (!source || !world || !authorizedBinding(world,deny?'denied':'requested') ||
          catalog.screens[source]?.scenario!==(deny?'service-review':'service-requested') ||
          catalog.screens[id]?.scenario!==(deny?'service-decline':'service-queue') ||
          (deny && (!posted || !initialProven)) || !isDeepStrictEqual(destinationAudit.matches,[id]))
        throw Error('Wrong Northline request history');
      visited.push(source,'identity:workbench:staging:'+action.accessStep);
      left.status=right.status='reached';
      reached=true;
    } else if (action.accessStep) {
      const approve=action.accessStep==='approve';
      if (!world || !source || !authorizedBinding(world,'approved') ||
          catalog.screens[source]?.scenario!==(approve?'service-review':'service-approve') ||
          catalog.screens[id]?.scenario!==(approve?'service-approve':'service-approved') ||
          (approve && (!posted || !initialProven)) || !isDeepStrictEqual(destinationAudit.matches,[id]))
        throw Error('Unexpected Workbench access history '+JSON.stringify([posted,initialProven,destinationAudit.matches]));
      visited.push(source,'identity:workbench:staging:'+action.accessStep);
      left.status=right.status='reached';
      reached=true;
    } else if (action.notification==='saved-platforms') {
      if (!source || catalog.screens[source]?.scenario!=='private-marketplace' ||
          catalog.screens[id]?.scenario!=='browse-releases' || !isDeepStrictEqual(destinationAudit.matches,[id]) ||
          ![left,right].every(r=>r.requests?.join()==='200,200' && 'methods' in r && r.methods?.join()==='GET,GET'))
        throw Error('Unexpected saved marketplace arrival '+JSON.stringify(destinationAudit));
      visited.push(source,'notification:saved-platforms');
      left.status=right.status='reached';
      reached=true;
    } else if (action.ownerReport) {
      const pending=action.ownerReport==='pending';
      const site=world?.spokes.find(s=>s.id==='studio-sandbox');
      const pair=['dashboard-teams-fractalsynapse-spokes-studio-sandbox-access-complete-6209095f',
        'dashboard-teams-fractalsynapse-spokes-studio-sandbox-access-ready-addc4fe6'];
      if (world?.access.ownerReport!==action.ownerReport || site?.state!=='succeeded' ||
          site.site!=='https://sandbox.studio.example' || site.packageReleaseId!=='studio-release' ||
          !siblings.every(k=>reference[k+'/1440/light']?.semantics) ||
          (pending ? site.evidence?.length || catalog.screens[id]!.scenario!=='launch-waiting' ||
            !isDeepStrictEqual(destinationAudit.matches,[id]) : site.evidence?.[0]?.reference!=='first-sign-in-password-retired' ||
            site.evidence[0].result!=='verified' || id!==pair[action.ownerReport==='runner'?1:0] ||
            !isDeepStrictEqual(destinationAudit.matches,pair))) throw Error('Unexpected credential history '+JSON.stringify(destinationAudit.matches));
      visited.push('owner:'+action.ownerReport);
      left.status=right.status='reached';
      reached=true;
    } else if (action.discloseOwner) {
      const site=world?.spokes.find(s=>s.id==='studio-sandbox');
      if (!site || site.state!=='succeeded' || site.packageReleaseId!=='studio-release' ||
          site.site!=='https://sandbox.studio.example' || site.evidence?.length ||
          !siblings.every(k=>reference[k+'/1440/light']?.semantics) ||
          !disclosureMatches(action.discloseOwner,id,destinationAudit.matches))
        throw Error('Unexpected owner disclosure '+JSON.stringify(destinationAudit.matches));
      left.status=right.status='reached';
      reached=true;
    } else if (action.credentialReturn) {
      const record=world?.spokes.find(s=>s.id==='studio-sandbox');
      if (!source || !world || !['launch-waiting','launch-credential','launch-reveal'].includes(world.scenario) ||
          !sandboxMatches('sandbox-railway',id,destinationAudit.matches) ||
          !isDeepStrictEqual(visited,sandboxVisits('sandbox-railway').slice(0,2)) ||
          record?.packageReleaseId!=='studio-release' || record.state!=='succeeded' ||
          record.site!=='https://sandbox.studio.example' || record.evidence?.some(e=>e.reference==='first-sign-in-password-retired') ||
          ![left,right].every(r=>r.requests?.join()==='200' && 'methods' in r && r.methods?.join()==='GET'))
        throw Error('Unexpected credential return '+JSON.stringify([world?.scenario,left.requests,right.requests,destinationAudit.matches,visited]));
      visited.push(source);
      left.status=right.status='reached';
      reached=true;
    } else if (action.dnsChoice) {
      const mode=action.dnsChoice;
      const origins=siblings.filter(key=>beforeHashes?.every(hash=>reference[key+'/1440/light']?.semantics===hash));
      if (!source || world?.scenario!=='domains-'+mode || catalog.screens[source]?.scenario!==world.scenario ||
          !posted || beforeHashes?.length!==2 ||
          !isDeepStrictEqual(world.domains.history,[providerHistory(mode)]) ||
          world.domains.mode!==dnsMode(choices[mode][3]) || catalog.screens[id]?.scenario!=='domains-'+choices[mode][3] ||
          world.domains.provider!==(mode==='switch' || secondary(mode)?'Secondary DNS':'Cloudflare'))
        throw Error('Wrong DNS history '+JSON.stringify([left,right,origins,world?.domains.history,destinationAudit]));
      visited.push(source,providerHistory(mode));
      if (isDeepStrictEqual(origins,dnsStates(mode)) &&
          isDeepStrictEqual(destinationAudit.matches,dnsStates(choices[mode][3]))) {
        left.status=right.status='reached';
        reached=true;
      } else {
        left.status=right.status='unverified DNS presentation';
      }
    } else if (action.validatePackage) {
      const history=packageHistory(action.validatePackage,id);
      const validations=world?.store.validations;
      if (source!==history.source || world?.installation.role!=='spoke' || world.store.teamId!=='product-engineering' ||
          !isDeepStrictEqual(destinationAudit.matches,history.matches) || siblings.length!==4 ||
          !siblings.every(key=>reference[key+'/1440/light']?.semantics) ||
          !validations || (history.status===422 ? validations.size!==0 : validations.size!==1 ||
            validations.get('package-0')?.package!=='@northline/dns' || validations.get('package-0')?.version!=='1.3.0'))
        throw Error('Incorrect npm history '+JSON.stringify([source,history.entry,validations?.size,destinationAudit.matches,destinationAudit.explanation]));
      visited.push(source,action.validatePackage);
      left.status=right.status='reached';
      reached=true;
    } else if (action.label==='Configure hosting' && action.control?.name==='Choose hosting') {
      if (!source || !world || !['app-prepared','app-staging'].includes(world.scenario) ||
          catalog.screens[source]?.scenario!==world.scenario || !starterArrival(id,destinationAudit.matches) ||
          !siblings.every(key=>reference[key+'/1440/light']?.semantics) ||
          ![left,right].every(side=>'starter' in side && side.starter==='product-engineering-studio-web') ||
          !world.deployments.environments.get('product-engineering-studio-web')?.some(row=>
            row.name==='production' && row.state==='unconfigured' && !row.applied))
        throw Error('Missing starter environment creation or exact editor history');
      visited.push('starter:'+world.scenario,'created:production','editor:staging');
      left.status=right.status='reached';
      reached=true;
    } else if (action.composeDeployment) {
      if (catalog.screens[source!]?.scenario!=='field-source' || id!==fieldSourceViews[0] ||
          !isDeepStrictEqual(destinationAudit.matches,fieldSourceViews) || !('commit' in left) || !('commit' in right) ||
          left.commit!=='381f7ac' || right.commit!==left.commit) throw Error('Unverified Compose history '+destinationAudit.matches);
      visited.push(source!,'field-notes-staging:381f7ac');
      left.status=right.status='reached';
      reached=true;
    } else if (action.sellerNotice==='monthly-active' || action.sellerNotice==='sale-posted') {
      const event=action.sellerNotice;
      const [from,,,reference]=sellerEvents[event];
      if (catalog.screens[source!]?.scenario!==from || id!==sellerViews[event==='monthly-active'?0:1] ||
          !isDeepStrictEqual(visited,[source,'decision:'+event]) || !isDeepStrictEqual(destinationAudit.matches,sellerViews) ||
          !('decision' in left) || !('decision' in right) || !isDeepStrictEqual(left.decision,right.decision) ||
          left.decision.scope!==sellerScope || left.decision.reference!==reference ||
          !world || activityReceipt(world,event)?.digest!==left.decision.digest)
        throw Error('Wrong seller statement history '+event);
      left.status=right.status='reached';
      reached=true;
    } else if (action.settingNotice==='hosting-image-source') {
      if (!source || catalog.screens[source]?.scenario!=='app-choose' || id!==studioImageViews[0] ||
          !isDeepStrictEqual(visited,[source,'decision:hosting-image-source']) ||
          !isDeepStrictEqual(destinationAudit.matches,studioImageViews) ||
          !siblings.every(key=>reference[key+'/1440/light']?.semantics) ||
          !('prepared' in left) || !('prepared' in right) || !isDeepStrictEqual(left.prepared,right.prepared) ||
          !isDeepStrictEqual(left.prepared,['web · From Compose'])) throw Error('Unproven Studio Web image selection');
      left.status=right.status='reached';
      reached=true;
    } else if (action.settingNotice==='hosting-staging' || action.settingNotice==='hosting-prepared') {
      const prepared=action.settingNotice==='hosting-prepared';
      if (catalog.screens[source!]?.scenario!==(prepared?'job-starter-organization-created':'app-choose') ||
          id!==studioDraftViews[prepared?1:0] || !isDeepStrictEqual(visited,[source,'decision:'+action.settingNotice]) ||
          !isDeepStrictEqual(destinationAudit.matches,studioDraftViews) ||
          !('decision' in left) || !('decision' in right) || !isDeepStrictEqual(left.decision,right.decision) ||
          left.decision.scope!=='Product Engineering · staging' ||
          !left.decision.reference.startsWith('product-engineering-studio-web/staging · '+(prepared?'CI · ':'')+'sha256:'))
        throw Error('Unproven Studio Web staging definition '+JSON.stringify([visited,destinationAudit.matches,left]));
      left.status=right.status='reached';
      reached=true;
    } else if (action.buildStep==='expired') {
      if (id!==buildScreens.expired || source!==buildScreens.history || !isDeepStrictEqual(destinationAudit.matches,buildFailures) ||
          !isDeepStrictEqual(visited,[source,'platfolio-fixtures/workbench',requested,serving,'expired']))
        throw Error('Missing failed build history');
      left.status=right.status='reached';
      reached=true;
    } else if (action.grantLoss==='github' || action.grantLoss==='build') {
      const build=action.grantLoss==='build';
      if (source!==(build?blockedBuild:'dashboard-teams-product-engineering-connections-bd106fe5') ||
          id!==expiredGithubViews[build?1:0] ||
          !isDeepStrictEqual(visited,[source,build?'example-build:0.4.0:failed:0.3.9':'github:expired']) || !isDeepStrictEqual(destinationAudit.matches,expiredGithubViews))
        throw Error('Unverified GitHub expiry '+JSON.stringify(visited));
      left.status=right.status='reached';
      reached=true;
    } else if (action.exactLink && id===integrationTabs[0]) {
      if (source!==teamMarketplace || !isDeepStrictEqual(destinationAudit.matches,integrationTabs))
        throw Error('Unproven team marketplace catalog entry '+JSON.stringify([source,destinationAudit.matches,destinationAudit.explanation?.[0]]));
      visited.push(source);
      left.status=right.status='reached';
      reached=true;
    } else if (action.integrationPlan?.startsWith('cloudflare-disable-')) {
      const spec=integrationPlan(action.integrationPlan);
      if (!source || !isDeepStrictEqual(visited,[source]) || catalog.screens[id]?.scenario!==spec.target ||
          !isDeepStrictEqual(destinationAudit.matches,cloudflareReviews) || !cloudflareReviews.includes(id))
        throw Error('Unexpected Cloudflare review siblings');
      left.status=right.status='reached';
      reached=true;
    } else if (action.studioMail==='domain-verified' || action.studioMail==='domain-needed') {
      const event=action.studioMail;
      const mode=event==='domain-verified'?'verified':'needed';
      if (source!=='dashboard-teams-product-engineering-d91ac6c7' || world?.scenario!=='domains-'+mode ||
          world.domains.history.length || world.domains.observation || world.domains.provider!=='Cloudflare' ||
          !isDeepStrictEqual(visited,['web:studio:'+event,'design:studio:'+event]) ||
          !isDeepStrictEqual(destinationAudit.matches,dnsStates(mode)) || !destinationAudit.matches.includes(id))
        throw Error('Unproven existing DNS provider history');
      left.status=right.status='reached';
      reached=true;
    } else if (action.cancelOnboarding || action.studioMail==='seller-not-connected') {
      if (!isDeepStrictEqual(destinationAudit.matches,onboardingViews) ||
          !siblings.every(key=>reference[key+'/1440/light']?.semantics) ||
          (action.cancelOnboarding ? source!==onboardingViews[1] || id!==onboardingViews[0] ||
            !isDeepStrictEqual(beforeHashes,hashes) || !('onboarding' in left) || !('onboarding' in right) ||
            !isDeepStrictEqual(left.onboarding,right.onboarding) :
            source!=='dashboard-ee4d911e' || id!==onboardingViews[1] ||
            !isDeepStrictEqual(visited,['web:studio:seller-not-connected','design:studio:seller-not-connected'])))
        throw Error('Unexpected seller onboarding history');
      left.status=right.status='reached';
      reached=true;
    } else if (action.studioMail==='launch-placement' || action.studioMail==='launch-verified') {
      const kind=action.studioMail;
      if (source!=='dashboard-ee4d911e' || !world || world.scenario!==kind ||
          !isDeepStrictEqual(visited,['web:studio:'+kind,'design:studio:'+kind]) ||
          !launchHistoryPair(kind,id,destinationAudit.matches) || !launchRecord(world,kind))
        throw Error('Incorrect historical launch review');
      left.status=right.status='reached';
      reached=true;
    } else if (action.studioMail==='launch-connect') {
      if (source!==connectionSource || world?.scenario!=='launch-connect' || id!==expiredLaunchViews[0] ||
          !isDeepStrictEqual(visited,['web:studio:launch-connect','design:studio:launch-connect']) ||
          !isDeepStrictEqual(destinationAudit.matches,expiredLaunchViews))
        throw Error('Unexpected pre-launch Railway history');
      left.status=right.status='reached';
      reached=true;
    } else if (action.studioMail==='access-overview') {
      if (source!==connectionSource || world?.scenario!=='access-overview' || id!==overviewViews[0] ||
          !isDeepStrictEqual(visited,['web:studio:access-overview','design:studio:access-overview']) ||
          !isDeepStrictEqual(destinationAudit.matches,overviewViews))
        throw Error('Unverified connected Studio inventory');
      left.status=right.status='reached';
      reached=true;
    } else if (action.supportVisit==='technical' || action.supportVisit==='priority') {
      const pair=['dashboard-teams-fractalsynapse-support-platfolio-reviews-c1d124f9','dashboard-teams-fractalsynapse-support-platfolio-reviews-team-credits-draft-c4498137'];
      const priority=action.supportVisit==='priority';
      if (source!==(priority?'dashboard-teams-fractalsynapse-support-platfolio-team-credits-draft-900070de':'dashboard-teams-fractalsynapse-support-platfolio-f7fd851e') || id!==pair[priority?1:0] ||
          world?.triage.queueVisit!==action.supportVisit || !isDeepStrictEqual(destinationAudit.matches,pair))
        throw Error('Wrong technical queue origin '+JSON.stringify(destinationAudit.matches));
      left.status=right.status='reached';
      reached=true;
    } else if (action.domainVisit) {
      const expected=domainVisits[action.domainVisit];
      if (source!==domainVisits.source || id!==expected[0] || !isDeepStrictEqual(destinationAudit.matches,expected) ||
          !('link' in left) || !('link' in right) || left.link!=='Domains' || right.link!=='Domains')
        throw Error('Wrong staging domain visit '+JSON.stringify(destinationAudit.matches));
      visited.push(source,'Domains',action.domainVisit);
      left.status=right.status='reached';
      reached=true;
    } else if (action.editionLink) {
      const entry=editionLinks[action.editionLink];
      if (source!==entry.source || id!==entry.target || !isDeepStrictEqual(destinationAudit.matches,entry.matches) ||
          !('link' in left) || !('link' in right) || left.link!==entry.name || right.link!==entry.name)
        throw Error('Wrong publication link '+JSON.stringify(destinationAudit.matches));
      if (action.editionLink==='pins' || action.editionLink==='published') {
        if (!world || world.writes.size) throw Error('Delivery navigation must preserve all published releases');
        await Promise.all([publication(web,world),publication(nav,world)]);
      }
      visited.push(entry.source,entry.name);
      left.status=right.status='reached';
      reached=true;
    } else if (action.uploadChoice) {
      const pair=Object.values(uploadTargets);
      if (catalog.screens[source!]?.scenario!=='app-github' || id!==uploadTargets[action.uploadChoice] ||
          !isDeepStrictEqual(siblings,pair) || !isDeepStrictEqual(destinationAudit.matches,pair) ||
          !('files' in left) || !('files' in right) || !isDeepStrictEqual(left.files,right.files) ||
          left.files.length!==(action.uploadChoice==='defaults'?1:0)) throw Error('Unproven local upload '+JSON.stringify(destinationAudit));
      visited.push(source!,action.uploadChoice);
      left.status=right.status='reached';
      reached=true;
    } else if (action.studioMail && releaseNotice(action.studioMail)) {
      const event=action.studioMail;
      const notice=releaseMail[event];
      if (source!==notice.source || id!==notice.destination || world?.scenario!==notice.scenario ||
          !isDeepStrictEqual(destinationAudit.matches,releaseViews(event)) ||
          !isDeepStrictEqual(visited,['web:studio:'+event,'design:studio:'+event]) ||
          !('publicationHistory' in left) || !('publicationHistory' in right) ||
          !isDeepStrictEqual(left.steps,right.steps) || left.publicationHistory!==notice.record || right.publicationHistory!==notice.record)
        throw Error('Missing paired release history '+JSON.stringify(destinationAudit.matches));
      left.status=right.status='reached';
      reached=true;
    } else if (action.studioMail && sandboxNotice(action.studioMail)) {
      const event=action.studioMail;
      const notice=sandboxMail[event];
      if (source!==notice.source || id!==notice.destination || world?.scenario!==notice.scenario ||
          !isDeepStrictEqual(destinationAudit.matches,sandboxViews(event)) ||
          !isDeepStrictEqual(visited,['web:studio:'+event,'design:studio:'+event]) ||
          !('dnsEvent' in left) || !('dnsEvent' in right) ||
          left.dnsEvent!==notice.record || right.dnsEvent!==notice.record)
        throw Error('Missing paired Sandbox DNS history '+JSON.stringify(destinationAudit));
      if (event==='sandbox-manual') {
        for (const page of [web,nav]) {
          // Keep the host clipboard isolated. Observe the exact writes from CopyText.
          const clipboard=await page.evaluateHandle(()=>{
            const values:string[]=[];
            Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
              writeText:async (value:string)=>{values.push(value);}
            }});
            return values;
          });
          for (const name of ['Copy CNAME value for studio','Copy TXT value for _verify']) {
            const button=page.getByRole('button',{name,exact:true});
            await button.click({timeout:2500});
            await button.filter({hasText:/^Copied$/}).waitFor({timeout:2500});
          }
          if (!isDeepStrictEqual(await clipboard.jsonValue(),['studio.host.example','platfolio-verification-example']))
            throw Error('Incorrect manual DNS clipboard contents');
          await clipboard.dispose();
        }
        diffs.push(...compare(await inspect(web,''),await inspect(nav,prefix)));
      }
      left.status=right.status='reached';
      reached=true;
    } else if (action.studioMail && acquisitionNotice(action.studioMail)) {
      const event=action.studioMail;
      const notice=acquisitionMail[event];
      if (source!==notice.source || id!==notice.destination || world?.scenario!==notice.scenario ||
          !isDeepStrictEqual(destinationAudit.matches,acquisitionViews(event)) ||
          !isDeepStrictEqual(visited,['web:studio:'+event,'design:studio:'+event]) ||
          !('acquisition' in left) || !('acquisition' in right) ||
          left.acquisition!==notice.record || right.acquisition!==notice.record)
        throw Error('Missing paired PF-1048 history');
      left.status=right.status='reached';
      reached=true;
    } else if (action.studioMail==='publication') {
      if (source!=='dashboard-teams-product-engineering-publishing-d39e0da2' || id!==fieldSourceViews[1] ||
          world?.scenario!=='app-publication' || world.writes.size || !isDeepStrictEqual(destinationAudit.matches,fieldSourceViews) ||
          !('publicationCommit' in left) || !('publicationCommit' in right) ||
          left.publicationCommit!=='381f7ac' || right.publicationCommit!==left.publicationCommit)
        throw Error('Missing verified Compose publication history');
      left.status=right.status='reached';
      reached=true;
    } else if (action.studioMail==='treedx') {
      const pair=['publishing-tagged-compose','publishing-tagged-compose-blocked'];
      if (source!=='dashboard-teams-fractalsynapse-c58a1a61' || id!==pair[0] || world?.scenario!=='edition-hub-tagged' ||
          world.editions.pullRefused || world.change || world.writes.size ||
          !isDeepStrictEqual(siblings,pair) || !isDeepStrictEqual(destinationAudit.matches,pair))
        throw Error('Missing unsubmitted TreeDX tag selection');
      left.status=right.status='reached';
      reached=true;
    } else if (blockedRelease) {
      const pair=['publishing-tagged-compose','publishing-tagged-compose-blocked'];
      if (!isDeepStrictEqual(siblings,pair) || !isDeepStrictEqual(destinationAudit.matches,pair) ||
          hashes.some(hash=>visited.includes(hash))) throw Error('Unverified release recovery '+JSON.stringify(destinationAudit));
      left.status=right.status='reached';
      reached=true;
    } else if (action.cancelLaunchGrant) {
      const row=world?.access.byTeam.get('fractalsynapse')?.find(r=>r.id==='railway');
      if (!source || source!==expiredLaunchViews[0] || id!==expiredLaunchViews[1] || world?.scenario!=='launch-connect' ||
          !isDeepStrictEqual(beforeHashes,hashes) || !isDeepStrictEqual(destinationAudit.matches,expiredLaunchViews) ||
          row?.status!=='expired' || world.access.launchConsent!==undefined || world.spokes.some(s=>s.id==='studio-sandbox'))
        throw Error('Cancellation must leave the grant expired');
      visited.push(source,'railway:cancelled:expired');
      left.status=right.status='reached';
      reached=true;
    } else if (action.launchConsent) {
      const origins=siblings.filter(key=>beforeHashes?.every(hash=>reference[key+'/1440/light']?.semantics===hash));
      const row=world?.access.byTeam.get('fractalsynapse')?.find(r=>r.id==='railway');
      if (!source || !world || !refreshed || beforeHashes?.length!==2 || beforeHashes.some(hash=>hashes.includes(hash)) ||
          !origins.includes(source) || origins.length!==2 || !origins.every(key=>['launch-grant','launch-connect'].includes(catalog.screens[key]!.scenario!)) ||
          world.scenario!==catalog.screens[source]?.scenario || destinationAudit.matches.join()!==id ||
          row?.status!=='verified' || row.evidence?.result!=='verified' || world.access.launchConsent!==undefined ||
          world.spokes.some(s=>s.id==='studio-sandbox'))
        throw Error('Incorrect launch readback '+JSON.stringify([origins,destinationAudit.matches,world?.scenario,row?.status,destinationAudit.explanation]));
      visited.push(source,'railway:authorized:readback');
      left.status=right.status='reached';
      reached=true;
    } else if (action.dnsProbe) {
      const origins=siblings.filter(key=>beforeHashes?.every(hash=>reference[key+'/1440/light']?.semantics===hash));
      if (!source || !world || !refreshed || beforeHashes?.length!==2 || beforeHashes.some(hash=>hashes.includes(hash)) ||
          !siblings.every(key=>reference[key+'/1440/light']?.semantics) ||
          !domainMatches(source,origins) || !domainMatches(id,destinationAudit.matches) ||
          !domainResult(world,action.dnsProbe))
        throw Error('Incorrect DNS transition '+JSON.stringify([origins,destinationAudit.matches,world?.domains.mode]));
      visited.push(source,'dns:'+action.dnsProbe+':readback');
      left.status=right.status='reached';
      reached=true;
    } else if (action.decisionNotice==='review-stage-field-notes-022-ready-to-apply') {
      if (id!=='dashboard-changes-stage-field-notes-022-ready-to-apply-c05c973e' ||
          !source || catalog.screens[source]?.scenario!=='edition-pins' ||
          !isDeepStrictEqual(destinationAudit.matches,['dashboard-changes-stage-field-notes-022-ed442cfc',id]) ||
          !siblings.every(key=>reference[key+'/1440/light']?.semantics) ||
          !('prepared' in left) || !('prepared' in right) || !isDeepStrictEqual(left.prepared,right.prepared) ||
          left.prepared?.length!==2 || left.prepared[0]===left.prepared[1]) throw Error('Unproven acquisition history');
      left.status=right.status='reached';
      reached=true;
    } else if (action.decisionNotice==='job-export-workbench-staging-package-ready') {
      const verifying='dashboard-operations-export-workbench-staging-b641525e';
      if (id!=='dashboard-operations-export-workbench-staging-package-ready-dc93080d' ||
          !isDeepStrictEqual(destinationAudit.matches,[verifying,id]) ||
          !siblings.every(key=>reference[key+'/1440/light']?.semantics) ||
          !('prepared' in left) || !('prepared' in right) || !isDeepStrictEqual(left.prepared,right.prepared) ||
          !left.prepared?.[0]?.startsWith('waiting:')) throw Error('Unproven package receipt');
      left.status=right.status='reached';
      reached=true;
    } else if (id==='dashboard-operations-export-workbench-staging-b641525e') {
      const {operationRevision}=await import('../../../../apps/web/src/server/decision.ts');
      const job=world?.change?.operation;
      const waiting='dashboard-operations-export-workbench-staging-package-ready-dc93080d';
      if (source!=='dashboard-changes-export-workbench-staging-9711a42f' || action.observeThrough!=='verifying' ||
          action.control?.name!=='Approve handover' || !job || job.id!=='export-workbench-staging' ||
          job.planId!==job.id || job.action!=='handover_app' || job.state!=='verifying' ||
          world?.change?.approval?.digest!==world?.change?.plan.digest ||
          !isDeepStrictEqual(destinationAudit.matches,[id,waiting]) ||
          catalog.screens[waiting]?.state!=='waiting' || catalog.screens[id]?.state!=='verifying' ||
          !siblings.every(key=>reference[key+'/1440/light']?.semantics))
        throw Error('Missing distinct approved handover outcomes');
      // The recipient checklist looks identical for waiting and verifying.
      // Require the worker revision in both documents and the final poll.
      const revision=operationRevision(job);
      if (revision===operationRevision({...job,state:'waiting'})) throw Error('Ambiguous worker revision');
      for(const page of [web,nav]) {
        const data=JSON.parse(pollResponses.get(page)??'{}');
        if (data.revision!==revision || data.ready!==false || data.working!==true ||
            await page.locator('[data-handover-revision]').getAttribute('data-handover-revision')!==revision)
          throw Error('Missing verifying handover revision');
        visited.push('verifying:'+revision);
      }
      left.status=right.status='reached';
      reached=true;
    } else if (action.control?.record==='publishedRelease' && id==='dashboard-teams-fractalsynapse-publishing-published-4b840460') {
      if (source!=='dashboard-teams-fractalsynapse-publishing-2044df54' || world?.scenario!=='edition-hub' ||
          ![left,right].every(side=>'editor' in side && side.editor==='/dashboard/teams/fractalsynapse/publishing/field-notes') ||
          !isDeepStrictEqual(destinationAudit.matches,[id])) throw Error('Incorrect delivery record '+JSON.stringify(destinationAudit));
      visited.push('/dashboard/teams/fractalsynapse/publishing/field-notes');
      left.status=right.status='reached';
      reached=true;
    } else if (action.control?.record==='listing') {
      if (!world || !publicationMatches(id,destinationAudit.matches) ||
          !siblings.every(key=>reference[key+'/1440/light']?.semantics) ||
          ![left,right].every(r=>r.requests?.join()==='200' && r.heading==='Field Notes'))
        throw Error('Wrong publication '+JSON.stringify(destinationAudit));
      await Promise.all([publication(web,world),publication(nav,world)]);
      visited.push('field-notes:published-delivery');
      left.status=right.status='reached';
      reached=true;
    } else if (action.integrationBrowse && !action.integrationBrowse.endsWith('-selection')) {
      const pair=['marketplace-integrations-github-official-ba831c7a','marketplace-integrations-github-store-listing-add17993'];
      if (!isDeepStrictEqual(siblings,pair) || !isDeepStrictEqual(destinationAudit.matches,pair) ||
          !catalog.comparisons.some(group=>group.states.some(row=>isDeepStrictEqual(row,pair))) ||
          id!==pair[action.integrationBrowse==='official'?0:1] ||
          (action.integrationBrowse==='official')!==visited.includes('/integrations?category=source_control_ci'))
        throw Error('Missing approved GitHub pair '+JSON.stringify(destinationAudit));
      left.status=right.status='reached';
      reached=true;
    } else if (action.teamEvent==='sandbox-railway' || action.teamEvent==='sandbox-runner') {
      if (!sandboxMatches(action.teamEvent,id,destinationAudit.matches) ||
          !siblings.every(key=>reference[key+'/1440/light']?.semantics) ||
          !isDeepStrictEqual(visited,sandboxVisits(action.teamEvent)))
        throw Error('Missing Studio Sandbox history '+JSON.stringify([visited,destinationAudit]));
      left.status=right.status='reached';
      reached=true;
    } else if (action.control?.capturedAt) {
      const saved=action.label==='Review the latest point after policy verification';
      if (saved && (source!=='dashboard-administration-recovery-backup-saved-d40f6439' ||
          world?.admin.backup.policy?.storageConnectionId!=='studio-recovery' ||
          world.admin.backup.lastVerifiedAt!==action.control.capturedAt || world.admin.backup.gaps.length))
        throw Error('Missing successful storage verification');
      if (!latestPoint(id,destinationAudit.matches,saved) || !siblings.every(key=>reference[key+'/1440/light']?.semantics))
        throw Error('Incorrect latest point state');
      if (saved) visited.push('policy:studio-recovery');
      visited.push('studio:latest:'+action.control.capturedAt);
      left.status=right.status='reached';
      reached=true;
    } else if (action.dependencyVisit) {
      const event=action.dependencyVisit;
      const visit=dependencyVisits[event];
      if (!source || source!==visit.source || id!==visit.destination || !world || !validVisit(world,event) ||
          !isDeepStrictEqual(destinationAudit.matches,dependencyMatches(event)) ||
          !siblings.every(k=>reference[k+'/1440/light']?.semantics) ||
          (event==='recheck' && world.services.bindings[0]?.evidence?.[0]?.observedAt!=='2026-12-26T15:25:00Z'))
        throw Error('Unexpected '+event+' '+JSON.stringify([destinationAudit.matches,destinationAudit.explanation?.[0]]));
      visited.push(source,'service:'+event);
      left.status=right.status='reached';
      reached=true;
    } else if (action.receiptCopy==='original') {
      const item=world?.editions.receipts.find(r=>r.id==='field-021');
      const copy=world?.editions.retained.get('field-021');
      if (!item || item.orderId!=='PF-1048' || item.releaseId!=='0.2.1' || copy?.status!=='verified_offline' ||
          copy.pin?.digest!==item.pin.digest || !source || catalog.screens[source]!.scenario!=='edition-receipt' ||
          !beforeHashes?.every(h=>uniqueState(source,siblings,reference,h)) ||
          !retainedReceipt('retained',id,destinationAudit.matches) ||
          !siblings.every(k=>reference[k+'/1440/light']?.semantics)) throw Error('Missing original PF-1048 copy history');
      visited.push('PF-1048:field-021:verified_offline');
      left.status=right.status='reached';
      reached=true;
    } else if (action.acquisition==='retained' || action.acquisition==='ready') {
      if (!world || !source || catalog.screens[source]?.scenario!==world.scenario ||
          !retainedReceipt(action.acquisition,id,destinationAudit.matches) ||
          !siblings.every(key=>reference[key+'/1440/light']?.semantics))
        throw Error('Missing retained receipt evidence');
      visited.push('receipt:'+world.editions.mode+':field-021');
      left.status=right.status='reached';
      reached=true;
    } else if (action.workspacePlan) {
      if (action.workspacePlan==='railway' && (source!=='dashboard-teams-fractalsynapse-spokes-studio-sandbox-debb94b6' ||
          !isDeepStrictEqual(visited,sandboxVisits('sandbox-railway').slice(0,2))))
        throw Error('Missing Studio Sandbox Railway grant inspection');
      if (!world || !workspaceProof(world,action.workspacePlan) ||
          !workspacePair(action.workspacePlan,id,destinationAudit.matches) ||
          !siblings.every(key=>reference[key+'/1440/light']?.semantics) ||
          ![left,right].every(r=>r.requests?.join()===(action.workspacePlan==='apply'?'303,200,200,200,200':'303,200')))
        throw Error('Unexpected workspace plan or receipt '+JSON.stringify(destinationAudit));
      visited.push('workspace-plan:'+world.change!.plan.id+':'+action.workspacePlan);
      left.status=right.status='reached';
      reached=true;
    } else if (action.reviewRailway) {
      if (!railwayReceipt(id,action.reviewRailway,siblings,destinationAudit.matches) ||
          ![left,right].every(result=>result.requests?.join()==='303,200' && result.heading==='Railway'))
        throw Error('Unexpected Railway receipt or review intent');
      left.status = right.status = 'reached';
      reached=true;
    } else if (initialProven && hashes.every(hash => uniqueState(id, siblings, reference, hash))) {
      left.status = right.status = 'reached';
      reached = true;
    }
  }
  if (reached && diffs && (action.approvedOrigin || action.settlement || action.creditReturn || action.creditIntent || action.dockCondition || action.creditDraft || action.dockEntry || action.dockStep || action.control?.frame === 'feedback')) {
    const frames = await Promise.all([web,nav].map(async (page,i) => {
      const frame = await (await widget(page).elementHandle())?.contentFrame();
      if (!frame) throw Error('Feedback document disappeared');
      return inspect(frame, i ? prefix : '');
    }));
    if (action.settlement && ['convert','count','dockCount','link','merge','deliver'].includes(action.settlement)) {
      const {bindProposalLink}=await import('./funding.ts');
      bindProposalLink(frames[0]!,world!.fundingOrigin,action.settlement);
      bindProposalLink(frames[1]!,'',action.settlement);
    }
    if (action.creditIntent) {
      const {bindReviewLink}=await import('./funding.ts');
      bindReviewLink(frames[0]!,world!.fundingOrigin);
      bindReviewLink(frames[1]!,'');
    }
    diffs.push(...compare(frames[0]!,frames[1]!).map(d => ({...d, path:'feedback/' + d.path})));
  }
  const differences = diffs?.length ?? null;
  return {
    ...(visited.length ? {visited} : {}),
    web: left,
    design: right,
    ...(destinationAudit && { destinationAudit }),
    differences,
    ...(diffs?.length ? { examples: diffs.slice(0, 3) } : {}),
    passed: reached && differences === 0,
  };
}

async function unconnectedSeller(page:Page) {
  const main=page.locator('main');
  if (!await main.getByText('Ready to connect · Sandbox',{exact:true}).isVisible() ||
      !await main.getByText('No offers yet.',{exact:true}).isVisible() ||
      !await main.getByText('No settlements yet.',{exact:true}).isVisible() ||
      !await main.getByRole('button',{name:'Continue to Stripe',exact:true}).isVisible() ||
      await main.locator('li[id^=offer-]').count()) throw Error('Expected an empty unconnected seller');
}
