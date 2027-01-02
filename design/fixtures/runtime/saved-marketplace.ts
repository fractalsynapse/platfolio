import type {World} from '../entities/world.ts';

// Local notification only. No catalog lookup, arbitrary redirect or session change.
export function savedMarketplace(w:World,prefix:string) {
  const team=w.teams.find(t=>t.id==='product-engineering');
  if (w.scenario!=='private-marketplace' || w.installation.role!=='spoke' || w.installation.id!=='studio' ||
      w.session?.installationId!==w.installation.id || w.session.verifiedPrimaryEmail!=='adrian@studio.example' ||
      team?.slug!=='product-engineering' || team.displayName!=='Product Engineering' ||
      !['owner','member'].includes(team.role)) return new Response(null,{status:409});
  const href=prefix+'/dashboard/teams/'+team.slug+'/marketplace?view=platforms';
  return new Response(`<!doctype html><html lang="en"><title>Saved marketplace link</title>
    <main><h1>Product Engineering</h1><p>To adrian@studio.example</p>
    <a href="${href}">Open saved Platforms view</a></main></html>`,{
    headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"},
  });
}
