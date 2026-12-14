export const installationWorkerReadiness = '/readyz';
export const installationReadiness = { site: '/status', api: '/readyz', identity: '/realms/platfolio' } as const;
export const workerData = '/launch-state';
export const workerStart = 'sh -c \"chown node:node /launch-state && exec su -s /bin/sh node -c \'node /app/scripts/customer-installation-worker.ts\'\"';
export const privateInstallationRole = { name: 'PLATFOLIO_INSTALLATION_ROLE', value: 'private' } as const;
export const spokeRegistryPort = 8081;


type Origins = { site: string; api: string; identity: string; registry?: string };

export const installationIssuer = (identity: string) => identity + installationReadiness.identity;

type RuntimeEvidence = {
  origins: Origins;
  revision: string;
  role: 'hub' | 'private';
  releaseTag?: string | null;
  identityAliases?: readonly string[];
};

export function installationPublicChecks({ origins, revision, role, releaseTag, identityAliases = [] }: RuntimeEvidence,
  request: typeof fetch = fetch, timeout = 8000) {
  const issuer = installationIssuer(origins.identity);
  const probe = (label: string, url: string, matches: (response: Response) => boolean | Promise<boolean>) => ({
    label,
    read: async () => {
      try {
        const response = await request(url, { redirect: 'error', signal: AbortSignal.timeout(timeout) });
        try { return await matches(response); }
        finally { if (!response.bodyUsed) await response.body?.cancel(); }
      } catch {
        return false;
      }
    },
  });
  const json = (label: string, url: string, fields: Record<string, unknown>,
    check?: (body: Record<string, unknown>) => boolean) =>
    probe(label, url, async (response) => {
      if (!response.ok) return false;
      const body = await response.json() as Record<string, unknown>;
      return Object.entries(fields).every(([key, value]) => body[key] === value) && (!check || check(body));
    });
  return [
    json('site readiness', origins.site + installationReadiness.site, { status: 'ok' }),
    json('site version', origins.site + '/version.json', { commit: revision }),
    json('API readiness', origins.api + installationReadiness.api, { status: 'ready' }, ({ checks }) =>
      Array.isArray(checks) && ['database', 'identity'].every((name) =>
        checks.some((item) => item?.name === name && item.status === 'ok'))),
    json('API version', origins.api + '/version', {
      commit: revision, installationRole: role, ...(releaseTag !== undefined ? { version: releaseTag } : {}),
    }),
    json('Keycloak discovery', issuer + '/.well-known/openid-configuration', {}, (body) =>
      body.issuer === issuer || identityAliases.some((alias) => body.issuer === installationIssuer(alias))),
    ...(origins.registry ? [
      json('OCI gateway readiness', origins.registry + '/status', { status: 'ok' }),
      probe('OCI registry authentication', origins.registry + '/v2/', (response) =>
        response.status === 401 && response.headers.get('docker-distribution-api-version') === 'registry/2.0' &&
        response.headers.get('www-authenticate')?.startsWith('Basic ') === true),
    ] : []),
  ];
}

export async function readInstallationSignIn(site: string, identity: string, request: typeof fetch,
  returnToDashboard = false) {
  const entry = site + (returnToDashboard ? '/sign-in?next=%2Fdashboard' : '/sign-in');
  const response = await request(entry, { redirect: 'manual', signal: AbortSignal.timeout(10_000) });
  await response.body?.cancel();
  const authorization = URL.parse(response.headers.get('location') ?? '');
  if (response.status === 303 && authorization?.origin === identity &&
      authorization.pathname === installationReadiness.identity + '/protocol/openid-connect/auth' &&
      authorization.searchParams.get('redirect_uri') === site + '/callback' &&
      authorization.searchParams.get('client_id') === 'platfolio-web' &&
      authorization.searchParams.get('code_challenge_method') === 'S256') return authorization;
}
