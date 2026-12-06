import { Resolver } from 'node:dns/promises';
import { request as https } from 'node:https';
import { BlockList } from 'node:net';
import { Readable } from 'node:stream';
import { RegistryUpstreamCredentialSchema, type RegistryUpstream, type RegistryUpstreamAttach } from '../packages/contracts/src/spoke-registry-key.ts';
import type { customerOpenBao } from './customer-openbao.ts';
import { verifyCustomerCopy } from './customer-marketplace-retention.ts';

const blocked = new BlockList();
for (const [address, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) blocked.addSubnet(address, bits);

type RegistryGrant = RegistryUpstream & { username: string; password: string };
type Stored = { images: RegistryGrant[] };
const describe = ({ origin, repository, digest, verifiedAt, providerVerifiedAt }: RegistryGrant): RegistryUpstream =>
  ({ origin, repository, digest, verifiedAt, ...(providerVerifiedAt ? { providerVerifiedAt } : {}) });

function matches({ origin, repository, digest }: RegistryUpstream, image: string) {
  const suffix = '@' + digest;
  // OCI clients pull the digest even when the reviewed reference includes a display tag.
  return image.endsWith(suffix) && image.slice(0, -suffix.length).replace(/:[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/, '') ===
    `${new URL(origin).host}/${repository}`;
}

/** Resolve on each verification and bind TLS connections to the addresses that passed the public-egress policy. */
export function upstreamRegistryRequest(): typeof fetch {
  const resolver = new Resolver({ timeout: 3500, tries: 1 });
  const origins = new Map<string, Promise<string>>();
  async function address(host: string) {
    const results = await resolver.resolve4(host);
    if (!results.length || results.some((ip) => blocked.check(ip))) throw new Error('Use a public HTTPS registry');
    return results[0]!;
  }
  return async (input, init) => {
    if (typeof input !== 'string') throw new Error('Use a verified registry URL');
    const url = new URL(input);
    const method = init?.method ?? 'GET';
    if (url.protocol !== 'https:' || url.username || url.password || url.hash || !['GET', 'HEAD'].includes(method)) {
      throw new Error('Use a read-only HTTPS registry request');
    }
    if (!origins.has(url.hostname)) origins.set(url.hostname, address(url.hostname));
    const ip = await origins.get(url.hostname)!;
    return new Promise<Response>((resolve, reject) => {
      const outgoing = https(url, { method, agent: false, family: 4, signal: init?.signal ?? undefined,
        headers: Object.fromEntries(new Headers(init?.headers)), lookup: (_name, _opts, done) => done(null, ip, 4) }, (response) => {
        const status = response.statusCode ?? 502;
        const headers = new Headers();
        for (const [name, value] of Object.entries(response.headers)) {
          if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
        }
        const empty = method === 'HEAD' || [204, 205, 304].includes(status);
        if (empty) response.resume();
        resolve(new Response(empty ? null : Readable.toWeb(response) as ReadableStream<Uint8Array>, { status, headers }));
      });
      outgoing.once('error', reject);
      outgoing.end();
    });
  };
}

function registryPull(target: Omit<RegistryGrant, 'verifiedAt'>, request: typeof fetch): typeof fetch {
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

export function customerRegistryUpstream(vault: ReturnType<typeof customerOpenBao>['registry'], request = upstreamRegistryRequest) {
  async function verify(target: Omit<RegistryGrant, 'verifiedAt'>) {
    const { origin, repository, digest } = target;
    await verifyCustomerCopy({ origin }, { repo: repository, digest, tag: '' }, AbortSignal.timeout(120_000), registryPull(target, request()));
  }
  return {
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
