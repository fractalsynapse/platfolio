import type { AstroGlobal } from 'astro';
import type { PageInputs } from './page-inputs.d.ts';
import type { readTeamPage } from './team.ts';

type OwnerScope = Extract<Awaited<ReturnType<typeof readTeamPage>>, { state: 'ready' }>;

export async function agentAccess(
  Astro: AstroGlobal,
  scope: OwnerScope,
): Promise<PageInputs['settings'] | Response> {
  const { team, teams, client } = scope;
  const requested = Astro.url.searchParams.get('agent');
  if (!requested) return;
  const { identity } = Astro.locals;
  if (
    team.role !== 'owner' ||
    identity.state !== 'authenticated' ||
    !['agents', 'configure', 'audit', 'grant', 'granted', 'access', 'issue', 'key-issued'].includes(requested)
  )
    return Astro.rewrite('/404');
  const teamId = team.id;
  const response = await client
    .GET('/teams/{teamId}/agent-grants', { params: { path: { teamId } } })
    .catch(() => null);
  if (!response?.data?.keyManagement) return Astro.rewrite('/404');
  const grants = response.data.items;
  if (
    grants.some(
      (g) => g.scope.teamId !== teamId || g.scope.installationId !== identity.session.installationId,
    )
  )
    return Astro.rewrite('/404');
  const endpoint = '/teams/{teamId}/agent-grants/{agentGrantId}/keys';
  const view = requested === 'key-issued' ? 'issue' : requested;
  const back = '/dashboard/teams/' + encodeURIComponent(team.slug) + '/settings';
  let issued: NonNullable<PageInputs['settings']>['agents']['issued'];
  let error: string | undefined;
  if (Astro.request.method === 'POST') {
    // Always require explicit issuance against a current grant. Never mint a
    // credential when a result URL is opened, refreshed or prefetched.
    if (view !== 'issue') return new Response(null, { status: 405 });
    const form = await Astro.request.formData().catch(() => null);
    const grant = grants.find((g) => g.id === form?.get('grant'));
    const audience = form?.get('audience');
    const key = form?.get('key');
    const label = form?.get('label');
    if (
      form?.get('action') !== 'issue' ||
      !grant ||
      grant.authentication !== 'api_key' ||
      grant.state !== 'active' ||
      !(Date.parse(grant.expiresAt) > Date.now()) ||
      (audience !== 'rest' && audience !== 'mcp') ||
      typeof label !== 'string' ||
      !label.trim() ||
      label.length > 120 ||
      typeof key !== 'string' ||
      !/^[a-f0-9-]{36}$/i.test(key)
    )
      return new Response(null, { status: 400 });
    Astro.response.headers.set('Cache-Control', 'private, no-store');
    const result = await client
      .POST(endpoint, {
        params: { path: { teamId, agentGrantId: grant.id }, header: { 'Idempotency-Key': key } },
        body: { label: label.trim(), audience, expiresAt: grant.expiresAt },
      })
      .catch(() => null);
    if (result?.data && 'credential' in result.data && result.data.metadata.grantId === grant.id)
      issued = result.data;
    else error = 'This key could not be issued.';
  }
  const rows = await Promise.all(
    grants.map((g) =>
      client.GET(endpoint, { params: { path: { teamId, agentGrantId: g.id } } }).catch(() => null),
    ),
  );
  if (rows.some((r, i) => !r?.data || r.data.items.some((k) => k.grantId !== grants[i]?.id)))
    return new Response(null, { status: 503 });
  const keys = rows.flatMap((r) => r?.data?.items ?? []);
  return { team, teams, agents: { back, grants, keys, view, issued, error } };
}
