import type {World} from '../entities/world.ts';

export const publisherMail={
  onboarding:{scenario:'edition-package-empty',label:'Open the new integration publisher account'},
  decisions:{scenario:'edition-package-decisions',label:'Read the integration submission decisions'},
} as const;
export type PublisherMail=keyof typeof publisherMail;
export const publisherPath='/dashboard/teams/fractalsynapse/publishing?view=integrations';

export function publisherMessage(studio:World,hub:World,kind:PublisherMail,base:string) {
  const reject=()=>new Response(null,{status:409});
  if (!Object.hasOwn(publisherMail,kind) || studio.scenario!=='edition-list' ||
      studio.installation.role!=='spoke' || studio.installation.id!=='studio' ||
      hub.installation.role!=='hub' || hub.installation.id!=='hub' ||
      !studio.spokes.some(site=>site.id==='fractal-studio' && site.state==='succeeded') ||
      !hub.spokes.some(site=>site.id==='fractal-studio' && site.state==='succeeded') ||
      hub.scenario!==publisherMail[kind].scenario) return reject();
  for (const [world,team] of [[studio,'product-engineering'],[hub,'fractalsynapse']] as const) {
    if (world.session.installationId!==world.installation.id || world.session.subjectId!=='adrian' ||
        world.session.verifiedPrimaryEmail!=='adrian@studio.example' || world.writes.size ||
        world.editions.teamId!==team || !world.teams.some(t=>t.id===team && t.role==='owner')) return reject();
  }
  const rows=hub.editions.submissions;
  if (kind==='onboarding'?rows.length!==0:rows.length!==7 ||
      !rows.some(r=>r.id==='changes' && r.package==='@northline/zone-tools' && r.version==='1.0.1' && r.status==='changes_requested') ||
      !rows.some(r=>r.id==='official' && r.package==='@platfolio/github' && r.version==='1.0.4' && r.status==='published')) return reject();
  return new Response(`<!doctype html><html lang="en"><title>Publisher notification</title>
    <main><p>To adrian@studio.example</p><h1>Fractal Synapse · Platfolio Hub</h1>
    <p>${kind==='onboarding'?'Ready for the first integration':'Changes requested · @northline/zone-tools@1.0.1'}</p>
    <a href="${base+publisherPath}">${publisherMail[kind].label}</a></main></html>`,
    {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
}
