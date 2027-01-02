import { workspaceLogo } from '../../../packages/accounts/src/image.ts';
import {acceptInvitation} from './accept-invitation.ts';
import { receipt } from '../entities/receipt.ts';
import { recordedDecision } from './decision-context.ts';
import { appOperation } from './apps.ts';
import { serviceOperation } from './services.ts';
import { launchOperation, removalStatus } from './launch.ts';
import { administrationOperation } from './administration.ts';
import { editionOperation } from './editions.ts';
import { storeOperation, visibleIntegration } from './store.ts';
import { triageOperation } from './triage.ts';
import { connectionOperation } from './connections.ts';
import { creditOperation } from './credits.ts';
import { priorityOperation } from './priorities.ts';
import { handover } from './projections.ts';
import { createHash } from 'node:crypto';
import { domainOperation } from './domains.ts';
import { commerceOperation } from './commerce.ts';
import { recoveryOperation } from './recovery.ts';
import { fleetOperation } from './fleet.ts';
import { supportOperation } from './support.ts';
import { setupOperation } from './setup.ts';
import { accountOperation } from './account.ts';
import { ok, problem, missing, denied, empty } from './response.ts';
import { activity } from '../entities/activity.ts';
import { history } from '../entities/deployments.ts';
import { approve, transition, approvedRemoval } from './lifecycle.ts';
import { createProductClient, validateRequestBody, validateResponse, type Model } from '../../nav/src/server/contracts.ts';
import { contract } from '../../viewer/catalog/index.ts';
import { team, timestamp, type World } from '../entities/world.ts';
import { current } from '../runtime/session.ts';

export const hostingReadTimeout = 18000;
const routes = [...contract.operations.values()].map(op => ({
  ...op, pattern: new RegExp('^' + op.path.replaceAll('.', '\\.').replace(/\{(\w+)\}/g, '(?<$1>[^/]+)') + '$'),
}));

async function handle(w: World, operation: string, path: Record<string,string>, query: URLSearchParams, body: Record<string,string>, request: Request) {
  const appResult=appOperation(w,operation,path,body,query,request);
  if (appResult) return appResult;
  const service=serviceOperation(w,operation,path,body,query);
  if (service) return service;
  const launch=launchOperation(w,operation,path,body);
  if (launch) return launch;
  const admin=administrationOperation(w,operation,path,body,request);
  if (admin) return admin;
  const edition=editionOperation(w,operation,path,body,request);
  if (edition) return edition;
  const packages=storeOperation(w,operation,path,body);
  if (packages) return packages;
  const connection = connectionOperation(w,operation,path,body,query,request);
  if (connection) return connection;
  const trade = commerceOperation(w,operation,path,body,query);
  if (trade) return trade;
  const fleet = fleetOperation(w,operation,path,body);
  if (fleet) return fleet;
  const inbox = triageOperation(w,operation,path,body,request);
  if (inbox) return inbox;
  const support = supportOperation(w,operation,path,body,request);
  if (support) return support;
  const prior=w.pastPromotions.get(path.planId ?? path.operationId ?? '');
  if (prior && operation!=='getPlan' && operation!=='getOperation')
    return problem(409,'This review was superseded.');
  const incident=w.incidentPlans.get(path.planId ?? path.operationId ?? path.handoverId ?? '');
  const change = prior ?? incident ?? w.change;
  const plan = change?.plan;
  const owner = w.teams.find(team=>team.id===plan?.scope.teamId);
  const job = change?.operation;
  if (operation==='getOperation' && path.operationId) {
    const backup=w.backups.jobs.get(path.operationId);
    if (backup && w.teams.some(t=>t.id===backup.scope.teamId && t.role==='owner')) return ok(backup,202);
    const setupJob = w.owner?.jobs.get(path.operationId);
    if (setupJob) return ok(setupJob,202);
    const record = w.deployments.operations.get(path.operationId);
    if (record && w.teams.some(team=>team.id===record.scope.teamId)) return ok(record,202);
  }
  if (path.planId || (path.operationId && operation!=='downloadVaultRecovery')) {
    if (!owner || !change || !plan || (path.planId ? path.planId!==plan.id : path.operationId!==job?.id)) return missing;
    if (operation==='getPlan') return ok({...plan,decision:recordedDecision(incident?{...w,change:incident}:w)?.decision});
    if (operation==='getAppReviewRecipient' && w.scenario==='managed')
      return owner.role!=='owner' ? denied : ok(w.appRecords.reviewRecipient ? { address:w.appRecords.reviewRecipient } : {});
    if (operation==='getOperation') return ok(job && {...job,decisionSubject:w.scenario==='service-backup' && job?.action==='create_checkpoint' ? undefined : recordedDecision(incident?{...w,change:incident}:w)?.decisionSubject},202);
    if (owner.role!=='owner') return denied;
    const conflict = problem(409,'The reviewed change is unavailable in this state.');
    if (operation==='approvePlan' || operation==='applyPlan') {
      if (change.decision && 'current' in change.decision && change.decision.current?.()===false) return conflict;
      if (plan.blockers.length || body.digest!==plan.digest) return conflict;
      if (operation==='approvePlan') return ok(approve(change));
      if (!change.approval || change.approval.id!==body.approvalId) return denied;
      // App access actions finish in the apply request. Their receipt does not poll.
      const immediate = w.scenario==='app-access' && plan.action==='change_enrollment' &&
        plan.scope.appId==='product-engineering-workbench' && plan.scope.environment==='staging' &&
        plan.changes[1]==='public' && ['member','admin'].includes(plan.changes[2]!) || w.scenario==='managed' && ['recover_app_account','revoke_app_grant','change_enrollment'].includes(plan.action);
      // A checkpoint restore cannot swap Railway volumes before authorization.
      const swap=plan.action==='restore' && plan.id==='restore-previous-workbench-staging' &&
        plan.evidence?.some(e=>e.link?.rel==='restore-point' && e.link?.href.endsWith('?point=previous'));
      return ok(job ?? transition(change, immediate ? 'succeeded' : swap ? 'waiting' : 'queued'),202);
    }
    if (operation === 'confirmRailwayAppProjectRemoval') {
      const project = job?.railwayAppRemoval?.project;
      if (!project || job?.state !== 'uncertain') return conflict;
      if (body.projectName !== project.name) return problem(409, 'Enter the exact Railway project name shown in the removal review.');
      project.confirmedAt = change.time;
      return ok(transition(change, 'queued'), 202);
    }
    if (operation==='cancelOperation') return job?.cancellable ? ok(transition(change,'cancelled'),202) : conflict;
    if (operation==='retryOperation') {
      if (!job?.retryable) return conflict;
      if (job.railwayAppRemoval?.disksHeldForDeletion && !job.railwayAppRemoval.project?.confirmedAt) return ok(job, 202);
      return ok(transition(change,'verifying'),202);
    }
  }
  const t = w.teams.find(v => v.id === path.teamId);
  if (path.teamId && !t) return missing;
  const members = w.members.get(t?.id ?? '') ?? [];
  const member = members.find(v => v.id === path.memberId);
  const invite = w.invitations.find(v => v.id === path.invitationId && (!t || v.teamId === t.id));
  const app = w.apps.find(v => v.id === path.appId && v.teamId === t?.id);
  if (path.appId && !app) return missing;
  const environment = (name:string) => plan && plan.scope.appId===app?.id && plan.scope.environment===name ?
    change!.environment : w.deployments.environments.get(app!.id)?.find(v=>v.name===name);
  if (path.environment && app && !app.environments.includes(path.environment)) return missing;
  const matches = (name: string) => name.toLowerCase().includes((query.get('q') ?? '').toLowerCase());
  const page = (items: unknown[], attributes: {deploymentActivity?:boolean;checkoutPaused?:boolean}={}) => {
    const offset = Number(query.get('cursor') || 0);
    const end = offset + Number(query.get('limit') || 100);
    return ok({ ...attributes, items:items.slice(offset,end), ...(end<items.length ? {nextCursor:String(end)} : {}) });
  };
  const link = (href: string) => ({ rel: 'self', href: w.installation.origin + href });
  const role = body.role === 'owner' ? 'owner' : 'member';
  if (operation==='getAppHandover' || operation==='recordAppHandoverVerification') {
    return handover(change,w.session.subjectId,path,operation==='getAppHandover'?undefined:body as unknown as Model['AppHandoverVerificationInput']);
  }
  if (t && (operation.includes('Invitation') || request.method !== 'GET') && t.role !== 'owner') return denied;
  const setup = setupOperation(w,operation,path,body);
  if (setup) return setup;
  const recovery=recoveryOperation(w,operation,path,body,app && path.environment ? environment(path.environment) : undefined);
  if (recovery) return recovery;
  const account = accountOperation(w, operation, path, body, request, page);
  if (account) return account;
  switch (operation) {
    case 'listContributors': return path.projectId==='platfolio' ? page(w.contributors) : missing;
    case 'getSession': {
      const event=receipt(w);
      const activeTeamId=w.scenario.startsWith('priorities-') ? w.commerce.teamId :
        w.scenario.startsWith('store-') ? w.store.teamId : undefined;
      return ok({...w.session,...(activeTeamId && {activeTeamId}),
        ...(event && {recentResult:{eventId:event.id,teamId:event.target.teamId}})});
    }
    case 'getInstallation': return ok(w.installation);
    case 'getProfile': return ok(w.profile);
    case 'updateProfile':
      Object.assign(w.profile, body);
      for (const group of w.members.values()) for (const person of group) {
        if (person.id === w.session.subjectId) person.displayName = w.profile.displayName;
      }
      return ok(w.profile);
    case 'listTeams': return page(w.teams);
    case 'getPublicTeam': return ok(w.directory.find(team=>team.slug===path.teamSlug && team.profile.public)?.profile);
    case 'getPublicPerson': return ok(w.profile.public && w.profile.handle===path.handle ? w.profile : undefined);
    case 'updateTeam': {
      if (request.headers.get('If-Match') !== '"'+w.revision+'"') return problem(412,'Team settings changed. Refresh before saving.');
      Object.assign(t!,body);
      Object.assign(w.directory.find(entry=>entry.id===t!.id)!,body);
      for (const invitation of w.invitations) if (invitation.teamId===t!.id) invitation.teamDisplayName=t!.displayName;
      for (const listing of w.listings) if (listing.publisher.handle===t!.slug) listing.publisher=t!.profile;
      return ok(t);
    }
    case 'getTeam': return ok(t);
    case 'resolveTeam': return ok(w.teams.find(v => v.slug === path.teamSlug));
    case 'createTeam': {
      if (w.directory.some(v => v.slug === body.slug)) return problem(409, 'This team address is taken. Try another address.');
      const created = team(body.slug!, body.displayName!);
      w.directory.push(created);
      w.teams.push(created);
      w.members.set(created.id, [{ id: w.session.subjectId, displayName: w.profile.displayName, role: 'owner' }]);
      return ok(created, 201);
    }
    case 'listInvitations': return page(w.invitations.filter(v => v.address === w.session.verifiedPrimaryEmail));
    case 'acceptInvitation': return acceptInvitation(w,invite);
    case 'listTeamInvitations': return page(w.invitations.filter(v => v.teamId === t!.id));
    case 'replaceInvitation':
    case 'inviteMember': {
      if (operation === 'replaceInvitation') {
        if (!invite || invite.status !== 'pending') return missing;
        invite.status = 'revoked';
      }
      const created: Model['Invitation'] = { id: 'invite-' + w.revision, teamId: t!.id, teamDisplayName: t!.displayName,
        address: body.address!, role, status: 'pending', delivery: 'sent' };
      w.invitations.push(created);
      return ok(created, 201);
    }
    case 'resendInvitation': return ok(invite);
    case 'revokeInvitation':
      if (!invite) return missing;
      invite.status = 'revoked';
      return empty;
    case 'listActivity': return page(activity(w,t!,query.get('type')));
    case 'listMembers': return page(members);
    case 'getMember': return ok(member);
    case 'removeMember':
    case 'changeMemberRole':
      if (!member || member.id === w.session.subjectId) return denied;
      if (operation === 'removeMember') {
        members.splice(members.indexOf(member),1);
        return empty;
      }
      member.role = role;
      return ok(member);
    case 'listNotifications': {
      const items = w.notifications.filter(v => (!query.has('event') || query.get('event') === v.event.type)
        && (query.get('view') !== 'unread' || !v.read) && (query.get('view') !== 'critical' || v.alertState === 'open'));
      return ok({ items: items.slice(0, Number(query.get('limit') || 100)), totalUnread: w.notifications.filter(v => !v.read).length });
    }
    case 'markNotification': {
      const n = w.notifications.find(v => v.id === path.notificationId);
      if (n) n.read = Boolean(body.read);
      return ok(n);
    }
    case 'listDomains': case 'listSpokeDomains': case 'getHostingMappings':
    case 'planDomain': case 'planSpokeDomain': case 'probeDomain': case 'probeSpokeDomain':
      return domainOperation(w,operation,path,body);
    case 'updateSpokeLogo': {
      if (w.installation.role !== 'hub' || t?.id !== 'fractalsynapse') return missing;
      if (t.role !== 'owner') return denied;
      const site = w.spokes.find(item => item.id === path.spokeId);
      if (!site || (w.change && approvedRemoval(w.change) && w.change.operation?.scope.spokeId === site.id)) return missing;
      const expected = request.headers.get('If-Match');
      const key = request.headers.get('Idempotency-Key');
      if (!key || key.length < 16 || key.length > 160) return problem(400,'Missing save key.');
      const logo = await workspaceLogo(body.logo!);
      if (logo === undefined) return problem(422,'Choose a valid workspace image.');
      const revision = createHash('sha256').update(JSON.stringify([site.id,expected,key,logo])).digest('hex');
      if (expected !== '"' + (site.logoRevision ?? '0') + '"' && revision !== site.logoRevision)
        return problem(412,'Reload the workspace.');
      if (logo) site.logo = logo;
      else delete site.logo;
      site.logoRevision = revision;
      return empty;
    }
    case 'listSpokes': {
      if (t?.id!=='fractalsynapse') return page([]);
      // As in readTeamSpokeJournals, a verified removal leaves a direct
      // record but no longer appears in the active workspace directory.
      const op=w.change?.operation;
      const retired=op?.action==='remove_private_workspace' && op.state==='succeeded' &&
        op.scope.teamId===t.id && op.planId===w.change?.plan.id ? op.scope.spokeId : undefined;
      return page(w.spokes.filter(item=>item.id!==retired));
    }
    case 'getSpoke': {
      const site=t?.id==='fractalsynapse'?w.spokes.find(v=>v.id===path.spokeId):undefined;
      if (site?.id==='studio-sandbox' && w.change && approvedRemoval(w.change) && w.change.plan.scope.installationId===w.installation.id)
        return ok(removalStatus(site,w.installation.origin,w.change.operation?.state==='succeeded'));
      return ok(site);
    }
    case 'listOffers': {
      const paused=w.commerce.checkoutPaused && path.listingId==='field-notes';
      return page(paused?w.commerce.offers.filter(offer=>offer.listingId===path.listingId):[],paused?{checkoutPaused:true}:{});
    }
    case 'listDeployments':
    case 'listEnvironmentDeployments': {
      const appId = path.appId ?? query.get('appId');
      const name = path.environment ?? query.get('environment');
      const state = query.get('state');
      const rows = history(w.deployments.entries,change,t!.id);
      return page(rows.filter(row=>(!appId || row.scope.appId===appId) && (!name || row.scope.environment===name)
        && (!state || (state==='needs_attention' ? ['waiting','failed','uncertain'].includes(row.state) : row.state===state))));
    }
    case 'listApps': return page(w.apps.filter(v => v.teamId === t!.id),
      (w.scenario==='deployment-work' || w.scenario==='endpoint-down') && t?.id==='product-engineering' &&
        w.deployments.entries.some(row=>row.scope.teamId===t.id) ? {deploymentActivity:true} : {});
    case 'getApp': return ok(app);
    case 'resolveApp': return ok(w.apps.find(v => v.teamId === t!.id && v.slug === path.appSlug));
    case 'listEnvironments': return page(app!.environments.map(environment));
    case 'checkEnvironment': {
      if (t!.role!=='owner') return denied;
      const target = environment(path.environment!);
      if (!target?.applied || body.kind!=='health') return missing;
      const scope = {installationId:w.installation.id,teamId:t!.id,appId:app!.id,environment:target.name};
      const id = 'health-'+(w.revision+1);
      const evidence:Model['Observation'][] = [
        {source:'provider',observedAt:timestamp,freshness:'current',result:'verified'},
        {source:'application',observedAt:timestamp,freshness:'current',result:'verified'},
      ];
      target.state = 'healthy';
      target.evidence = [...target.evidence.filter(item=>item.reference),...evidence];
      const check:Model['Operation'] = {id,scope,action:'check_app_health',state:'succeeded',createdAt:timestamp,
        evidence,blockers:[],link:{rel:'operation',href:w.installation.origin+'/dashboard/operations/'+id}};
      w.deployments.operations.set(id,check);
      return ok(check,202);
    }
    case 'getEnvironment': return ok(environment(path.environment!));
    case 'getDeployment':
      return ok(history(w.deployments.entries,change,t!.id).find(row=>!row.review && row.id===path.deploymentId
        && row.scope.appId===app!.id && row.scope.environment===path.environment));
    case 'listMarketplaceCatalogs': return ok({items:[
      {id:'platforms',kind:'platforms',title:'Platforms'},{id:'integrations',kind:'integrations',title:'Integrations'},
    ]});
    case 'readMarketplaceCatalog': {
      const listing=query.get('listingId');
      const release=query.get('releaseId');
      if (release && !listing) return problem(400,'Choose a listing before a release.');
      if (path.catalogId==='platforms') {
        const visible=w.listings.filter(item=>item.status==='published');
        if (!listing) return page(visible.filter(item=>matches(item.title+' '+item.summary)));
        const item=visible.find(row=>row.id===listing);
        return item && release ? ok(w.releases.find(row=>row.listingId===item.id && row.id===release)) : ok(item);
      }
      if (path.catalogId==='integrations') {
        if (!listing) return page(w.integrations.filter(item=>matches(item.name+' '+item.capabilities.join(' '))));
        const item=w.integrations.find(row=>row.id===listing);
        return item && release ? ok(w.store.releases.get(item.id)?.find(row=>row.id===release)) : ok(item);
      }
      return missing;
    }
    case 'listPlatforms': return page(w.listings.filter(v => matches(v.title + ' ' + v.summary) && v.status === 'published'
      && (!query.has('kind') || v.kind === query.get('kind')) && (!query.has('publisher') || v.publisher.handle === query.get('publisher'))));
    case 'listIntegrations': return page(w.integrations.filter(v=>visibleIntegration(w,v.id) && matches(v.name+' '+v.capabilities.join(' '))
      && (!query.has('category') || query.get('category')===v.category)));
    case 'getIntegration': return ok(w.integrations.find(v=>v.id===path.integrationId));
    case 'getFeedbackCreditReview': case 'approveFeedbackCredit': return creditOperation(w,operation,path,body);
    case 'listProposals': case 'getProposal': case 'listProposalRevisions':
    case 'getTeamBallot': case 'setTeamBallot': case 'listTeamPriorityProposals':
      return priorityOperation(w,operation,path,query,body,request);
    case 'getPlatform': return ok(w.listings.find(v => v.id === path.listingId));
    case 'listPlatformReleases': return page(w.releases.filter(v => v.listingId === path.listingId));
    case 'getPlatformRelease': return ok(w.releases.find(v => v.listingId === path.listingId && v.id === path.releaseId));
    case 'search': {
      if (w.searchUnavailable) return problem(503,'Search is temporarily unavailable.');
      const scope = query.get('scope');
      const visible = w.teams.filter(v => scope !== 'team' || v.id === query.get('teamId'));
      const hits = scope === 'marketplace' ? w.listings.filter(v => v.status === 'published').map(v =>
        ({ id: v.id, kind: 'platform', scope, title: v.title, link: link('/marketplace/' + v.id) })) : [
        ...visible.map(v => ({ id: v.id, kind: 'team', scope, title: v.displayName, link: link('/dashboard/teams/' + v.slug) })),
        ...w.apps.filter(v => visible.some(group => group.id === v.teamId)).map(v => ({
          id: v.id, kind: 'app', scope, title: v.displayName, link: link('/dashboard/teams/' + v.teamId + '/apps/' + v.slug) })),
      ];
      return page(hits.filter(v => matches(v.title)));
    }
  }
}

export async function dispatch(w: World, request: Request) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v2/, '');
  const method = request.method;
  const route = routes.find(v => v.method.toUpperCase() === method && v.pattern.test(path));
  const operation = route?.operationId ?? 'unregistered';
  const fail = (issue: string) => {
    w.traces.push({ operation, path, method, status: 501, issue });
    return Response.json({ title: issue }, { status: 501 });
  };
  if (!route) return fail('Unknown fixture request ' + path);
  const body = request.body ? await request.json().catch(()=>null) : undefined;
  const key = request.headers.get('Idempotency-Key');
  const cacheKey = method + path + key;
  const signature = key ? createHash('sha256').update(JSON.stringify(body ?? null)).digest('hex') : undefined;
  const previous = key && w.writes.get(cacheKey);
  if (previous) {
    if (previous.signature!==signature) return Response.json(problem(409,'This request key has already been used for a different change.').data,{status:409});
    return previous.response.clone();
  }
  const acceptsBody = contract.api.paths[route.path][method.toLowerCase()].requestBody;
  const valid = acceptsBody ? validateRequestBody(contract.api,operation,body).ok : body===undefined;
  if (operation==='getTriageAttachment' && valid && method==='GET') {
    const params=route.pattern.exec(path)?.groups;
    const report=w.triage.queue.find(row=>row.report.id===params?.reportId);
    const attachment=report?.report.attachments?.find(file=>file.id===params?.attachmentId);
    const file=w.triage.file;
    const allowed=w.installation.role==='spoke' && w.session.installationId===w.installation.id &&
      w.teams.some(t=>t.id===params?.teamId && t.id==='fractalsynapse' && t.role==='owner') &&
      params?.projectId==='platfolio' && !url.search && attachment?.id==='note' &&
      file.name===attachment.name && file.size===attachment.sizeBytes && file.type===attachment.mediaType &&
      ['redacted-dns-report.txt','dns-check.txt'].includes(file.name);
    const schema=contract.api.paths[route.path].get.responses['200'].content['application/octet-stream'].schema;
    if (schema.type!=='string' || schema.format!=='binary') return fail('Unsupported report attachment contract');
    w.traces.push({operation,method,path,status:allowed?200:404,fields:[],query:[]});
    return allowed?new Response(file,{headers:{'Cache-Control':'no-store','Content-Type':'application/octet-stream',
      'Content-Disposition':'attachment; filename="'+file.name+'"'}}):new Response(null,{status:404});
  }
  const result = valid ? await handle(w, operation, route.pattern.exec(path)?.groups ?? {}, url.searchParams, body ?? {}, request)
    : problem(400, 'Check the submitted values.');
  if (!result) return fail('Missing fixture for ' + operation);
  const { status, data } = result;
  const check = validateResponse(contract.api, operation, status, data);
  if (!check.ok) return fail(operation + ' ' + status + ' ' + check.errors.join(', '));
  if (method !== 'GET' && status < 300) w.revision++;
  const response = new Response(JSON.stringify(data), { status, headers: {
    'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json', ETag: '"' + w.revision + '"',
  } });
  w.traces.push({operation,method,path,status,fields:Object.keys(body ?? {}),query:[...url.searchParams.keys()]});
  if (key && status < 300) w.writes.set(cacheKey, {signature,response:response.clone()});
  return response;
}
export function productClient() {
  const { state } = current();
  return createProductClient({ baseUrl: 'https://design.invalid/api/v2', fetch: request => dispatch(state, request) });
}
export function productApiOrigin(): never { throw new Error('Network access is unavailable in the design site'); }
import {ReporterGrant,reporterOrigin} from './external-feedback.ts';
export async function feedbackProject(request?:Request) {
  const { installation,scenario } = current().state;
  const address=current().reporterGrant?.origin??reporterOrigin;
  if (scenario==='connect-feedback' && request && new URL(request.url).pathname.includes('/embed/support/platfolio/'))
    return {id:'platfolio',title:'Platfolio',role:'private',allowedOrigins:[address],
      hubOrigin:installation.origin,intakeOrigin:installation.origin};
  if (scenario==='connect-feedback') return {id:'platfolio',title:'Platfolio',role:'hub',allowedOrigins:[address],
    hubOrigin:installation.origin,intakeOrigin:installation.origin};
  return { id: 'platfolio', title: 'Platfolio', role: 'private', allowedOrigins: [installation.origin],
    hubOrigin: installation.origin, intakeOrigin: installation.origin, applications: current().dock==='feedback' ? [] : [{id:'chat',label:'Chat',src:'/chat'}] };
}

export async function retainedFeedback(_request:Request, path:string,init?:RequestInit) {
  if (current().state.scenario!=='connect-feedback' || path!=='handoffs') return new Response(null,{status:404});
  if (init?.method!=='POST' || typeof init.body!=='string') return new Response(null,{status:400});
  const grant=current().reporterGrant??=new ReporterGrant();
  const result=grant.issue(JSON.parse(init.body));
  return result?Response.json(result):new Response(null,{status:403});
}
