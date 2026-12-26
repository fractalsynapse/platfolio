import { setTimeout as wait } from 'node:timers/promises';
import { MCP_METADATA_PATH, MCP_PATH } from '../../contracts/src/mcp-endpoints.ts';
import { installationIssuer, installationPublicChecks, readInstallationSignIn } from '../../contracts/src/installation-runtime.ts';

type Origins = { site: string; api: string; identity: string; registry?: string };
type Target = {
  origins: Origins;
  commit: string;
  releaseTag: string | null;
  pluginProfileDigest?: string;
} & (
  { role: 'hub'; requireRegistration?: boolean; verifyConnect?: boolean; verifyCrossSpokeServices?: boolean } |
  { role: 'private'; requireRegistration?: never; verifyConnect?: never; verifyCrossSpokeServices?: never }
);

function publicOrigin(value: unknown) {
  if (typeof value !== 'string') return;
  const url = URL.parse(value);
  if (url?.protocol === 'https:' && url.origin === value) return url.origin;
}

const requestOptions = (timeoutMs = 8_000) => ({ redirect: 'error', signal: AbortSignal.timeout(timeoutMs) }) as const;

async function discoverSpokeIdentity(origin: string, request: typeof fetch) {
  try {
    const response = await request(installationIssuer(origin) + '/.well-known/openid-configuration', requestOptions());
    if (!response.ok) {
      await response.body?.cancel();
      return;
    }
    const { issuer } = await response.json() as { issuer?: unknown };
    const identity = typeof issuer === 'string' && publicOrigin(URL.parse(issuer)?.origin);
    if (identity && installationIssuer(identity) === issuer) return identity;
  } catch {
    // Discovery may still be starting. The public Keycloak readiness check controls the retry.
  }
}

async function verifyPublicReadiness(target: Target, request: typeof fetch, sleep: (milliseconds: number) => Promise<void>) {
  const { origins, commit, role, releaseTag } = target;
  const revision = role === 'hub' || releaseTag !== null ? { releaseTag } : {};
  let verifiedIdentity: string | undefined;
  let pending: string[] = [];
  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt) await sleep(10_000);
    if (role === 'private' && !verifiedIdentity) verifiedIdentity = await discoverSpokeIdentity(origins.identity, request);
    const identityAliases = verifiedIdentity ? [verifiedIdentity] : [];
    const probes = installationPublicChecks({ origins, revision: commit, role, identityAliases, ...revision }, request)
      .filter(({ label }) => attempt === 0 || pending.includes(label));
    const outcomes = await Promise.all(probes.map(({ read }) => read()));
    pending = probes.filter((_, index) => !outcomes[index]).map(({ label }) => label);
    if (!pending.length) return verifiedIdentity ?? origins.identity;
  }
  throw new Error('Installation verification failed: ' + pending.join(', ') +
    '. Check the reported DNS records and HTTPS, then retry this candidate.');
}

type HttpsCheck = <T>(label: string, read: () => Promise<T>) => Promise<T>;

async function checkHttps<T>(label: string, read: () => Promise<T>, sleep: (milliseconds: number) => Promise<void>): Promise<T> {
  const delays = [1000, 3000];
  for (let attempt = 0; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      if (!(error instanceof Error) || error.name !== 'TimeoutError') throw error;
      const delay = delays[attempt];
      if (delay === undefined) throw new Error(`Installation verification timed out: ${label}. Retry the same candidate.`, { cause: error });
      await sleep(delay);
    }
  }
}

async function verifyReleaseAccess(target: Target, identity: string, request: typeof fetch, check: HttpsCheck) {
  const { origins, role } = target;
  const readJson = <T>(label: string, url: string) => check(label, async () => {
    const response = await request(url, requestOptions());
    return { ok: response.ok, data: await response.json() as T | null };
  });
  const [system, session, discovery, keys] = await Promise.all([
    readJson<{ role?: unknown; origin?: unknown }>('API system', origins.api + '/api/v2/system'),
    check('API session authorization', async () => {
      const response = await request(origins.api + '/api/v2/account/session', requestOptions());
      await response.body?.cancel();
      return response.status;
    }),
    readJson<{ resource?: unknown }>('MCP discovery', origins.api + MCP_METADATA_PATH),
    readJson<{ keys?: unknown }>('Keycloak signing keys', installationIssuer(identity) + '/protocol/openid-connect/certs'),
  ]);
  const site = publicOrigin(system.data?.origin);
  const metadata = discovery.data;
  const resource = typeof metadata?.resource === 'string' && URL.parse(metadata.resource);
  const validResource = resource && publicOrigin(resource.origin) && resource.href === resource.origin + MCP_PATH &&
    (role === 'private' || resource.origin === origins.api);
  if (!system.ok || system.data?.role !== (role === 'private' ? 'spoke' : 'hub') || !site || (role === 'hub' && site !== origins.site) ||
      session !== 401 || !discovery.ok || !validResource || !keys.ok ||
      !Array.isArray(keys.data?.keys) || !keys.data.keys.some((key: unknown) => key !== null && typeof key === 'object' && 'kid' in key && typeof key.kid === 'string')) {
    throw new Error('The release failed API authentication, MCP discovery, or identity signing-key verification.');
  }
  const denied = await check('MCP authorization', async () => {
    const response = await request(origins.api + MCP_PATH, {
      ...requestOptions(), method: 'POST', headers: { 'Content-Type': 'application/json', 'Mcp-Method': 'tools/list' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    await response.body?.cancel();
    return response;
  });
  if (denied.status !== 401 || !denied.headers.get('WWW-Authenticate')?.includes(resource.origin + MCP_METADATA_PATH)) {
    throw new Error('The MCP endpoint did not return its expected authorization challenge.');
  }
  return site;
}

/** Verify the public services of the exact CI candidate after placement. */
export async function verifyDeployedInstallation(target: Target,
  { request = fetch, sleep = wait }: { request?: typeof fetch; sleep?: (milliseconds: number) => Promise<void> } = {}) {
  const { origins, role, releaseTag, requireRegistration, verifyConnect, verifyCrossSpokeServices } = target;
  const check: HttpsCheck = (label, read) => checkHttps(label, read, sleep);
  const identity = await verifyPublicReadiness(target, request, sleep);
  if (target.pluginProfileDigest) {
    await check('API plugin profile', async () => {
      const version = await request(origins.api + '/version', requestOptions());
      await version.body?.cancel();
      if (!version.ok || version.headers.get('x-platfolio-plugin-profile') !== target.pluginProfileDigest) {
        throw new Error('The running API does not match the candidate plugin profile.');
      }
    });
  }
  // Untagged CI spokes can still be awaiting owner setup.
  if (role === 'private' && !releaseTag) return;

  const site = releaseTag ? await verifyReleaseAccess(target, identity, request, check) : origins.site;
  const signIn = await check('site sign-in redirect', () => readInstallationSignIn(site, identity, request, true));
  if (!signIn) throw new Error('The site could not start sign-in at its active identity service.');
  if (releaseTag || requireRegistration) {
    await check(requireRegistration ? 'Keycloak registration page' : 'Keycloak sign-in page', async () => {
      const login = await request(signIn.href, requestOptions(10_000));
      if (requireRegistration) {
        const html = await login.text();
        if (!login.ok || !/id="kc-register"\s+href="[^"]*\/login-actions\/registration\b/.test(html)) {
          throw new Error('Hub mail is not ready. Keycloak did not offer public registration after SMTP setup.');
        }
      } else {
        await login.body?.cancel();
        if (!login.ok) throw new Error('The release sign-in page did not load.');
      }
    });
  }
  if (verifyConnect) {
    await check('Stripe Connect unsigned webhook rejection', async () => {
      const result = await request(origins.api + '/api/v1/marketplace/connect-webhook', {
        ...requestOptions(), method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
      });
      const failure = await result.json() as { error?: string };
      if (result.status !== 401 || failure.error !== 'invalid-payment-signature') {
        throw new Error('The staging Stripe Connect webhook must be enabled and refuse unsigned events.');
      }
    });
  }
  if (verifyCrossSpokeServices) {
    await check('API cross-workspace services capability', async () => {
      const response = await request(origins.api + '/api/v2/system', requestOptions());
      const system = await response.json() as { capabilities?: string[] };
      if (!response.ok || !system.capabilities?.includes('cross_spoke_services')) {
        throw new Error('The staging hub did not enable cross-workspace shared services.');
      }
    });
  }
}
