import {configureDock} from '../../fixtures/operations/dock-condition.ts';
import {packageNotice} from '../../fixtures/runtime/integration-mail.ts';
import {ballotMail,ballotMessage} from '../../fixtures/runtime/ballot-mail.ts';
import {startLaunch} from '../../fixtures/operations/launch.ts';
import {launchNotice} from '../../fixtures/runtime/launch-mail.ts';
import {refusePull} from '../../fixtures/runtime/tagged-mail.ts';
import {studioMail,studioMessage} from '../../fixtures/runtime/studio-mail.ts';
import {observeResource,type ResourceObservation} from '../../fixtures/operations/providers.ts';
import {loseGrant} from '../../fixtures/operations/connections.ts';
import {expireImportGrant} from '../../fixtures/operations/apps.ts';
import {loseStudioImage} from '../../fixtures/operations/recovery.ts';
import {observeBuild} from '../../fixtures/operations/workbench-build.ts';
import {queueOrderEvent,type OrderEvent} from '../../fixtures/operations/commerce.ts';
import {receiveStarter} from '../../fixtures/operations/editions.ts';
import {publisherMail,publisherMessage} from '../../fixtures/runtime/publisher-mail.ts';
import {receiveReceipt,receiptNotice,buyerSource,receiptEvents,type ReceiptEvent} from '../../fixtures/operations/editions.ts';
import {migrationMessage,observeDependency,type Visit} from '../../fixtures/runtime/dependency-events.ts';
import {registryObservation,type Transfer} from '../../fixtures/operations/registry-observation.ts';
import {observeAgent,agentMessage,notices,type AgentNotice} from '../../fixtures/operations/agent-notices.ts';
import {alertSource,receiveRecoveryAlert,recoveryMessage,recoveryAlerts,type RecoveryAlert} from '../../fixtures/operations/rollback-alert.ts';
import {ReporterGrant} from '../../fixtures/operations/external-feedback.ts';
import {accessNotification,requestNotification} from '../../fixtures/runtime/access-notification.ts';
import {savedMarketplace} from '../../fixtures/runtime/saved-marketplace.ts';
import {observeZone} from '../../fixtures/operations/dns-choice.ts';
import {catalogEvent,startStoreReview} from '../../fixtures/operations/store.ts';
import { receiveReview } from '../../fixtures/operations/editions.ts';
import {addressMail,observeAccount} from '../../fixtures/operations/account-events.ts';
import {receiveActivity,decisionMail,type Activity} from '../../fixtures/operations/decision-notice.ts';
import {backupMail,backupMessage} from '../../fixtures/runtime/backup-mail.ts';
import {invitationMail} from '../../fixtures/runtime/invitation-mail.ts';
import {deliverVerification,readVerification,verificationCookie,deliverReset,readReset,advanceReset} from '../../fixtures/runtime/identity-mail.ts';
import {expectCredentialFailure} from '../../fixtures/operations/lifecycle.ts';
import {observeTeam,reissueInvitation} from '../../fixtures/operations/team-events.ts';
import {observeService} from '../../fixtures/managed/events.ts';
import { revokeMembership } from '../../fixtures/entities/world.ts';
import { observeReview } from '../../fixtures/operations/decisions.ts';
import { progressObservation,observeResume,type ResumeObservation } from '../../fixtures/operations/lifecycle.ts';
import { workbenchHealth } from '../../fixtures/entities/deployments.ts';
import { publicationEvent } from '../../fixtures/operations/publication-event.ts';
import { startManaged } from '../../fixtures/managed/install.ts';
import { projection } from './server/projection.ts';
import { integrationMarketplace } from '../../fixtures/scenarios/index.ts';
import { recentResult } from '../../../apps/web/src/server/receipt.ts';
import { receipt } from '../../fixtures/entities/receipt.ts';
import { entryOutcome } from '../../fixtures/entities/outcome.ts';
import { entryPath,workbenchMessage } from '../../fixtures/operations/enrollment.ts';
import { advance, observeAppDomain, settleDomain } from '../../fixtures/operations/domains.ts';
import { settleConnection } from '../../fixtures/operations/connections.ts';
import { refundEvent, settle } from '../../fixtures/operations/commerce.ts';
import { advanceCheckpoint } from '../../fixtures/operations/recovery.ts';
import { world, observeFieldNotes } from '../../fixtures/entities/world.ts';
import { productClient } from '../../fixtures/operations/product.ts';
import { linkState } from '../../fixtures/operations/account.ts';
import { tick } from '../../fixtures/operations/lifecycle.ts';
import { applyStagingRedeploy, invokeTool } from '../../fixtures/operations/mcp.ts';
import { notifyRelease } from '../../fixtures/entities/world.ts';
import {refreshStoppedSummary} from '../../fixtures/operations/recovery.ts';
import {failNextEnrollment} from '../../fixtures/operations/setup.ts';
import {issuerNotice} from '../../fixtures/runtime/issuer-notices.ts';
import {loginFailure,standaloneAddress} from '../../fixtures/scenarios/identity.ts';
import { templates, identityAsset, identityPage } from './server/identity.ts';
import { presentation } from '../../../apps/web/src/server/presentation.ts';
import { defineMiddleware } from 'astro:middleware';
import { composeWebGateway } from '../../../apps/web/src/server/gateway.ts';
import { catalog } from '../../viewer/catalog/index.ts';
import { context, operatorSession, reset, session } from '../../fixtures/runtime/session.ts';
import {linkFunding} from '../../fixtures/operations/credits.ts';
import { bridge } from './server/preview.ts';
import { changeCreditReview, observeProjectInvoice } from '../../fixtures/operations/project-credit-subscription.ts';

export const onRequest = defineMiddleware(async (ctx,next) => {
  const { pathname, search: query, origin } = ctx.url;
  if (pathname.startsWith('/identity-assets/')) return identityAsset(pathname.slice(17));
  if (pathname === '/viewer' || pathname === '/viewer-reviews' || pathname.startsWith('/history/') || pathname === '/reference') return next();
  const match = /^\/preview\/([0-9a-f-]{36})\/([a-z0-9-]+)(\/.*)?$/.exec(pathname);
  // A product handler's Astro.rewrite('/404') re-enters middleware.
  // The outer request already owns session, presentation and link rewriting.
  if (pathname==='/404' && context.getStore()) return next();
  if (!match) return ctx.redirect('/viewer');
  const [, id, key, path = '/'] = match;
  const screen = catalog.screens[key!];
  if (!screen?.scenario || !screen.url) return new Response('Unknown fixture', {status:404});
  const base = '/preview/' + id + '/' + key;
  if (path==='/fixtures/inbox' && ctx.request.method==='POST') {
    if (ctx.request.headers.get('origin')!==origin) return new Response(null,{status:403});
    const inbox=await ctx.request.text();
    if ((inbox!=='empty' && inbox!=='failed-build') || !screen.actions?.some(a=>a.initialInbox===inbox))
      return new Response(null,{status:400});
    try {
      session(id!,key!,screen.scenario,origin,inbox);
    } catch {
      return new Response(null,{status:409});
    }
    return new Response(null,{status:204});
  }
  const run = session(id!,key!,screen.scenario,origin);
  if (run.screen !== key) return new Response('Mismatched session',{status:409});
  if (ctx.request.method==='POST' && path==='/fixtures/reset-mail/advance' && !query)
    return ctx.request.headers.get('origin')===origin ? advanceReset(run) : new Response(null,{status:403});
  if (ctx.request.method==='GET' && !query) {
    if (path.startsWith('/fixtures/issuer-mail/')) {
      const event=path.slice('/fixtures/issuer-mail/'.length);
      if (!screen.actions?.some(a=>a.issuerNotice===event)) return new Response(null,{status:409});
      return issuerNotice(event,run.state.scenario==='identity-private'?'private':'login',base);
    }
    const mail=readVerification(run,path,base,ctx.request.headers.get('cookie')??'') ?? readReset(run,path,base);
    if (mail) return mail;
  }
  if ((path==='/fixtures/address-mail' || path==='/fixtures/address-mail/confirm') && ctx.request.method==='GET' && !query) {
    if (run.operator!==run.state || !screen.actions?.some(a=>a.addressMail)) return new Response(null,{status:409});
    return addressMail(run.state,path,base);
  }
  if (path==='/fixtures/reporter-origin' && ctx.request.method==='POST') {
    if (ctx.request.headers.get('origin')!==origin || run.state.scenario!=='connect-feedback' || run.reporterGrant)
      return new Response(null,{status:403});
    const site=await ctx.request.text();
    if (!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(site) || !URL.canParse(site) || site===origin)
      return new Response(null,{status:400});
    run.reporterGrant=new ReporterGrant(site);
    return new Response(null,{status:204});
  }
  if (path==='/events/receipt-copy' && ctx.request.method==='POST') {
    if (ctx.request.headers.get('origin')!==origin || run.operator!==run.state || run.destination)
      return new Response(null,{status:403});
    const event=await ctx.request.text() as Transfer;
    if (!screen.actions?.some(a=>a.receiptCopy===event)) return new Response(null,{status:400});
    return new Response(null,{status:registryObservation(run.state,event)?204:409});
  }
  if (path==='/events/receipt-event' || path==='/fixtures/receipt-event') {
    if (run.operator!==run.state || run.destination) return new Response(null,{status:409});
    const write=path.startsWith('/events/');
    if (ctx.request.method!==(write?'POST':'GET') || write && ctx.request.headers.get('origin')!==origin)
      return new Response(null,{status:403});
    const event=(write?await ctx.request.text():ctx.url.searchParams.get('event')) as ReceiptEvent;
    if (!Object.hasOwn(receiptEvents,event) || key!==buyerSource(event) || !screen.actions?.some(a=>a.receiptEvent===event))
      return new Response(null,{status:400});
    if (write) return new Response(null,{status:receiveReceipt(run.state,event)?204:409});
    return receiptNotice(run.state,event,base);
  }
  if (path==='/events/credit-review-expired' && ctx.request.method==='POST' && !query) {
    if (ctx.request.headers.get('origin')!==origin || run.destination || run.funding ||
        !screen.actions?.some(a=>a.creditIntent==='stale') || await ctx.request.text()!=='review-dns')
      return new Response(null,{status:403});
    const {invalidateCreditReview}=await import('../../fixtures/operations/credits.ts');
    const hub=world('report-review',origin);
    linkFunding(run.state,hub);
    if (!invalidateCreditReview(run.state,hub)) return new Response(null,{status:409});
    run.funding=hub;
    return new Response(null,{status:204});
  }
  if (path==='/events/paid-review' && ctx.request.method==='POST' && !query) {
    if (ctx.request.headers.get('origin')!==origin || run.destination || run.funding ||
        run.operator!==run.state || run.state.scenario!=='report-clarification' ||
        await ctx.request.text()!=='pf-1047') return new Response(null,{status:403});
    const {paidReview}=await import('../../fixtures/operations/report-settlement.ts');
    const hub=world('report-review-paid',origin);
    if (!paidReview(hub) || run.state.intents.size || run.state.reports.get('pf-1047')?.status!=='clarification_needed' ||
        run.state.reports.get('pf-1047')?.priorityCredits || !screen.actions?.some(a=>a.paidInvoice))
      return new Response(null,{status:409});
    linkFunding(run.state,hub);
    run.funding=hub;
    return new Response(null,{status:204});
  }
  if (path==='/events/report-settlement' && ctx.request.method==='POST' && !query) {
    const {settleReport,outcomes}=await import('../../fixtures/operations/report-settlement.ts');
    const event=await ctx.request.text() as keyof typeof outcomes;
    if (ctx.request.headers.get('origin')!==origin || !run.funding || run.destination ||
        !Object.hasOwn(outcomes,event) || run.state.scenario!=='report-clarification') return new Response(null,{status:403});
    const proof=settleReport(run.state,run.funding,event);
    return proof?new Response(proof):new Response(null,{status:409});
  }
  if (path==='/events/support-queue' && ctx.request.method==='POST' && !query) {
    const {inspectQueue,supportVisits}=await import('../../fixtures/operations/triage.ts');
    const event=await ctx.request.text() as keyof typeof supportVisits;
    if (ctx.request.headers.get('origin')!==origin || run.operator!==run.state || run.destination ||
        !screen.actions?.some(a=>a.supportVisit===event)) return new Response(null,{status:403});
    const proof=inspectQueue(run.state,event);
    return proof?new Response(proof):new Response(null,{status:409});
  }
  if (path==='/events/support-worker' && ctx.request.method==='POST' && !query) {
    const {observeWorker,workerEvents}=await import('../../fixtures/operations/triage.ts');
    const event=await ctx.request.text() as keyof typeof workerEvents;
    if (ctx.request.headers.get('origin')!==origin || run.operator!==run.state || run.destination ||
        !screen.actions?.some(a=>a.workerEvent===event)) return new Response(null,{status:403});
    const proof=observeWorker(run.state,event);
    return proof?new Response(proof):new Response(null,{status:409});
  }
  if (path==='/events/studio-image-missing' && ctx.request.method==='POST' && !query) {
    if (ctx.request.headers.get('origin')!==origin || run.operator!==run.state || run.destination ||
        !screen.actions?.some(a=>a.studioPull==='missing')) return new Response(null,{status:403});
    return new Response(null,{status:loseStudioImage(run.state)?204:409});
  }
  if (path==='/events/workbench-build' && ctx.request.method==='POST' && !query) {
    const event=await ctx.request.text();
    const step=event==='authorized'?'built':event;
    if (ctx.request.headers.get('origin')!==origin || run.operator!==run.state || run.destination ||
        !screen.actions?.some(a=>a.buildStep===step)) return new Response(null,{status:403});
    return new Response(null,{status:observeBuild(run.state,event)?204:409});
  }
  if (path==='/events/grant-loss' && ctx.request.method==='POST' && !query) {
    const event=await ctx.request.text();
    if (ctx.request.headers.get('origin')!==origin || run.operator!==run.state || run.destination ||
        !screen.actions?.some(a=>a.grantLoss===event)) return new Response(null,{status:403});
    return new Response(null,{status:loseGrant(run.state,event)?204:409});
  }
  if (path==='/events/github-expired' && ctx.request.method==='POST' && !query) {
    if (ctx.request.headers.get('origin')!==origin || run.operator!==run.state || run.destination ||
        !screen.actions?.some(a=>a.importExpired)) return new Response(null,{status:403});
    return new Response(null,{status:expireImportGrant(run.state)?204:409});
  }
  if (path==='/events/resource-observed' && ctx.request.method==='POST' && !query) {
    if (ctx.request.headers.get('origin')!==origin || run.operator!==run.state || run.destination)
      return new Response(null,{status:403});
    const task=await ctx.request.text() as ResourceObservation;
    if (!task || !screen.actions?.some(a=>a.resourceObservation===task)) return new Response(null,{status:400});
    return new Response(null,{status:observeResource(run.state,task)?204:409});
  }
  if (path==='/events/order' && ctx.request.method==='POST' && !query) {
    if (ctx.request.headers.get('origin')!==origin || run.operator!==run.state || run.destination)
      return new Response(null,{status:403});
    const event=await ctx.request.text() as OrderEvent;
    if (!event || !screen.actions?.some(a=>a.orderEvent===event)) return new Response(null,{status:400});
    return new Response(null,{status:queueOrderEvent(run.state,event)?204:409});
  }
  if (path==='/events/starter-source' && ctx.request.method==='POST' && !query) {
    if (ctx.request.headers.get('origin')!==origin || run.operator!==run.state || run.destination ||
        !screen.actions?.some(a=>a.control?.record==='starterListing')) return new Response(null,{status:403});
    return new Response(null,{status:receiveStarter(run.state)?204:409});
  }
  if (path==='/events/team-activity' || path==='/fixtures/team-activity') {
    if (run.operator!==run.state || run.destination) return new Response(null,{status:409});
    const write=path.startsWith('/events/');
    if (ctx.request.method!==(write?'POST':'GET') || write && ctx.request.headers.get('origin')!==origin)
      return new Response(null,{status:403});
    const event=(write?await ctx.request.text():ctx.url.searchParams.get('event')) as Activity;
    if (!event || !screen.actions?.some(a=>(a.decisionNotice??a.ownerObservation??a.settingNotice??a.providerNotice??a.sourceNotice??a.sellerNotice)===event)) return new Response(null,{status:400});
    if (write) return new Response(null,{status:receiveActivity(run.state,event)?204:409});
    return decisionMail(run.state,event,base);
  }
  if (path==='/events/agent-notice' || path==='/fixtures/agent-notice') {
    if (run.operator!==run.state || run.destination) return new Response(null,{status:409});
    const write=path.startsWith('/events/');
    if (ctx.request.method!==(write?'POST':'GET') || write && ctx.request.headers.get('origin')!==origin)
      return new Response(null,{status:403});
    const event=(write?await ctx.request.text():ctx.url.searchParams.get('event')) as AgentNotice;
    if (!Object.hasOwn(notices,event) || key!==notices[event].source || !screen.actions?.some(a=>a.agentNotice===event))
      return new Response(null,{status:400});
    if (write) return new Response(null,{status:observeAgent(run.state,event)?204:409});
    return agentMessage(run.state,event,base);
  }
  if (path==='/events/recovery-alert' || path==='/fixtures/recovery-alert') {
    if (run.operator!==run.state || run.destination) return new Response(null,{status:409});
    const write=path.startsWith('/events/');
    if (ctx.request.method!==(write?'POST':'GET') || write && ctx.request.headers.get('origin')!==origin)
      return new Response(null,{status:403});
    const event=(write?await ctx.request.text():ctx.url.searchParams.get('event')) as RecoveryAlert;
    if (!Object.hasOwn(recoveryAlerts,event) || key!==alertSource(event) || !screen.actions?.some(a=>a.recoveryAlert===event))
      return new Response(null,{status:400});
    if (write) return new Response(null,{status:receiveRecoveryAlert(run.state,event)?204:409});
    return recoveryMessage(run.state,event,base);
  }
  if (path==='/fixtures/consumer-moved' && ctx.request.method==='GET' && !query) {
    if (!screen.actions?.some(a=>a.dependencyVisit==='moved') || run.operator!==run.state || run.destination)
      return new Response(null,{status:409});
    return migrationMessage(run.state,base);
  }
  if (path==='/fixtures/access-requested' && ctx.request.method==='GET' && !query) {
    if (!screen.actions?.some(a=>a.accessStep==='queue') || run.operator!==run.state || run.destination)
      return new Response(null,{status:409});
    return requestNotification(run.state,base);
  }
  if (path==='/fixtures/access-approved' && ctx.request.method==='GET' && !query) {
    if (!screen.actions?.some(a=>a.accessStep==='notify') || run.operator!==run.state || run.destination)
      return new Response(null,{status:409});
    return accessNotification(run.state,base);
  }
  if (path==='/fixtures/saved-platforms' && ctx.request.method==='GET' && !query) {
    if (!screen.actions?.some(a=>a.notification==='saved-platforms') || run.operator!==run.state || run.destination)
      return new Response(null,{status:409});
    return savedMarketplace(run.state,base);
  }
  if (path.startsWith('/fixtures/workbench-mail/') && ctx.request.method==='GET' && !query) {
    const kind=screen.actions?.find(a=>a.workbenchEntry && path==='/fixtures/workbench-mail/'+a.workbenchEntry)?.workbenchEntry;
    if (!kind || run.operator!==run.state || run.destination) return new Response(null,{status:409});
    return workbenchMessage(run.state,kind,base);
  }
  if (path.startsWith('/fixtures/publisher-mail/') && ctx.request.method==='GET' && !query) {
    const kind=screen.actions?.find(a=>a.publisherMail && path==='/fixtures/publisher-mail/'+a.publisherMail)?.publisherMail;
    if (!kind || run.operator!==run.state || run.destination) return new Response(null,{status:409});
    const hub=world(publisherMail[kind].scenario,origin);
    const mail=publisherMessage(run.state,hub,kind,base);
    if (mail.ok) run.destination=hub;
    return mail;
  }
  if (path.startsWith('/fixtures/studio-mail/') && ctx.request.method==='GET' && !query) {
    const kind=screen.actions?.find(a=>a.studioMail && path==='/fixtures/studio-mail/'+a.studioMail)?.studioMail;
    if (!kind || run.operator!==run.state || run.destination) return new Response(null,{status:409});
    const site=world(studioMail[kind].scenario,origin);
    if (kind==='launch-connect' || launchNotice(kind)) startLaunch(site);
    if (packageNotice(kind)) startStoreReview(site);
    const mail=studioMessage(run.state,site,kind,base);
    if (mail.ok) run.destination=site;
    return mail;
  }
  if (path.startsWith('/fixtures/ballot-mail/') && ctx.request.method==='GET' && !query) {
    const kind=screen.actions?.find(a=>a.ballotMail && path==='/fixtures/ballot-mail/'+a.ballotMail)?.ballotMail;
    if (!kind || run.operator!==run.state || run.destination) return new Response(null,{status:409});
    const site=world(ballotMail[kind].scenario,origin);
    const mail=ballotMessage(run.state,site,kind,base);
    if (mail.ok) run.destination=site;
    return mail;
  }
  if (path.startsWith('/fixtures/backup-mail/') && ctx.request.method==='GET' && !query) {
    const kind=screen.actions?.find(a=>a.backupMail && path==='/fixtures/backup-mail/'+a.backupMail)?.backupMail;
    if (!kind || run.operator!==run.state || run.destination) return new Response(null,{status:409});
    const site=world(backupMail[kind].scenario,origin);
    const mail=backupMessage(run.state,site,kind,base);
    if (mail.ok) run.destination=site;
    return mail;
  }
  if (path==='/fixtures/invitation-mail' && ctx.request.method==='GET' && !query) {
    if (!screen.actions?.some(a=>a.privateInvitation) || run.operator!==run.state || run.destination)
      return new Response(null,{status:409});
    const site=world('continue-to-app',origin);
    const mail=invitationMail(run.state,site,base);
    if (mail.ok) run.destination=site;
    return mail;
  }
  const fundingPath=path.startsWith('/priority-credits/feedback/') && run.state.installation.role==='spoke';
  if (fundingPath) {
    const intent=run.state.intents.get(path.slice('/priority-credits/feedback/'.length));
    if (!intent || !run.state.reports.has(intent.reportId) || run.destination ||
        !run.state.scenario.startsWith('report-')) return new Response(null,{status:404});
    if (!run.funding) {
      const hub=world('report-review',origin);
      linkFunding(run.state,hub);
      run.funding=hub;
    }
  }
  const w = fundingPath ? run.funding! : run.destination && (!path.startsWith('/marketplace') || run.destination.scenario==='public' ||
      (run.destination.scenario==='edition-preview' && screen.actions?.some(a=>a.studioMail==='compare-public'))) ? run.destination : run.state;
  if (path==='/fixtures/dock-condition' && ctx.request.method==='POST') {
    if (ctx.request.headers.get('origin')!==origin) return new Response(null,{status:403});
    const requested=await ctx.request.text();
    const condition=screen.actions?.find(a=>a.dockCondition===requested)?.dockCondition;
    if (!condition || run.destination || !configureDock(w,condition)) return new Response(null,{status:409});
    run.dock='feedback';
    return new Response(null,{status:204});
  }
  if (path==='/fixtures/launch-owner' && ctx.request.method==='POST') {
    if (ctx.request.headers.get('origin')!==origin) return new Response(null,{status:403});
    if (!screen.actions?.some(a=>a.resumeHub) || run.destination || run.operator || w.scenario!=='public' ||
        w.installation.role!=='hub' || w.session.installationId!==w.installation.id || w.session.subjectId!=='adrian' ||
        !w.teams.some(t=>t.id==='fractalsynapse' && t.role==='owner')) return new Response(null,{status:409});
    run.operator=w;
    return new Response(null,{status:204});
  }
  if (path==='/fixtures/integration-owner' && ctx.request.method==='POST') {
    if (ctx.request.headers.get('origin')!==origin) return new Response(null,{status:403});
    if (!screen.actions?.some(a=>a.integrationOwner) || run.destination || run.operator ||
        !w.teams.some(t=>t.id===w.store.teamId && t.role==='owner')) return new Response(null,{status:409});
    run.operator=w;
    return new Response(null,{status:204});
  }
  if (path==='/fixtures/hub-operator' && ctx.request.method==='POST') {
    if (ctx.request.headers.get('origin')!==origin) return new Response(null,{status:403});
    const release=await ctx.request.text();
    if (!release || !screen.actions?.some(a=>a.hubRelease===release) || w.installation.role!=='hub' ||
        run.destination || run.operator) return new Response(null,{status:409});
    run.operator=w;
    return new Response(null,{status:204});
  }
  if (path==='/events/report-archive' && ctx.request.method==='POST' && !query) {
    if (ctx.request.headers.get('origin')!==origin || run.operator || run.state.traces.length || run.destination ||
        !screen.actions?.some(a=>a.dockEntry==='evidence') || await ctx.request.text()!=='pf-1047')
      return new Response(null,{status:403});
    const {archivedSubmission}=await import('../../fixtures/operations/credits.ts');
    return new Response(null,{status:archivedSubmission(run.state)?204:409});
  }
  // Select the installed dock applications before visiting the source page.
  // This fixture option never changes the reports or the active conversation.
  if (path === '/fixtures/dock' && ctx.request.method === 'POST') {
    if (ctx.request.headers.get('origin') !== origin) return new Response(null,{status:403});
    if (!screen.actions?.some(a=>a.dockStep || a.creditRequest || a.control?.frame==='feedback') || await ctx.request.text()!=='feedback')
      return new Response(null,{status:400});
    run.dock='feedback';
    return new Response(null,{status:204});
  }
  if (path==='/events/dependency' && ctx.request.method==='POST') {
    if (ctx.request.headers.get('origin')!==origin || run.operator!==w || run.destination)
      return new Response(null,{status:403});
    const event=await ctx.request.text() as Visit;
    if (!screen.actions?.some(a=>a.dependencyVisit===event)) return new Response(null,{status:400});
    return new Response(null,{status:observeDependency(w,event)?204:409});
  }
  if (path==='/events/resume' && ctx.request.method==='POST') {
    if (ctx.request.headers.get('origin')!==origin || run.operator!==w || run.destination)
      return new Response(null,{status:403});
    const event=await ctx.request.text() as ResumeObservation;
    if (!screen.actions?.some(a=>a.resumeObservation===event)) return new Response(null,{status:400});
    return new Response(null,{status:observeResume(w,event)?204:409});
  }
  if (path === '/events/review' && ctx.request.method === 'POST') {
    if (ctx.request.headers.get('origin')!==origin) return new Response(null,{status:403});
    const event=await ctx.request.text();
    if (!screen.actions?.some(a=>a.reviewObservation===event)) return new Response(null,{status:400});
    return new Response(null,{status:observeReview(w,event)?204:409});
  }
  if (path==='/events/account' && ctx.request.method==='POST') {
    if (ctx.request.headers.get('origin')!==origin) return new Response(null,{status:403});
    const name=await ctx.request.text();
    const event=screen.actions?.find(a=>a.accountEvent===name)?.accountEvent;
    if (!event || w!==run.operator) return new Response(null,{status:400});
    return new Response(null,{status:await observeAccount(w,event)?204:409});
  }
  if (path==='/events/catalog' && ctx.request.method==='POST') {
    if (ctx.request.headers.get('origin')!==origin) return new Response(null,{status:403});
    const event=await ctx.request.text();
    if (!screen.actions?.some(a=>a.integrationBrowse===event)) return new Response(null,{status:400});
    return new Response(null,{status:catalogEvent(w,event)?204:409});
  }
  if (path==='/events/integration-review' && ctx.request.method==='POST') {
    if (ctx.request.headers.get('origin')!==origin) return new Response(null,{status:403});
    const event=await ctx.request.text();
    if ((event!=='official-published' && event!=='history-synced' && event!=='release-changed') ||
        !screen.actions?.some(a=>a.integrationReview===event)) return new Response(null,{status:400});
    return new Response(null,{status:receiveReview(w,event)?204:409});
  }
  if (path==='/events/team' && ctx.request.method==='POST') {
    if (ctx.request.headers.get('origin')!==origin) return new Response(null,{status:403});
    const name=await ctx.request.text();
    if (name==='reissue' && screen.actions?.some(a=>a.teamEvent==='invite-recalled'))
      return new Response(null,{status:reissueInvitation(w)?204:409});
    const event=screen.actions?.find(a=>a.teamEvent===name)?.teamEvent;
    if (!event) return new Response(null,{status:400});
    return new Response(null,{status:observeTeam(w,event)?204:409});
  }
  if (path==='/events/revoke-membership' && ctx.request.method==='POST') {
    if (ctx.request.headers.get('origin')!==origin) return new Response(null,{status:403});
    const slug=await ctx.request.text();
    if (!slug || !screen.actions?.some(a=>a.revokeMembership===slug)) return new Response(null,{status:400});
    return new Response(null,{status:revokeMembership(w,slug)?204:409});
  }
  if (path==='/events/stopped-summary' && ctx.request.method==='POST') {
    if (ctx.request.headers.get('origin')!==origin || !screen.actions?.some(a=>a.retainedStep==='summary'))
      return new Response(null,{status:403});
    return new Response(null,{status:refreshStoppedSummary(w)?204:409});
  }
  if (path==='/events/enrollment-outage' && ctx.request.method==='POST') {
    if (ctx.request.headers.get('origin')!==origin || !screen.actions?.some(a=>a.setupChoice==='outage'))
      return new Response(null,{status:403});
    return new Response(null,{status:failNextEnrollment(w)?204:409});
  }
  if (path === '/events/progress' && ctx.request.method === 'POST') {
    if (ctx.request.headers.get('origin') !== origin) return new Response(null,{status:403});
    const event=await ctx.request.text();
    if (!screen.actions?.some(a=>a.progressEvent===event || event==='readiness-timeout' && a.agentStep==='timeout' || event==='inventory-unavailable' && a.watchRemoval==='unavailable')) return new Response(null,{status:400});
    return new Response(null,{status:progressObservation(w.change,event)?204:409});
  }
  if (path==='/events/treedx-pull' && ctx.request.method==='POST' && !query) {
    if (ctx.request.headers.get('origin')!==origin || run.operator!==run.state || run.destination ||
        !screen.actions?.some(a=>a.registryRefusal)) return new Response(null,{status:403});
    return new Response(null,{status:refusePull(run.state)?204:409});
  }
  if (path === '/events/field-notes' && ctx.request.method === 'POST') {
    if (ctx.request.headers.get('origin')!==origin) return new Response(null,{status:403});
    const event=await ctx.request.text();
    if ((event!=='app-available' && event!=='candidate-verified' && event!=='concurrent-promotion') || !screen.actions?.some(a=>a.fieldObservation===event))
      return new Response(null,{status:400});
    return new Response(null,{status:observeFieldNotes(w,event)?204:409});
  }
  if (path === '/events/inbox' && ctx.request.method === 'POST') {
    if (ctx.request.headers.get('origin')!==origin) return new Response(null,{status:403});
    const event=await ctx.request.text();
    if (event!=='release_published' || !screen.actions?.some(a=>a.inboxEvent===event))
      return new Response(null,{status:400});
    return new Response(null,{status:notifyRelease(w)?204:409});
  }
  if (path==='/events/owner-report' && ctx.request.method==='POST' && !query) {
    if (ctx.request.headers.get('origin')!==origin || run.destination || w!==run.state) return new Response(null,{status:403});
    const value=await ctx.request.text();
    const mode=screen.actions?.find(a=>a.ownerReport===value)?.ownerReport;
    if (!mode) return new Response(null,{status:400});
    const {recordOwnerReport}=await import('../../fixtures/operations/launch.ts');
    return new Response(null,{status:recordOwnerReport(w,mode)?204:409});
  }
  if (path==='/events/credential-check' && ctx.request.method==='POST') {
    if (ctx.request.headers.get('origin')!==origin) return new Response(null,{status:403});
    if (key!=='managed-app-rotation-review' || !screen.actions?.some(a=>a.observeThrough==='failed'))
      return new Response(null,{status:400});
    return new Response(null,{status:expectCredentialFailure(w.change)?204:409});
  }
  if (path==='/events/workspace-service' && ctx.request.method==='POST') {
    if (ctx.request.headers.get('origin')!==origin) return new Response(null,{status:403});
    const name=await ctx.request.text();
    const event=screen.actions?.find(a=>a.serviceEvent===name)?.serviceEvent;
    if (!event) return new Response(null,{status:400});
    return new Response(null,{status:observeService(w,event)?204:409});
  }
  if (path === '/events/health' && ctx.request.method === 'POST') {
    if (ctx.request.headers.get('origin') !== origin) return new Response(null,{status:403});
    const event=await ctx.request.text();
    if ((event!=='health-overdue' && event!=='endpoint-down') || !screen.actions?.some(a=>a.healthEvent===event))
      return new Response(null,{status:400});
    return new Response(null,{status:workbenchHealth(w,event)?204:409});
  }
  if (path==='/events/refund' && ctx.request.method==='POST') {
    if (ctx.request.headers.get('origin')!==origin) return new Response(null,{status:403});
    return new Response(null,{status:refundEvent(w,await ctx.request.text())?204:409});
  }
  if (path === '/events/project-credit-review' && ctx.request.method === 'POST') {
    if (ctx.request.headers.get('origin') !== origin) return new Response(null,{status:403});
    return new Response(null,{status:changeCreditReview(w,await ctx.request.text())?204:409});
  }
  if (path === '/events/project-credit-payment' && ctx.request.method === 'POST') {
    if (ctx.request.headers.get('origin')!==origin) return new Response(null,{status:403});
    return new Response(null,{status:observeProjectInvoice(w,await ctx.request.text())?204:409});
  }
  const fixtureInvoice = /^\/payments\/project-credits\/(platfolio|shared-identity)$/.exec(path);
  if (fixtureInvoice && w.scenario.startsWith('priorities-credit-subscription')) {
    const project = fixtureInvoice[1]!;
    const prior = base+'/dashboard/teams/harbor-studio/projects/'+project+'/priorities?funding=pending';
    if (ctx.request.method==='POST') {
      if (ctx.request.headers.get('origin')!==origin || !observeProjectInvoice(w,project)) return new Response(null,{status:409});
      return ctx.redirect(prior,303);
    }
    return new Response('<!doctype html><title>Sandbox invoice</title><main><h1>Sandbox invoice</h1><form method="post"><button type="submit">Simulate payment</button></form><a href="'+prior+'">Return to project</a></main>',
      {headers:{'Content-Type':'text/html','Cache-Control':'no-store'}});
  }
  if (path === '/events/search' && ctx.request.method === 'POST') {
    if (ctx.request.headers.get('origin') !== origin) return new Response(null,{status:403});
    const event=await ctx.request.text();
    if ((event!=='recover' && event!=='unavailable') || !screen.actions?.some(a=>a.searchStep===event))
      return new Response(null,{status:400});
    if (w.searchUnavailable !== (event==='recover')) return new Response(null,{status:409});
    w.searchUnavailable=event==='unavailable';
    return new Response(null,{status:204});
  }
  if (path === '/events/dns' && ctx.request.method === 'POST') {
    if (ctx.request.headers.get('origin')!==origin) return new Response(null,{status:403});
    return new Response(null,{status:observeZone(w,await ctx.request.text())?204:409});
  }
  if (path === '/events/publication' && ctx.request.method === 'POST') {
    if (ctx.request.headers.get('origin') !== origin) return new Response(null, {status:403});
    const status = await ctx.request.text();
    if (!screen.actions?.some(a=>a.publisherEvent===status)) return new Response(null,{status:400});
    return new Response(null,{status:publicationEvent(w,status)?204:409});
  }
  if (path === '/reset' && ctx.request.method === 'POST') {
    reset(id!);
    return new Response(null, {status:204});
  }
  if (path === '/trace') return Response.json({actor:w.session.subjectId,installation:w.installation.id,scenario:w.scenario,
    http:run.funding ? [...run.state.traces,...run.funding.traces] : run.destination && (run.state.scenario==='managed-public' || w.scenario==='continue-to-app' || screen.actions?.some(a=>a.publisherMail && publisherMail[a.publisherMail].scenario===w.scenario) || screen.actions?.some(a=>a.studioMail && studioMail[a.studioMail].scenario===w.scenario) || screen.actions?.some(a=>a.ballotMail && ballotMail[a.ballotMail].scenario===w.scenario) || screen.actions?.some(a=>a.backupMail && backupMail[a.backupMail].scenario===w.scenario)) ? [...run.state.traces,...w.traces] : w.traces, mcp:w.toolTraces},{headers:{'Cache-Control':'no-store'}});
  if (path==='/events/agent' && ctx.request.method==='POST') {
    if (ctx.request.headers.get('origin')!==origin || !screen.actions?.some(a=>a.agentApply || a.agentStep==='apply'))
      return new Response(null,{status:403});
    return applyStagingRedeploy(w);
  }
  if (path === '/mcp' && ctx.request.method==='POST') {
    const request = await ctx.request.json().catch(()=>null);
    if (typeof request?.name!=='string') return new Response('Expected a tool name',{status:400});
    return invokeTool(w,request.name,request.arguments ?? {});
  }
  if (path === '/chat') return new Response('<h2>Chat</h2><p>Design example</p><label>Message <textarea></textarea></label>',
    {headers:{'Content-Type':'text/html'}});
  if (path === '/handoff') return new Response('External handoff simulated. Return to the previous page to continue.');
  if (path === '/viewer' || path.startsWith('/preview/')) return new Response(null,{status:404});
  const url = new URL(origin);
  url.pathname = path;
  url.search = query;
  if (path==='/feedback-connect' && w.scenario==='connect-feedback' && !query && ctx.request.method==='GET') {
    url.search = new URLSearchParams({project:'platfolio',origin:'https://studio.example',
      nonce:'11111111-1111-4111-8111-111111111111',frameNonce:'22222222-2222-4222-8222-222222222222'}).toString();
  }
  // A signed-in picker remains signed in while browsing other releases.
  if (w.scenario==='destination' && path.endsWith('/deploy') && path===screen.url) run.operator=w;
  const authenticated = operatorSession(run, w, path, url.searchParams) || (path.startsWith('/integrations/') && path+query===screen.url && url.searchParams.has('choose')) ||
    path.startsWith('/priority-credits/') || path==='/feedback-connect' || (path.endsWith('/deploy') && path===screen.url) || path.startsWith('/embed/');
  if (path==='/sign-in' && authenticated && ctx.request.method==='GET' && query==='?intent=launch-private' &&
      screen.actions?.some(a=>a.resumeHub)) return ctx.redirect(base+'/dashboard',303);
  if (path==='/' && authenticated) return ctx.redirect(base+'/dashboard',303);
  ctx.locals.gateway = composeWebGateway({ PLATFOLIO_DEPLOY_PROFILE: w.installation.role,PLATFOLIO_INTEGRATION_MARKETPLACE:integrationMarketplace(w.scenario)?'on':'off' });
  ctx.locals.browserOrigin = origin;
  ctx.locals.cookiePathPrefix = base;
  ctx.locals.presentation = presentation;
  // Keep the public address across internal route rewrites for active links
  // and sign-in continuations. Never expose internal handler names to users.
  ctx.locals.productUrl = new URL(url);
  ctx.locals.pageInputs = {
    supportAuthorization: '/support-authorization',
    ...(w.mode==='unsupported' || w.mode==='unavailable' ? {captureIssue:w.mode} : {}),
  };
  // Read a delivered result only within its authenticated, scoped notification session.
  const delivered=w===run.destination && screen.actions?.find(a=>a.studioMail && studioMail[a.studioMail].scenario===w.scenario);
  const active=delivered?delivered.destination:run.screen;
  if (ctx.request.method==='GET' && path+query===catalog.screens[active]?.url && !w.writes.size) {
    const message=w.scenario==='admin-saved' || (delivered && !w.scenario.startsWith('store-') && w.scenario!=='access-consent' && w.scenario!=='edition-ended')?undefined:entryOutcome(w);
    if (message) ctx.locals.workspaceOutcome=message;
  }
  ctx.locals.identity = authenticated ? { state:'authenticated', access:'fixture', session:w.scenario.startsWith('store-') ? {...w.session,activeTeamId:w.store.teamId} : w.session } : {state:'anonymous'};
  return context.run({...run,state:w,screen:active}, async () => {
    // Re-read backup verification under the operator's scope. A query for
    // an individual restore point must not inherit the inventory receipt.
    const teamReceipt=['commerce-development-credits-payment-recovered','commerce-seller-draft-saved','triage-released','admin-granted'].includes(w.scenario);
    if ((w.scenario==='admin-saved' || (delivered && (w.scenario==='admin-current' || teamReceipt))) && authenticated && ctx.request.method==='GET') {
      const event=receipt(w);
      const teamId=event?.target.teamId;
      if (event && teamId) {
        const session={...w.session,recentResult:{teamId,eventId:event.id}};
        const team=teamReceipt?
          w.teams.find(t=>t.id===teamId && t.role==='owner'):undefined;
        const message=await recentResult(productClient(),session,team,new URL(path+query,w.installation.origin));
        if (message) ctx.locals.workspaceOutcome=message;
      }
    }
    if (w.fleet.job && path==='/dashboard/operations/'+w.fleet.job.id) {
      const job = await productClient().GET('/operations/{operationId}',{params:{path:{operationId:w.fleet.job.id}}});
      if (job.data?.state==='succeeded') return ctx.redirect(base+new URL(job.data.link.href).pathname,303);
    }
    if (path.startsWith('/priority-credits/feedback/')) {
      ctx.locals.gateway=composeWebGateway({PLATFOLIO_DEPLOY_PROFILE:'hub'});
      const intent=w.intents.get(path.slice('/priority-credits/feedback/'.length));
      if (intent?.confirmed && ctx.request.method==='GET') {
        url.pathname='/feedback-result';
        url.searchParams.set('id',intent.id);
      }
    }
    if (path.startsWith('/dashboard/operations/') && ctx.request.method==='GET' && ctx.request.headers.get('accept')==='application/json') {
      advanceCheckpoint(w,path.slice('/dashboard/operations/'.length));
      tick(w.change,path.slice('/dashboard/operations/'.length));
      settle(w);
      settleDomain(w);
      settleConnection(w);
    }
    if (path.endsWith('/domains') && !w.domains.workspace && ctx.request.method==='GET' && ctx.request.headers.get('sec-fetch-dest')==='empty') {
      if (path==='/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains' &&
          ['domains-manual','domains-records','domains-issuing'].includes(w.scenario)) {
        observeAppDomain(w,w.domains.mode==='issuing'?'ready':'issuing');
      } else w.domains.items.forEach(advance);
    }
    const start = w.traces.length;
    if (w.owner && ctx.locals.gateway.has('workspace-setup') &&
        (path==='/dashboard' || path==='/dashboard/setup' || path.startsWith('/dashboard/administration'))) {
      const {data} = await productClient().GET('/setup');
      if (data) ctx.locals.privateSetup=data;
      if (data?.required && path!=='/dashboard/setup') return ctx.redirect(base+'/dashboard/setup',303);
    }
    const linking = path==='/identity/link' && w.account.linkPending;
    if (path==='/identity/link/complete' && ctx.request.method==='POST' && w.account.linkPending) {
      const result = await productClient().POST('/account/hub-link/confirmation', {
        body:{state:linkState,issuer:w.account.federation.issuer!,code:'example'},
      });
      return new Response(null,{status:result.response.status});
    }
    const receiptLogin = (w.scenario==='edition-sign-in' || w.scenario==='edition-retained' && w.editions.loginRequested) && url.searchParams.get('authenticate')==='1' &&
      path==='/dashboard/teams/product-engineering/marketplace/acquisitions/field-021';
    if (ctx.request.method==='GET' && w.scenario==='identity' && ctx.cookies.get('local_issuer_session')?.value==='standalone') {
      const standalone=standaloneAddress(path,url.search);
      if (standalone) return ctx.redirect(base+standalone,303);
    }
    const failure=path==='/sign-in' && ctx.request.method==='GET' && ['identity','identity-hub'].includes(w.scenario)
      ? loginFailure(url.searchParams.get('step')||'login',ctx.cookies.get('local_login_event')?.value) : undefined;
    const identity = receiptLogin || linking || Object.hasOwn(templates,path);
    if (w.scenario==='report-external' && path==='/external/starter-web/domains') url.pathname='/report-host';
    if (w.enrollment && (path===entryPath || path===screen.gateway) && url.searchParams.has('enroll')) url.pathname='/enroll';
    const inputs = await projection(ctx,url);
    if (inputs && !(inputs instanceof Response)) Object.assign(ctx.locals.pageInputs!,inputs);
    // Projected actions have already processed the request. A validation error
    // renders the GET of the same page, without submitting the action twice.
    const entry = inputs && ctx.request.method==='POST' ? new Request(url) : url;
    const response = inputs instanceof Response ? inputs : identity && (failure || path!=='/sign-in') ? identityPage(linking || receiptLogin ? '/sign-in' : path as keyof typeof templates,base,linking,url.searchParams.get('step') ?? '',w.installation.role==='spoke',receiptLogin ? path : failure) : await next(entry);
    const location = response.headers.get('location');
    if (location) {
      const target = new URL(location,url);
      if (target.origin==='https://provider.example') {
        const [, ,team,step]=target.pathname.split('/');
        return ctx.redirect(base+'/provider?'+new URLSearchParams({team:team!,step:step!}),303);
      }
      if (target.origin==='https://checkout.stripe.com' && target.pathname.startsWith('/pay/')) {
        return ctx.redirect(base+'/payments/'+encodeURIComponent(target.pathname.slice(5)),303);
      }
      if (target.origin==='https://connect.stripe.com' && target.pathname==='/setup/s/onboard') {
        return ctx.redirect(base+'/payments/onboard',303);
      }
      if (path.endsWith('/deploy') && target.origin===w.spokes[0]?.site && target.pathname==='/dashboard') {
        const listing=target.searchParams.get('listing');
        if (!run.destination && w.scenario==='managed-public' && (listing==='treeseed' || listing==='treedx')) {
          const destination=world('managed',origin);
          startManaged(destination,'managed-app-'+(listing==='treeseed'?'install':'provider-configure'));
          run.destination=destination;
        }
        run.destination ??= world('private-marketplace',origin);
        return ctx.redirect(base+'/dashboard'+target.search,303);
      }
      return ctx.redirect(base + (target.origin === origin ? target.pathname + target.search + target.hash : '/handoff'),303);
    }
    if (!response.headers.get('content-type')?.includes('text/html')) return response;
    // Resolve embedded documents before their module scripts mount.
    const html = (await response.text()).replace(/(<iframe[^>]* data-src=")([^"]+)"/g, (_, start, src) => {
      const dest = new URL(src,origin);
      if (dest.origin !== origin) throw new Error('Unexpected external dock source');
      return start + origin + base + dest.pathname + dest.search + '"';
    });
    // Reopening the same rejected bookmark (including a viewer reload)
    // must reproduce the mismatch. Only Cancel returns to the connection
    // without ?replace=1 and allows a fresh replacement draft.
    if (w.scenario==='access-mismatch' && w.access.replacementDraft==='rejected' &&
        ctx.request.method==='GET' && response.ok && !url.search &&
        path==='/dashboard/teams/product-engineering/connections/railway')
      w.access.replacementDraft='cancelled';
    const isolated=html.replace('data-scope="[','data-scope="[&quot;'+id+'&quot;,');
    const issues = w.traces.slice(start).filter(t=>t.issue);
    const notice = issues.length ? '<aside role="alert" data-preview-error>Part of this preview is unavailable.</aside>' : '';
    const headers = new Headers(response.headers);
    headers.delete('set-cookie');
    if (path==='/identity/action-result' && query==='?step=sent' && response.ok && ctx.request.method==='GET' &&
        isolated.includes('You should receive an email shortly')) deliverReset(run);
    if (path==='/identity/verify-email' && response.ok && ctx.request.method==='GET' &&
        isolated.includes('reviewer@example.test') && isolated.includes('Verify your email')) {
      deliverVerification(run);
      headers.set('set-cookie',verificationCookie+'; Path='+base+'/fixtures/mail; HttpOnly; SameSite=Strict');
    }
    headers.delete('content-length');
    if (headers.get('cache-control')!=='private, no-store') headers.set('cache-control','no-store');
    headers.set('content-security-policy', "connect-src 'self' ws://127.0.0.1:*; frame-src 'self'; form-action " + (identity ? "'none'" : "'self'") + "; img-src 'self' data: blob:; font-src 'self' data:");
    return new Response(isolated.replace('<head>', () => '<head>' + bridge(base,w.scenario,screen.url!,w.access.replacementDraft==='cancelled',!w.triage.workerEvent)).replace('</body>',notice + '</body>'),
      {status:response.status,headers});
  });
});
