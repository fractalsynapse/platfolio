import { RegistryUpstreamCredentialSchema, type RegistryUpstream, type RegistryUpstreamAttach } from '../../../contracts/src/spoke-registry-key.ts';
import type { customerOpenBao } from '../hosting/customer-openbao.ts';
import { verifyCustomerCopy } from './customer-marketplace-retention.ts';
import { dockerHubRegistryOrigin, imageRegistryPull } from './customer-source-images.ts';

import { publicHttpsRequest } from '../hosting/public-https.ts';

type RegistryGrant = RegistryUpstream & { username: string; password: string };
type Stored = { images: RegistryGrant[] };
export type GithubRegistryPull = (repository: string, request?: typeof fetch, credential?: { username: string; password: string }) =>
  ReturnType<typeof imageRegistryPull>;
const describe = ({ origin, repository, digest, verifiedAt, providerVerifiedAt }: RegistryGrant): RegistryUpstream =>
  ({ origin, repository, digest, verifiedAt, ...(providerVerifiedAt ? { providerVerifiedAt } : {}) });

function matches({ origin, repository, digest }: RegistryUpstream, image: string) {
  const suffix = '@' + digest;
  // OCI clients pull the digest even when the reviewed reference includes a display tag.
  return image.endsWith(suffix) && image.slice(0, -suffix.length).replace(/:[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/, '') ===
    `${new URL(origin).host}/${repository}`;
}

export function upstreamRegistryRequest(): typeof fetch {
  return publicHttpsRequest(['GET', 'HEAD'], undefined, 'Unexpected read-only HTTPS registry request');
}

async function registryPull(target: Omit<RegistryGrant, 'verifiedAt'>, request: typeof fetch, github?: GithubRegistryPull): Promise<typeof fetch> {
  if (target.origin === 'https://ghcr.io' && github) {
    const pull = await github(target.repository, request, target);
    if (!pull) throw new Error('GitHub did not issue a scoped pull token');
    return pull.request;
  }
  if (target.origin === dockerHubRegistryOrigin) {
    const pull = await imageRegistryPull({ origin: target.origin, repo: target.repository }, request, target);
    if (!pull) throw new Error('Docker Hub did not issue a scoped pull token');
    return pull.request;
  }
  let bearer: string | undefined;
  return async (input, init) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    if (url.origin !== target.origin) {
      headers.delete('authorization');
      return request(input, { ...init, headers });
    }
    const basic = 'Basic ' + Buffer.from(`${target.username}:${target.password}`).toString('base64');
    headers.set('authorization', bearer ?? basic);
    const response = await request(input, { ...init, headers });
    const challenge = response.headers.get('www-authenticate');
    if (response.status !== 401 || bearer || !challenge?.match(/^Bearer\s/i)) return response;
    await response.body?.cancel();
    const attributes = new Map(Array.from(challenge.matchAll(/([a-z]+)="([^"\r\n]+)"/gi), ([, key, value]) => [key!.toLowerCase(), value!]));
    const realm = URL.parse(attributes.get('realm') ?? '');
    if (!realm || realm.origin !== target.origin || realm.username || realm.password || realm.hash) {
      throw new Error('Use a registry with a same-origin token endpoint');
    }
    const tokenUrl = new URL(realm.origin);
    tokenUrl.pathname = realm.pathname;
    const service = attributes.get('service');
    if (service) tokenUrl.searchParams.set('service', service);
    tokenUrl.searchParams.set('scope', `repository:${target.repository}:pull`);
    const tokenResponse = await request(tokenUrl.href, { headers: { authorization: basic }, signal: init?.signal ?? null });
    const length = Number(tokenResponse.headers.get('content-length'));
    if (!tokenResponse.ok || !Number.isInteger(length) || length <= 0 || length > 32768) {
      await tokenResponse.body?.cancel();
      throw new Error('The registry did not issue a scoped pull token');
    }
    const { token, access_token: access } = await tokenResponse.json() as { token?: unknown; access_token?: unknown };
    const selected = token ?? access;
    if (typeof selected !== 'string' || !/^[A-Za-z0-9._~+/=-]{1,16384}$/.test(selected)) throw new Error('Invalid registry pull token');
    bearer = 'Bearer ' + selected;
    headers.set('authorization', bearer);
    return request(input, { ...init, headers });
  };
}

export function customerRegistryUpstream(vault: ReturnType<typeof customerOpenBao>['registry'], request = upstreamRegistryRequest,
  github?: GithubRegistryPull) {
  async function verify(target: Omit<RegistryGrant, 'verifiedAt'>) {
    const { origin, repository, digest } = target;
    await verifyCustomerCopy({ origin }, { repo: repository, digest, tag: '' }, AbortSignal.timeout(120_000), await registryPull(target, request(), github));
  }
  return {
    async pullImage({ origin, repo, digest }: { origin: string; repo: string; digest?: string | undefined }) {
      if (!digest) return;
      const { grant } = await vault.read<Stored>();
      const selected = grant?.images.find((entry) => entry.origin === origin && entry.repository === repo && entry.digest === digest);
      if (selected) return { source: { origin }, request: await registryPull(selected, request(), github) };
    },
    async status() {
      const { grant } = await vault.read<Stored>();
      if (grant?.images[0]) return describe(grant.images[0]);
    },
    async attach({ origin, repository, digest, encryptedHandoff }: RegistryUpstreamAttach) {
      const input = RegistryUpstreamCredentialSchema.parse(JSON.parse(vault.open(encryptedHandoff)));
      if (input.origin !== origin || input.repository !== repository || input.digest !== digest) throw new Error('The registry scope changed');
      const { version, grant } = await vault.read<Stored>();
      await verify(input);
      const verified = { ...input, verifiedAt: new Date().toISOString() };
      const otherImages = grant?.images.filter((image) => image.origin !== origin || image.repository !== repository || image.digest !== digest) ?? [];
      await vault.write({ images: [verified, ...otherImages] }, version);
      return describe(verified);
    },
    async forImages(images: readonly string[]) {
      const { grant } = await vault.read<Stored>().catch(() => ({ grant: undefined }));
      const credentials = new Map<string, { username: string; password: string }>();
      for (const candidate of grant?.images ?? []) {
        const matched = images.filter((image) => matches(candidate, image));
        if (!matched.length) continue;
        await verify(candidate);
        for (const image of matched) credentials.set(image, { username: candidate.username, password: candidate.password });
      }
      return credentials;
    },
    async confirmPull(verified: ReadonlyMap<string, { username: string; password: string }>) {
      const { grant, version } = await vault.read<Stored>();
      if (!grant) return;
      const now = new Date().toISOString();
      const images = grant.images.map((candidate) => Array.from(verified).some(([image, { username, password }]) =>
        matches(candidate, image) && candidate.username === username && candidate.password === password)
        ? { ...candidate, providerVerifiedAt: now } : candidate);
      if (images.some((image) => image.providerVerifiedAt === now)) await vault.write({ images }, version);
    },
  };
}

export async function customerRegistryStatus({ mode, gateway, storageHealth, upstream }: {
  mode: 'included' | 'existing'; gateway?: URL; storageHealth: string; upstream: ReturnType<typeof customerRegistryUpstream>;
}) {
  if (!gateway) return { mode, status: 'pending' };
  const [reachable, connected] = await Promise.all([
    fetch(storageHealth, { redirect: 'error', signal: AbortSignal.timeout(4000) }).then(async (response) => {
      await response.body?.cancel();
      return response.ok;
    }).catch(() => false),
    upstream.status().catch(() => undefined),
  ]);
  return { mode, status: reachable ? 'pending' : 'degraded', origin: gateway.origin, dnsName: gateway.hostname,
    ...(connected ? { upstream: connected } : {}), evidence: [
      { source: 'registry', freshness: 'current', result: reachable ? 'verified' : 'failed',
        observedAt: new Date().toISOString(), reference: 'Registry storage endpoint' },
      { source: 'registry', freshness: 'current', result: 'pending', reference: 'Pinned image pull' },
    ] };
}
