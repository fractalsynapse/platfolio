import type {World} from '../entities/world.ts';

export const tagMail={
  label:'Inspect the TreeDX public tag for a new release',
  path:'/dashboard/teams/fractalsynapse/publishing/treedx?repository=fractalsynapse%2Ftreedx',
  destination:'publishing-tagged-compose',scenario:'edition-hub-tagged',
  record:'fractalsynapse/treedx · 0.0.0-platfolio.63db8d5.ghcr · compose.platfolio.yaml',
} as const;
function owner(w:World) {
  return w.installation.id==='hub' && w.installation.role==='hub' && w.session.installationId==='hub' &&
    w.session.subjectId==='adrian' && w.session.verifiedPrimaryEmail==='adrian@studio.example' &&
    !w.writes.size && !w.change && w.teams.some(team=>team.id==='fractalsynapse' && team.role==='owner');
}
export function availableTag(w:World) {
  const row=w.editions.listings.find(item=>item.id==='treedx');
  return owner(w) && w.scenario==='edition-hub-tagged' && w.editions.teamId==='fractalsynapse' &&
    w.editions.mode==='hub-tagged' && !w.editions.pullRefused && row?.publisher.handle==='fractalsynapse' &&
    row.slug==='treedx' && row.status==='published' && row.kind==='shared_service' &&
    !w.editions.releases.some(item=>item.listingId==='treedx' && item.version==='0.0.0-platfolio.63db8d5.ghcr');
}
export function refusePull(w:World) {
  if (!availableTag(w)) return false;
  w.editions.pullRefused=true;
  return true;
}
export function tagMessage(source:World,target:World,base:string) {
  if (!owner(source) || source.scenario!=='hub' || !availableTag(target)) return new Response(null,{status:409});
  return new Response(`<!doctype html><html lang="en"><title>Public Git tag</title>
    <main><p>To adrian@studio.example</p><h1>Fractal Synapse · TreeDX</h1>
    <p>${tagMail.record}</p><a href="${base+tagMail.path}">${tagMail.label}</a></main></html>`,
    {headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}
