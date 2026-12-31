import type {World} from '../entities/world.ts';

export const publisherMail={
  personal:{scenario:'hub',label:'Check personal hub sign-in methods outside Administration'},
  issuer:{scenario:'admin-hub',label:'Inspect the registered Studio issuer in hub administration'},
  directory:{scenario:'public',label:'Compare public platforms outside private service discovery'},
  pricing:{scenario:'commerce-seller-active-offer',label:'Inspect the Field Notes seller and first sale'},
  connections:{scenario:'access-hub',label:'Review connections in the linked Fractal Synapse hub'},
  onboarding:{scenario:'edition-package-empty',label:'Open the new integration publisher account'},
  decisions:{scenario:'edition-package-decisions',label:'Read the integration submission decisions'},
} as const;
export type PublisherMail=keyof typeof publisherMail;
export const publisherPath='/dashboard/teams/fractalsynapse/publishing?view=integrations';

export function hubPath(kind:PublisherMail) {
  if (kind==='personal') return '/dashboard/account/sign-in-methods';
  if (kind==='issuer') return '/dashboard/administration';
  if (kind==='directory') return '/marketplace';
  if (kind==='pricing') return '/dashboard/teams/fractalsynapse/seller';
  return kind==='connections'?'/dashboard/teams/fractalsynapse/connections':publisherPath;
}

export function publisherMessage(studio:World,hub:World,kind:PublisherMail,base:string) {
  const reject=()=>new Response(null,{status:409});
  if (!Object.hasOwn(publisherMail,kind) || studio.scenario!==(kind==='issuer' || kind==='personal'?'admin-federation-ready':kind==='directory'?'service-discover':kind==='connections'?'access-spoke':'edition-list') ||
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
  if (kind==='issuer' || kind==='personal') {
    const auth=studio.account.federation;
    if (!studio.owner || !!hub.owner!==(kind==='issuer') || !auth.enabled || auth.status!=='ready' || auth.hubAccountLinked ||
        auth.issuer!=='https://hub.example/realms/platfolio') return reject();
    return new Response(`<!doctype html><html lang="en"><title>Issuer registration</title>
      <main><p>To adrian@studio.example</p><h1>Fractal Synapse · Platfolio Hub</h1>
      <p>Fractal Studio · Verified issuer https://hub.example/realms/platfolio</p><a href="${base+hubPath(kind)}">${publisherMail[kind].label}</a></main></html>`,
      {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'"}});
  }
  if (kind==='connections') {
    const grant=studio.access.byTeam.get('product-engineering')?.find(c=>c.id==='marketplace');
    const account=hub.access.byTeam.get('fractalsynapse')?.find(c=>c.id==='railway');
    if (grant?.status!=='verified' || grant.teamId!=='product-engineering' ||
        grant.allowedResources?.[0]!=='Fractal Synapse' || account?.status!=='verified' ||
        account.teamId!=='fractalsynapse' || account.railwayAccess?.method!=='oauth' ||
        !account.usedBy?.some(r=>r.installationId==='hub' && r.teamId==='fractalsynapse' && r.spokeId==='studio-sandbox'))
      return reject();
    return new Response(`<!doctype html><html lang="en"><title>Hub connections</title>
      <main><p>To adrian@studio.example</p><h1>Fractal Synapse · Platfolio Hub</h1>
      <p>Studio Sandbox · Railway account</p>
      <a href="${base+hubPath(kind)}">${publisherMail[kind].label}</a></main></html>`,
      {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'"}});
  }
  if (kind==='directory') {
    const identity=studio.services.catalog.find(c=>c.id==='identity');
    if (!studio.installation.capabilities.includes('cross_spoke_services') ||
        !studio.apps.some(app=>app.id==='product-engineering-workbench' && app.environments.includes('staging')) ||
        identity?.provider?.handle!=='northline' || identity.version!=='1.0.0' || identity.audience!=='allowed_teams' ||
        identity.publicationState!=='published' || hub.listings.some(l=>l.id==='identity') ||
        !['workbench','starter-web','field-notes'].every(id=>hub.listings.some(l=>l.id===id && l.status==='published'))) return reject();
    return new Response(`<!doctype html><html lang="en"><title>Service discovery</title>
      <main><p>To adrian@studio.example</p><h1>Fractal Synapse · Platfolio Hub</h1>
      <p>Workbench staging · Northline Identity 1.0.0 stays restricted to allowed teams.</p>
      <a rel="noreferrer" href="${base+hubPath(kind)}">${publisherMail[kind].label}</a></main></html>`,
      {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'"}});
  }
  if (kind==='pricing') {
    const {teamId,seller,offers,settlements}=hub.commerce;
    const [offer]=offers;
    if (teamId!=='fractalsynapse' || seller.status!=='ready' || seller.commerceMode!=='sandbox' ||
        !seller.chargesEnabled || !seller.payoutsEnabled || offers.length!==1 ||
        offer?.id!=='field-notes-021' || offer.listingId!=='field-notes' || offer.seller.handle!==teamId ||
        offer.state!=='active' || offer.releaseId!=='0.2.1' || offer.price.currency!=='usd' || offer.price.amountMinor!==100 ||
        !studio.editions.releases.some(r=>r.listingId==='field-notes' && r.version==='0.2.1' && r.status==='published') ||
        settlements.length!==2 || settlements.some((r,i)=>r.state!=='paid' || r.orderId!=='pf-1042' ||
          r.kind!==(i?'fee':'sale') || r.amount.currency!=='usd' || r.amount.amountMinor!==(i?10:100))) return reject();
    return new Response(`<!doctype html><html lang="en"><title>Seller notification</title>
      <main><p>To adrian@studio.example</p><h1>Fractal Synapse · Platfolio Hub</h1>
      <p>Field Notes 0.2.1 · PF-1042 · $1.00 less $0.10</p>
      <a href="${base+hubPath(kind)}">${publisherMail[kind].label}</a></main></html>`,
      {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'"}});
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
