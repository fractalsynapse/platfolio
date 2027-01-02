import { enrollment } from '../operations/enrollment.ts';
import { appRecords } from '../operations/apps.ts';
import { services } from '../operations/services.ts';
import { administration } from '../operations/administration.ts';
import { editionsFor } from '../operations/editions.ts';
import { store } from '../operations/store.ts';
import { triage } from '../operations/triage.ts';
import { providerAccounts } from '../operations/connections.ts';
import { reporter } from '../operations/credits.ts';
import { priorities } from './priorities.ts';
import { domains } from '../operations/domains.ts';
import { commerce } from './commerce.ts';
import { checkpoints } from '../operations/recovery.ts';
import { fleet } from '../operations/fleet.ts';
import { support } from '../operations/support.ts';
import { ownerSetup } from '../operations/setup.ts';
import { account } from './account.ts';
import { journal,history } from './deployments.ts';
import { contributors } from './contributors.ts';
import { changeFor } from '../operations/lifecycle.ts';
import type { Model } from '../../nav/src/server/contracts.ts';
import { scenarios, type Scenario } from '../scenarios/index.ts';

export const timestamp = '2026-12-26T15:24:00Z';
export function team(slug: string, displayName: string, role: 'owner' | 'member' = 'owner'): Model['Team'] {
  return { id: slug, slug, displayName, role, profile: { handle: slug, displayName, public: true } };
}

export type InitialInbox='empty'|'failed-build';
export function world(scenario: Scenario, origin: string, initialInbox?: InitialInbox) {
  if (initialInbox && scenario!==(initialInbox==='empty'?'hub':'spoke')) throw Error('Wrong installation for initial inbox');
  const base = scenarios[scenario].world;
  const spoke = base.startsWith('spoke');
  const installation: Model['Installation'] = {
    id: spoke ? 'studio' : 'hub', role: spoke ? 'spoke' : 'hub', origin,
    name: spoke ? 'Fractal Studio' : 'Platfolio Hub', capabilities: [],
  };
  const profile: Model['AccountProfile'] = { displayName: 'Adrian Webb', handle: 'adrianwebb', public: true };
  const session: Model['Session'] = { installationId: installation.id, subjectId: 'adrian', issuer: origin+'/realms/platfolio',
    verifiedPrimaryEmail: 'adrian@studio.example' };
  const directory = [team('fractalsynapse', 'Fractal Synapse', scenario === 'member' ? 'member' : 'owner'),
    team('design-studio', 'Design Studio', 'member'), team('product-engineering', 'Product Engineering'),
    team('open-tools', 'Open Tools', 'member')];
  if (scenario.startsWith('service-')||scenario.startsWith('provider-server-')) {
    directory.push(team('northline','Northline'));
    installation.capabilities.push('cross_spoke_services');
  }
  const book = commerce(scenario,origin);
  if (book.teamId==='northstar-studio') directory.push(team('northstar-studio','Northstar Studio'));
  if (book.teamId==='harbor-studio') directory.push(team('harbor-studio','Harbor Studio'));
  const joining = base.endsWith('invitee');
  const teams = scenario === 'newcomer' || scenario==='report-no-team' ? [] : directory.filter(t => t.slug !== 'open-tools' &&
    !(joining && t.slug === 'fractalsynapse') && (spoke || t.slug !== 'product-engineering'));
  const target = directory[joining ? 0 : 3]!;
  const invitations: Model['Invitation'][] = ['empty','newcomer','unavailable'].includes(scenario) ? [] : [
    { id: 'welcome', teamId: target.id, teamDisplayName: target.displayName, address: session.verifiedPrimaryEmail!,
      invitedAt: scenario === 'expired' ? '2026-12-15T09:00:00Z' : '2026-12-24T16:30:00Z',
      expiresAt: scenario === 'expired' ? '2026-12-22T09:00:00Z' : '2026-12-31T16:30:00Z',
      role: 'member', status: scenario === 'expired' ? 'expired' : 'pending', delivery: 'sent' },
  ];
  if (scenario==='invited') {
    const other=directory.find(row=>row.id==='open-tools')!;
    invitations.push({...invitations[0]!,id:'open-tools-invitation',teamId:other.id,teamDisplayName:other.displayName});
  }
  const change = changeFor(scenario==='spoke' ? 'cold-redeploy' :
    scenario==='team-after-removal' ? 'job-remove-studio-sandbox-verified' : scenario, installation, timestamp);
  if (change?.decision?.phase==='member') {
    const member = teams.find(t=>t.id===change.plan.scope.teamId);
    if (member) member.role = 'member';
  }
  const members = new Map<string, Model['Member'][]>();
  for (const t of teams) members.set(t.id, [
    { id: session.subjectId, displayName: profile.displayName, role: t.role },
    { id: 'sam', displayName: 'Sam Rivera', role: t.role === 'owner' ? 'member' : 'owner' },
  ]);
  const notifications: Model['Notification'][] = [];
  if (teams.length && !initialInbox && scenario !== 'caught-up' && scenario!=='spoke-inbox') {
    for (const [id, summary] of [['update','Fractal Studio update needs recovery'],['launch','Studio Sandbox launch stopped partway']] as const) {
      const t = teams[0]!;
      notifications.push({ id, read: false, severity: 'critical', alertState: 'open', event: {
        id, type: 'deployment_failed', target: { installationId: installation.id, teamId: t.id }, recordedAt: timestamp,
        summary, link: { rel: 'team', href: origin + '/dashboard/teams/' + t.slug },
      } });
    }
  }
  if (scenario==='spoke-inbox' || initialInbox==='failed-build') {
    const team=teams.find(item=>item.id==='product-engineering')!;
    notifications.push({id:'build',read:false,severity:'critical',alertState:'open',event:{
      id:'build',type:'deployment_failed',target:{installationId:installation.id,teamId:team.id,appId:team.id+'-workbench',environment:'staging'},
      recordedAt:timestamp,summary:'Workbench staging deployment needs attention',
      link:{rel:'deployment',href:origin+'/dashboard/teams/product-engineering/apps/workbench/environments/staging/deployments/example-build'},
    }});
  }
  if (scenario==='unread-marketplace') deliverRelease(notifications,installation);
  const spokes: Model['Spoke'][] = [
    { id: 'fractal-studio', site:'https://studio.example', name: 'Fractal Studio', state: 'succeeded', packageReleaseId: 'studio-release' },
    { id: 'studio-sandbox', name: 'Studio Sandbox', state: scenario === 'active' ? 'succeeded' : 'failed', packageReleaseId: 'studio-release' },
  ];
  if (scenario==='admin-removed') spokes.splice(1,1);
  const apps: Model['App'][] = directory.slice(0,3).flatMap(t => ['workbench','studio-workbench'].map(slug => ({
    id: t.slug + '-' + slug, slug, teamId: t.id, displayName: slug === 'workbench' ? 'Workbench' : 'Studio Workbench',
    kind: 'hosted_application' as const, state: 'running' as const, environments: ['production','staging'],
  })));
  if (scenario.startsWith('service-')||scenario.startsWith('provider-server-')) {
    apps.push({id:'northline-identity',slug:'northline-identity',teamId:'northline',kind:'shared_service',displayName:'Northline Identity',state:'running',environments:['production']},
      {id:'product-engineering-starter-worker',slug:'starter-worker',teamId:'product-engineering',kind:'hosted_application',displayName:'Starter Worker',state:'running',environments:['staging']});
  }
  if (scenario.startsWith('app-')) apps.push({id:'product-engineering-shared-identity',teamId:'product-engineering',slug:'shared-identity',displayName:'Shared Identity',kind:'shared_service',state:'ready',environments:['production']});
  const publisher = directory[0]!.profile;
  const listings: Model['Listing'][] = [
    { id: 'field-notes', slug: 'field-notes', title: 'Field Notes', publisher, kind: 'hosted_application',
      summary: 'Capture project notes and decisions in a shared team workspace.',
      status: scenario === 'retired' || scenario === 'unlisted' ? scenario : 'published' },
    { id: 'starter-web', slug: 'starter-web', title: 'Starter Web', publisher, kind: 'starter_template',
      summary: 'Start with a web frontend and a queryable backend.', status: 'published' },
    { id: 'workbench', slug: 'workbench', title: 'Workbench', publisher, kind: 'hosted_application',
      summary: 'Organize projects with your team.', status: 'published' },
  ];
  const releases: Model['Release'][] = listings.flatMap(listing =>
    (listing.id === 'field-notes' ? ['0.2.3','0.2.1','0.2.0'] : listing.id==='workbench' ? ['0.4.0','0.1.0'] : ['0.1.0']).map(version => ({
      listingId: listing.id, id: version, version, kind: listing.kind, status: 'published' as const, publishedAt: timestamp,
      pin: { kind: 'release' as const, digest: 'sha256:' + 'a'.repeat(64), recipeDigest: 'sha256:' + 'b'.repeat(64), releaseId: version },
    })));
  if (scenario==='browse-releases' || scenario==='private-marketplace') {
    for (const listing of listings) listing.latestReleaseId=releases.find(r=>r.listingId===listing.id)!.id;
  }
  const integrations: Model['Integration'][] = [
    {id:'railway',name:'Railway',category:'hosting',readiness:'available',
      capabilities:['Host a private workspace','Deploy apps'],permissions:['Manage services in a selected project']},
    {id:'github',name:'GitHub',category:'source_control_ci',readiness:'available',
      capabilities:['Read selected repositories','Build and publish releases']},
    {id:'cloudflare',name:'Cloudflare',category:'dns_domains',readiness:'pilot',capabilities:['Manage DNS records']},
  ];
  const votes=priorities(scenario,book.budget);
  if (spoke) {
    const teamId = 'product-engineering';
    if (scenario==='domains-starter') apps.push({id:teamId+'-starter-web',teamId,slug:'starter-web',
      displayName:'Starter Web',state:'running',kind:'starter_template',environments:['production']});
    apps.find(app=>app.teamId===teamId && app.slug==='studio-workbench')!.environments = ['staging'];
    apps.push({id:teamId+'-api-gateway',slug:'api-gateway',teamId,displayName:'API Gateway',
      kind:'shared_service',state:'running',environments:['production']},
      {id:teamId+'-studio-web',slug:'studio-web',teamId,displayName:'Studio Web',
        kind:'starter_template',state:'running',environments:['staging']});
    if (scenario.startsWith('app-') || scenario==='outage' || scenario.startsWith('rollback') || scenario==='field-source' || scenario==='field-release' || change?.plan.action==='promote_release') apps.push({id:teamId+'-field-notes',slug:'field-notes',teamId,
      displayName:'Field Notes',kind:'hosted_application',state:'running',environments:['production','staging']});
  }
  includeDecisionApp(apps,change);
  const dns=domains(scenario);
  if (spoke || dns.workspace) installation.capabilities.push('custom_domains');
  if (dns.workspace) Object.assign(spokes[1]!,{
    site:dns.items.some(d=>d.endpoint==='verified')?'https://studio.example.test':'https://sandbox.studio.example',
    state:'succeeded'});
  const purchase=scenario==='app-purchase'?editionsFor(scenario,spoke,listings,releases,apps):undefined;
  const deployments = journal(installation,apps,timestamp,scenario,purchase?.receipts.find(r=>r.id==='field-021'));
  if (scenario==='promotion-stale' && change) change.environment.applied=changedProductionPin();
  const pastPromotions=new Map<string,NonNullable<typeof change>>();
  if (scenario==='repeat-pull') {
    const previous=changeFor('redeploy-verified',installation,timestamp)!;
    pastPromotions.set(previous.plan.id,previous);
    deployments.entries.unshift(history([],previous,'product-engineering')[0]!);
    change!.environment=structuredClone(previous.environment);
  }
  const desk=support(scenario==='support-revised');
  const inbox=triage(scenario,origin,desk.drafts[0]!);
  return { providerRequest:undefined as import('../operations/providers.ts').ProviderNotice|undefined,
    taskConnections:undefined as Model['Connection'][]|undefined, providerPhase:undefined as 'authorize'|'review'|undefined, studioImageMissing:false, promotionRace:false, incidentPlans:new Map<string,NonNullable<typeof change>>(), pastPromotions, searchUnavailable:scenario==='search-unavailable', enrollment:enrollment(scenario),appRecords:appRecords(scenario),services:services(scenario),admin:administration(scenario,origin), editions:purchase??editionsFor(scenario,spoke,listings,releases,apps), store:store(
        // The Platforms and Integrations tabs belong to one team catalog.
        scenario==='private-marketplace'?'store-spoke-all-browse':scenario,integrations,installation),triage:inbox,access:providerAccounts(scenario,teams,spoke),domains:dns, commerce:book, backups:checkpoints(installation,scenario), fleet:fleet(installation,scenario), support:desk, owner:ownerSetup(scenario==='identity-owner'?'setup-mail':scenario,installation), account:account(['admin-federation-disabled','review-enable-studio-hub-sign-in','job-reconcile-studio-hub-sign-in-disabled'].includes(scenario)?"hub-disabled":scenario,session,spoke), change, contributors:contributors(scenario==='credit-tiers'), scenario, integrations, priorities:votes, installation, session, profile, teams, directory, members, invitations, notifications, spokes,
    apps, deployments, listings, releases, ...reporter(scenario,origin,book.budget),
    toolTraces: [] as Record<string,unknown>[],
    traces: [] as { operation: string; status: number; method: string; path: string; issue?: string; fields?: string[]; query?: string[] }[],
    writes: new Map<string, {signature:string | undefined; response:Response}>(), revision: 1 };
}
export type World = ReturnType<typeof world>;

export function changedProductionPin():Model['Pin'] {
  return {kind:'release',releaseId:'field-notes-0.2.3',digest:'sha256:'+'3'.repeat(64),recipeDigest:'sha256:'+'e'.repeat(64)};
}

export type FieldObservation = 'app-available' | 'candidate-verified' | 'concurrent-promotion';

// Another owner can finish provisioning Field Notes while the reviewer
// inspects Workbench. Retain existing team records and the source build.
export function observeFieldNotes(w: World, event: FieldObservation) {
  const teamId='product-engineering';
  if (w.installation.role!=='spoke' || !w.teams.some(t=>t.id===teamId && t.role==='owner')) return false;
  const id=teamId+'-field-notes';
  const app=w.apps.find(a=>a.id===id);
  if (event==='app-available') {
    if (w.scenario!=='spoke' || app || w.deployments.environments.has(id)) return false;
    const added:Model['App']={id,teamId,slug:'field-notes',displayName:'Field Notes',
      kind:'hosted_application',state:'running',environments:['production','staging']};
    const source=journal(w.installation,[added],timestamp,'field-source');
    w.apps.push(added);
    w.deployments.environments.set(id,source.environments.get(id)!);
    w.deployments.entries.push(...source.entries);
  } else {
    const staging=w.deployments.environments.get(id)?.find(e=>e.name==='staging');
    if ((event!=='candidate-verified' && event!=='concurrent-promotion') || !app || app.teamId!==teamId ||
        staging?.applied?.sourceCommit!=='381f7ac' ||
        w.deployments.entries.some(row=>row.id==='field-notes-022-staging')) return false;
    const release=journal(w.installation,[app],timestamp,'field-release');
    const verified=release.entries.find(row=>row.id==='field-notes-022-staging')!;
    // This observation arrives after the Git deployment. The release-only
    // entry scenario, in contrast, has been running for two hours.
    verified.summary!.updatedAt=timestamp;
    for (const item of verified.evidence) item.observedAt=timestamp;
    const current=release.environments.get(id)!.find(e=>e.name==='staging')!;
    for (const item of current.evidence) item.observedAt=timestamp;
    const production=w.deployments.environments.get(id)?.find(e=>e.name==='production');
    const pin=changeFor('promotion',w.installation,timestamp)!.plan.expected!;
    if (!production || production.applied) return false;
    production.applied=production.desired=pin;
    production.evidence=[{source:'provider',result:'verified',freshness:'current',observedAt:timestamp,reference:pin.digest}];
    w.promotionRace=event==='concurrent-promotion';
    Object.assign(staging,current);
    w.deployments.entries.push(verified);
  }
  w.deployments.entries.sort((a,b)=>b.summary!.updatedAt.localeCompare(a.summary!.updatedAt));
  return true;
}

// Simulate another owner removing the signed-in member while the
// dashboard is open. Keep the team and its other members in the directory.
export function revokeMembership(w: World, slug: string) {
  const team=w.teams.find(t=>t.slug===slug);
  if (w.scenario!=='hub' || !team || team.role!=='member') return false;
  const members=w.members.get(team.id);
  const member=members?.find(m=>m.id===w.session.subjectId);
  if (!members || member?.role!=='member') return false;
  members.splice(members.indexOf(member),1);
  w.teams.splice(w.teams.indexOf(team),1);
  return true;
}

function deliverRelease(notifications:Model['Notification'][],installation:Model['Installation']) {
  const {origin}=installation;
  notifications.push({id:'marketplace-release',read:false,severity:'routine',alertState:'none',event:{id:'published',type:'release_published',
    target:{installationId:installation.id},recordedAt:timestamp,summary:'Field Notes 0.2.3 is available',
    link:{rel:'release',href:origin+'/marketplace/field-notes'}}});
}

export function notifyRelease(w:World) {
  if (w.installation.role!=='hub' || w.notifications.some(n=>n.id==='marketplace-release') ||
      !w.releases.some(r=>r.listingId==='field-notes' && r.version==='0.2.3' && r.status==='published')) return false;
  deliverRelease(w.notifications,w.installation);
  return true;
}

export function includeDecisionApp(apps:World["apps"],change:World["change"]) {
  if (change?.decision && change.plan.scope.appId && !apps.some(app=>app.id===change.plan.scope.appId)) {
    const slug = change.plan.scope.appId.slice('product-engineering-'.length);
    apps.push({id:change.plan.scope.appId,teamId:'product-engineering',slug,
      displayName:slug==='shared-identity'?'Shared Identity':'Field Notes',
      kind:slug==='shared-identity'?'shared_service':'hosted_application',state:'running',environments:['production','staging']});
  }
}
