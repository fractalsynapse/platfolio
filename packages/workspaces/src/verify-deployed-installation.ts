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
  { role: 'hub'; requireRegistration?: boolean; verifyConnect?: boolean } |
  { role: 'private'; requireRegistration?: never; verifyConnect?: never }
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

async function verifyReleaseAccess(target: Target, identity: string, request: typeof fetch) {
  const { origins, role } = target;
  const read = (path: string) => request(origins.api + path, requestOptions());
  const [system, session, discovery, keys] = await Promise.all([
    read('/api/v2/system'),
    read('/api/v2/account/session'),
    read(MCP_METADATA_PATH),
    request(installationIssuer(identity) + '/protocol/openid-connect/certs', requestOptions()),
  ]);
  await session.body?.cancel();
  const info = await system.json() as { role?: unknown; origin?: unknown } | null;
  const metadata = await discovery.json() as { resource?: unknown } | null;
  const jwks = await keys.json() as { keys?: unknown } | null;
  const site = publicOrigin(info?.origin);
  const resource = typeof metadata?.resource === 'string' && URL.parse(metadata.resource);
  const validResource = resource && publicOrigin(resource.origin) && resource.href === resource.origin + MCP_PATH &&
    (role === 'private' || resource.origin === origins.api);
  if (!system.ok || info?.role !== (role === 'private' ? 'spoke' : 'hub') || !site || (role === 'hub' && site !== origins.site) ||
      session.status !== 401 || !discovery.ok || !validResource || !keys.ok ||
      !Array.isArray(jwks?.keys) || !jwks.keys.some((key: unknown) => key !== null && typeof key === 'object' && 'kid' in key && typeof key.kid === 'string')) {
    throw new Error('The release failed API authentication, MCP discovery, or identity signing-key verification.');
  }
  const denied = await request(origins.api + MCP_PATH, {
    ...requestOptions(), method: 'POST', headers: { 'Content-Type': 'application/json', 'Mcp-Method': 'tools/list' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
  await denied.body?.cancel();
  if (denied.status !== 401 || !denied.headers.get('WWW-Authenticate')?.includes(resource.origin + MCP_METADATA_PATH)) {
    throw new Error('The MCP endpoint did not return its expected authorization challenge.');
  }
  return site;
}

/** Verify the public services of the exact CI candidate after placement. */
export async function verifyDeployedInstallation(target: Target,
  { request = fetch, sleep = wait }: { request?: typeof fetch; sleep?: (milliseconds: number) => Promise<void> } = {}) {
  const { origins, role, releaseTag, requireRegistration, verifyConnect } = target;
  const identity = await verifyPublicReadiness(target, request, sleep);
  if (target.pluginProfileDigest) {
    const version = await request(origins.api + '/version', requestOptions());
    await version.body?.cancel();
    if (!version.ok || version.headers.get('x-platfolio-plugin-profile') !== target.pluginProfileDigest) {
      throw new Error('The running API does not match the candidate plugin profile.');
    }
  }
  // Untagged CI spokes can still be awaiting owner setup.
  if (role === 'private' && !releaseTag) return;

  const site = releaseTag ? await verifyReleaseAccess(target, identity, request) : origins.site;
  const signIn = await readInstallationSignIn(site, identity, request, true);
  if (!signIn) throw new Error('The site could not start sign-in at its active identity service.');
  if (releaseTag || requireRegistration) {
    const login = await request(signIn.href, requestOptions(10_000));
    if (requireRegistration) {
      const html = await login.text();
      if (!login.ok || !/id="kc-register"\s+href="[^"]*\/login-actions\/registration\b/.test(html)) {
        throw new Error('Staging mail is not ready. Keycloak did not offer public registration after SMTP setup.');
      }
    } else {
      await login.body?.cancel();
      if (!login.ok) throw new Error('The release sign-in page did not load.');
    }
  }
  if (verifyConnect) {
    const result = await request(origins.api + '/api/v1/marketplace/connect-webhook', {
      ...requestOptions(), method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
    });
    const failure = await result.json() as { error?: string };
    if (result.status !== 401 || failure.error !== 'invalid-payment-signature') {
      throw new Error('The staging Stripe Connect webhook must be enabled and refuse unsigned events.');
    }
  }
}
