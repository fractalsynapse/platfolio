import type {World} from '../entities/world.ts';

// A synthetic message issued by the private installation. Build the task
// from the invitation and application records, independently of the index.
export function invitationMail(hub:World,privateSite:World,base:string) {
  const email=hub.session.verifiedPrimaryEmail;
  const invite=privateSite.invitations.find(i=>i.address===email && i.status==='pending' && i.delivery==='sent');
  const team=privateSite.directory.find(t=>t.id===invite?.teamId);
  const app=privateSite.apps.find(a=>a.teamId===team?.id && a.slug==='workbench');
  if (hub.installation.role!=='hub' || hub.scenario!=='hub' || privateSite.installation.role!=='spoke' ||
      !hub.spokes.some(s=>s.id==='fractal-studio' && s.name===privateSite.installation.name && s.state==='succeeded') ||
      privateSite.session.verifiedPrimaryEmail!==email || email!=='adrian@studio.example' ||
      !invite || invite.role!=='member' || team?.id!=='fractalsynapse' || !app?.environments.includes('production') ||
      privateSite.teams.some(t=>t.id===team.id)) return new Response(null,{status:409});
  const next='/dashboard/teams/'+encodeURIComponent(team.slug)+'/apps/'+encodeURIComponent(app.slug)+'/environments/production';
  const href=base+'/dashboard/invitations?invitationId='+encodeURIComponent(invite.id)+'&amp;next='+next;
  return new Response('<!doctype html><html lang="en"><title>Local mail</title><main>'+
    '<h1>Fractal Studio</h1><p>To '+email+'</p><a href="'+href+'">Review Fractal Synapse invitation</a></main></html>',
    {headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}});
}
