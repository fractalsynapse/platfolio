import type { APIContext } from 'astro';
import { readAppWithEnvironments } from './app.ts';
import { hostingReadTimeout, productClient } from './product.ts';
import { redirect, sessionUnavailable } from './session.ts';

export async function appDomains(Astro: Pick<APIContext,'request'|'params'|'locals'|'url'|'rewrite'>) {
  const scope = await readAppWithEnvironments(Astro, hostingReadTimeout);
  const name = Astro.params.environment;
  if (scope.state === 'hidden' || !name) return Astro.rewrite('/404');
  if (scope.state !== 'ready') return sessionUnavailable();
  const { app, team, teams, client } = scope;
  const appEnvironment = scope.environments.find(({ name: saved }) => saved === name);
  if (!appEnvironment) return Astro.rewrite('/404');
  const path = { teamId: team.id, appId: app.id, environment: name };
  const owner=team.role==='owner';
  const [system, mapping] = await Promise.all([
    client.GET('/system'),
    client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}/hosting-mappings', { params: { path } }),
  ]).catch(() => []);
  if (!system?.data) return new Response('Platfolio could not read workspace capabilities. Try again in a moment.', { status: 503 });
  const enabled = system.data.capabilities.includes('custom_domains');
  const cursor = Astro.url.searchParams.get('cursor');
  const domains = enabled ? await client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}/domains', {
    params: { path, query: { ...(cursor ? { cursor } : {}) } },
  }).catch(() => null) : null;
  let adding = Astro.url.searchParams.has('add');
  let hostname = '';
  let service = '';
  let error: string | undefined;
  if (Astro.request.method === 'POST') {
    if (!owner || !enabled || Astro.locals.identity.state !== 'authenticated') return Astro.rewrite('/404');
    const request = await Astro.request.formData().catch(() => null);
    const action = request?.get('action');
    hostname = String(request?.get('hostname') ?? '');
    service = String(request?.get('service') ?? '');
    const domainId = String(request?.get('domainId') ?? '');
    const params = { path, header: { 'Idempotency-Key': String(request?.get('key') ?? '') } };
    const writer = productClient(Astro.request, Astro.locals.identity.access, 20000);
    if (action === 'attach' || action === 'detach') {
      const result = await writer.POST('/teams/{teamId}/apps/{appId}/environments/{environment}/domain-plans', {
        params, body: { action, hostname, service, ...(action === 'detach' ? { currentDomainId: domainId } : {}) },
      }).catch(() => null);
      if (result?.data) return redirect('/dashboard/changes/' + encodeURIComponent(result.data.id));
      adding = action === 'attach';
      error = result?.error?.detail ?? 'Platfolio couldn’t prepare the domain review.';
    }
  }
  return {team,teams,props:{team,app,appEnvironment,name,enabled,data:domains?.data,mappings:mapping?.data?.mappings,adding,hostname,service,error}};
}
