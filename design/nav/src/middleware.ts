import { installedApp } from '../../fixtures/managed/access.ts';
import { otherUser } from '../../fixtures/managed/states.ts';
import { gatewayDecision } from '../../fixtures/scenarios/decisions.ts';
import { integrationMarketplace } from '../../fixtures/scenarios/index.ts';
import { entryOutcome } from './server/outcome.ts';
import { entryPath } from '../../fixtures/operations/enrollment.ts';
import { providerPath } from '../../fixtures/operations/providers.ts';
import { advance,settleDomain } from '../../fixtures/operations/domains.ts';
import { settleConnection } from '../../fixtures/operations/connections.ts';
import { settle } from '../../fixtures/operations/commerce.ts';
import { advanceCheckpoint } from '../../fixtures/operations/recovery.ts';
import { world } from '../../fixtures/entities/world.ts';
import { productClient } from '../../fixtures/operations/product.ts';
import { linkState } from '../../fixtures/operations/account.ts';
import { tick } from '../../fixtures/operations/lifecycle.ts';
import { invokeTool } from '../../fixtures/operations/mcp.ts';
import { templates, identityAsset, identityPage } from './server/identity.ts';
import { presentation } from '../../../apps/web/src/server/presentation.ts';
import { defineMiddleware } from 'astro:middleware';
import { composeWebGateway } from '../../../apps/web/src/server/gateway.ts';
import { GET as search } from '../../../apps/web/src/pages/dashboard/search.json.ts';
import { catalog } from '../../viewer/catalog/index.ts';
import { context, reset, session } from '../../fixtures/runtime/session.ts';
import { controls } from './managed/controls.ts';
import { route, edit } from '../../fixtures/managed/draft.ts';
import { bridge } from './server/preview.ts';
import { feedback } from './server/feedback.ts';

export const onRequest = defineMiddleware(async (ctx,next) => {
  const { pathname, search: query, origin } = ctx.url;
  if (pathname.startsWith('/identity-assets/')) return identityAsset(pathname.slice(17));
  if (pathname === '/viewer' || pathname.startsWith('/history/') || pathname === '/reference') return next();
  const match = /^\/preview\/([0-9a-f-]{36})\/([a-z0-9-]+)(\/.*)?$/.exec(pathname);
  if (!match) return ctx.redirect('/viewer');
  const [, id, key, path = '/'] = match;
  const screen = catalog.screens[key!];
  if (!screen?.scenario || !screen.url) return new Response('Unknown fixture', {status:404});
  const base = '/preview/' + id + '/' + key;
  const run = session(id!,key!,screen.scenario,origin);
  if (run.screen !== key) return new Response('Mismatched session',{status:409});
  const w = run.destination && !path.startsWith('/marketplace') ? run.destination : run.state;
  if (path === '/reset' && ctx.request.method === 'POST') {
    reset(id!);
    return new Response(null, {status:204});
  }
  if (path === '/trace') return Response.json({actor:w.session.subjectId,installation:w.installation.id,scenario:w.scenario,
    http:w.traces, mcp:w.toolTraces},{headers:{'Cache-Control':'no-store'}});
  if (path === '/mcp' && ctx.request.method==='POST') {
    const request = await ctx.request.json().catch(()=>null);
    if (typeof request?.name!=='string') return new Response('Expected a tool name',{status:400});
    return invokeTool(w,request.name,request.arguments ?? {});
  }
  if (path === '/chat') return new Response('<h2>Chat</h2><p>Design example</p><label>Message <textarea></textarea></label>',
    {headers:{'Content-Type':'text/html'}});
  if (path === '/sign-out') return ctx.redirect('/viewer#public-home');
  if (path === '/handoff') return new Response('External handoff simulated. Return to the previous page to continue.');
  if (path === '/viewer' || path.startsWith('/preview/')) return new Response(null,{status:404});
  if (path.startsWith(route) && ctx.request.method==='POST') {
    const form=await ctx.request.clone().formData();
    const intent=form.get('intent');
    if (intent==='draft' || intent==='review-memory' || intent==='recover' || intent==='revoke' || intent==='remove') {
      if (intent==='recover'||intent==='revoke'||intent==='remove') {
        const record=installedApp(w,run.managed,path.slice(route.length));
        const grant=record.grants.find(item=>intent==='remove'
          ? item.address===(run.managed.selected ?? otherUser) : item.id===form.get('grantId'));
        if (!grant?.address || grant.status==='revoked' || (intent==='recover' && grant.status!=='active')) {
          return new Response('This app grant is unavailable.',{status:409});
        }
        run.managed.selectedRole=grant.role;
        form.set('address',grant.address);
        if (intent==='remove') grant.status='revoked';
      }
      const target = edit(run.managed,form);
      if (!target) return new Response('This draft action is unavailable. Go back to continue.',{status:422});
      return ctx.redirect(base+route+target,303);
    }
  }
  const url = new URL(origin);
  url.pathname = path;
  url.search = query;
  if (path==='/feedback-connect' && w.scenario==='connect-feedback' && ctx.request.method==='GET') {
    url.search = new URLSearchParams({project:'platfolio',origin:'https://studio.example',
      nonce:'11111111-1111-4111-8111-111111111111',frameNonce:'22222222-2222-4222-8222-222222222222'}).toString();
  }
  const authenticated = path.startsWith('/priority-credits/') || path==='/feedback-connect' || path.endsWith('/deploy') || path.startsWith('/dashboard') || path.startsWith('/embed/');
  ctx.locals.gateway = composeWebGateway({ PLATFOLIO_DEPLOY_PROFILE: w.installation.role,PLATFOLIO_INTEGRATION_MARKETPLACE:integrationMarketplace(w.scenario)?'on':'off' });
  ctx.locals.browserOrigin = origin;
  ctx.locals.presentation = presentation;
  // Keep the public address across internal route rewrites for active links
  // and sign-in continuations. Never expose internal handler names to users.
  ctx.locals.productUrl = new URL(url);
  ctx.locals.pageInputs = {
    supportAuthorization: '/support-authorization',
    ...(w.mode==='unsupported' || w.mode==='unavailable' ? {captureIssue:w.mode} : {}),
  };
  if (ctx.request.method==='GET' && path+query===screen.url && !w.writes.size) {
    const message=entryOutcome(w);
    if (message) ctx.locals.workspaceOutcome=message;
  }
  ctx.locals.identity = authenticated ? { state:'authenticated', access:'fixture', session:w.session } : {state:'anonymous'};
  return context.run({...run,state:w}, async () => {
    if (w.fleet.job && path==='/dashboard/operations/'+w.fleet.job.id) {
      const job = await productClient().GET('/operations/{operationId}',{params:{path:{operationId:w.fleet.job.id}}});
      if (job.data?.state==='succeeded') return ctx.redirect(base+new URL(job.data.link.href).pathname,303);
    }
    if (path === '/dashboard/search.json') return search({ ...ctx, url });
    if (path.startsWith('/priority-credits/feedback/')) {
      ctx.locals.gateway=composeWebGateway({PLATFOLIO_DEPLOY_PROFILE:'hub'});
      const intent=w.intents.get(path.slice('/priority-credits/feedback/'.length));
      if (intent?.confirmed && ctx.request.method==='GET') {
        url.pathname='/feedback-result';
        url.searchParams.set('id',intent.id);
      }
    }
    if (path.startsWith('/dashboard/teams/fractalsynapse/support/platfolio/feedback/') && path.endsWith('/files/note')) {
      const entry=w.triage.queue.find(item=>item.report.id===path.split('/').at(-3));
      if (!entry?.report.attachments?.length || !w.teams.some(t=>t.id==='fractalsynapse' && t.role==='owner')) return new Response(null,{status:404});
      return new Response(w.triage.file,{headers:{'Content-Type':'text/plain','Cache-Control':'no-store'}});
    }
    if (path === '/feedback-handoff' || path === '/embed/support/platfolio/transport') {
      return feedback(new Request(url,ctx.request),w);
    }
    if (path.startsWith('/dashboard/operations/') && ctx.request.method==='GET' && ctx.request.headers.get('accept')==='application/json') {
      advanceCheckpoint(w,path.slice('/dashboard/operations/'.length));
      tick(w.change,path.slice('/dashboard/operations/'.length));
      settle(w);
      settleDomain(w);
      settleConnection(w);
    }
    if (path.endsWith('/domains') && !w.domains.workspace && ctx.request.method==='GET' && ctx.request.headers.get('sec-fetch-dest')==='empty') {
      w.domains.items.forEach(advance);
    }
    const start = w.traces.length;
    if ((path==='/dashboard/setup'||path.startsWith('/dashboard/administration') && w.installation.role==='spoke') && w.owner) {
      const {data} = await productClient().GET('/setup');
      if (data) ctx.locals.privateSetup=data;
    }
    const linking = path==='/identity/link' && w.account.linkPending;
    if (path==='/identity/link/complete' && ctx.request.method==='POST' && w.account.linkPending) {
      const result = await productClient().POST('/account/hub-link/confirmation', {
        body:{state:linkState,issuer:w.account.federation.issuer!,code:'example'},
      });
      return new Response(null,{status:result.response.status});
    }
    const receiptLogin = w.scenario==='edition-sign-in' && url.searchParams.get('authenticate')==='1' &&
      path==='/dashboard/teams/product-engineering/marketplace/acquisitions/field-021';
    const identity = receiptLogin || linking || Object.hasOwn(templates,path);
    // A pinned redeploy uses the web gateway's review and progress pages.
    // The fixture decision still owns the approval and simulated completion.
    const pinnedRestart=w.change?.plan.action==='redeploy' && w.change.plan.expected;
    if (w.change?.decision && !pinnedRestart && !gatewayDecision(w.scenario)) {
      const id = w.change.plan.id;
      if (path==='/dashboard/changes/'+id || path==='/dashboard/operations/'+id) {
        url.pathname=path.startsWith('/dashboard/changes/') ? '/decision' : '/operation-decision';
      }
    }
    if (path.startsWith('/integrations/') && url.searchParams.has('choose') && w.scenario.startsWith('store-')) {
      url.pathname='/integration-destination';
      url.searchParams.set('id',path.split('/')[2]!);
    }
    if (w.scenario==='report-external' && path==='/external/starter-web/domains') url.pathname='/report-host';
    if (path==='/dashboard/teams/fractalsynapse/development' && url.searchParams.has('invoice') &&
      (w.scenario.startsWith('commerce-development-invoice') || w.scenario==='commerce-development-payment-due')) url.pathname='/billing';
    if (path==='/dashboard/teams/product-engineering/settings' && url.searchParams.has('agent')) url.pathname='/agents';
    if (path.startsWith('/dashboard/administration') && url.searchParams.has('inspect') && w.owner) url.pathname=path.endsWith('/recovery') ? '/recovery-check' : '/inspection';
    if (w.enrollment && (path===entryPath || path===screen.gateway) && url.searchParams.has('enroll')) url.pathname='/enroll';
    if (path===providerPath && url.searchParams.has('grant') && w.scenario.startsWith('provider-')) url.pathname='/grant';
    const provider=/^\/dashboard\/teams\/([^/]+)\/connections\/server$/.exec(path);
    if (provider && url.searchParams.has('step')) {
      url.pathname='/provider';
      url.searchParams.set('team',provider[1]!);
    }
    const response = identity ? identityPage(linking || receiptLogin ? '/sign-in' : path as keyof typeof templates,base,linking,url.searchParams.get('step') ?? '',w.installation.role==='spoke',receiptLogin ? path : undefined) : await next(url);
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
    const isolated=html.replace('data-scope="[','data-scope="[&quot;'+id+'&quot;,');
    const issues = w.traces.slice(start).filter(t=>t.issue);
    const notice = issues.length ? '<aside role="alert" data-preview-error>Part of this preview is unavailable.</aside>' : '';
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    headers.delete('set-cookie');
    headers.set('cache-control','no-store');
    headers.set('content-security-policy', "connect-src 'self' ws://127.0.0.1:*; frame-src 'self'; form-action " + (identity ? "'none'" : "'self'") + "; img-src 'self' data: blob:; font-src 'self' data:");
    return new Response(isolated.replace('<head>', () => '<head>' + (path.startsWith(route) ? controls(base) : '') + bridge(base,w.scenario,screen.url!)).replace('</body>',notice + '</body>'),
      {status:response.status,headers});
  });
});
