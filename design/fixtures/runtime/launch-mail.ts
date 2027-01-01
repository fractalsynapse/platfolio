import type {World} from '../entities/world.ts';

export const launchMail={
  'launch-blocked':{label:'Inspect the failed Studio Sandbox installation',scenario:'launch-blocked',path:'/dashboard/teams/fractalsynapse/spokes/studio-sandbox',
    destination:'dashboard-teams-fractalsynapse-spokes-studio-sandbox-blocked-e94877d0',detail:'Launch details',operation:'GET getSpoke 200  '},
  'launch-reconnect':{label:'Renew the original Railway project authorization for Studio Sandbox',scenario:'launch-reconnect',path:'/dashboard/teams/fractalsynapse/spokes/studio-sandbox?railway=project-expired',
    destination:'dashboard-teams-fractalsynapse-spokes-studio-sandbox-reconnect-9a122723',detail:'Reconnect Railway',operation:'GET getSpoke 200  '},
  'launch-resume':{label:'Inspect the confirmed Studio Sandbox project awaiting verification',scenario:'launch-resume',path:'/dashboard/operations/launch-studio-sandbox',
    destination:'dashboard-teams-fractalsynapse-spokes-studio-sandbox-resume-7e8efe75',detail:'Resume launch',operation:'GET getOperation 202  '},
  'launch-placement':{label:'Review the signed Studio Sandbox installer placement before approval',scenario:'launch-placement',path:'/dashboard/changes/launch-studio-sandbox',
    destination:'dashboard-teams-fractalsynapse-spokes-new-server-runner-review-fc87d0b1',detail:'Approve and launch',operation:'GET getOperation 404  '},
  'launch-verified':{label:'Inspect the Studio Sandbox site verification receipt',scenario:'launch-verified',path:'/dashboard/operations/launch-studio-sandbox',
    destination:'dashboard-teams-fractalsynapse-spokes-product-engineering-integration-launch-verified-37ef99c3',detail:'View private workspace',operation:'GET getOperation 202  '},
} as const;
type Key=keyof typeof launchMail;
export function launchNotice(key:string):key is Key {return Object.hasOwn(launchMail,key);}

// Each archived event describes a separate attempt. Never mutate the current team dashboard.
export function launchRecord(w:World,key:Key) {
  const sites=w.spokes.filter(s=>s.id==='studio-sandbox');
  const site=sites[0];
  const railway=w.access.byTeam.get('fractalsynapse')?.find(c=>c.id==='railway');
  if (w.scenario!==key || sites.length>1 || railway?.teamId!=='fractalsynapse' ||
      railway.allowedResources?.join()!=='internal-platfolio' || railway.status!=='verified') return;
  if (key==='launch-blocked' || key==='launch-reconnect') {
    if (w.change || site?.packageReleaseId!=='studio-release') return;
    if (key==='launch-blocked' && site.state==='failed' && !site.site)
      return 'Studio Sandbox · 0.1.2 · installation failed';
    if (key==='launch-reconnect' && site.state==='succeeded' && site.site==='https://sandbox.studio.example')
      return 'Studio Sandbox · 0.1.2 · project authorization expired';
    return;
  }
  const {plan,operation,approval}=w.change??{};
  if (!plan || plan.id!=='launch-studio-sandbox' || plan.action!=='launch_private_workspace' ||
      plan.scope.installationId!=='hub' || plan.scope.spokeId!=='studio-sandbox' ||
      plan.scope.teamId!=='fractalsynapse' || plan.approval!=='human' || plan.blockers.length ||
      plan.proposed?.releaseId!=='studio-next' || plan.proposed.digest!=='sha256:'+'3'.repeat(64) ||
      plan.proposed.sourceCommit!=='b'.repeat(40) || plan.changes[0]!=='Install Platfolio 0.1.3 in internal-platfolio.') return;
  if (key==='launch-placement') {
    if (!approval && !operation && !site) return 'internal-platfolio · 0.1.3 · '+plan.proposed.digest;
    return;
  }
  if (approval?.planId!==plan.id || approval.digest!==plan.digest || operation?.planId!==plan.id ||
      operation.scope.teamId!==plan.scope.teamId || operation.scope.spokeId!==site?.id ||
      site?.packageReleaseId!=='studio-next') return;
  if (key==='launch-resume' && operation.state==='uncertain' && site.state==='verifying' && !site.site)
    return 'internal-platfolio · 0.1.3 · project confirmed, verification pending';
  if (key==='launch-verified' && operation.state==='succeeded' && !operation.blockers.length &&
      site.state==='succeeded' && site.site==='https://studio-sandbox.studio.example')
    return 'internal-platfolio · 0.1.3 · verified '+site.site;
}

export function launchMessage(source:World,target:World,key:Key,origin:string) {
  const record=launchRecord(target,key);
  if (!record || source.scenario!=='hub' || source===target || [source,target].some(w=>
      w.session.installationId!=='hub' || w.installation.role!=='hub' || w.installation.id!=='hub' ||
      w.session.subjectId!=='adrian' || w.session.verifiedPrimaryEmail!=='adrian@studio.example' ||
      !w.teams.some(t=>t.id==='fractalsynapse' && t.role==='owner') || w.writes.size))
    return new Response(null,{status:409});
  const {path,label}=launchMail[key];
  return new Response(`<!doctype html><html lang="en"><title>Launch history</title><main>
    <h1>Fractal Synapse · Studio Sandbox</h1><p>To adrian@studio.example</p>
    <p>${record}</p><a href="${origin+path}">${label}</a></main></html>`,
    {headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'"}});
}
