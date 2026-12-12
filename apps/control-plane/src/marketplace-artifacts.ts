import { createHmac, timingSafeEqual } from 'node:crypto';
import { approvedArtifactNamespacePattern } from '../../../packages/contracts/src/marketplace-publication.ts';
import type { MarketplaceArtifactGrant } from '@platfolio/contracts';
import { artifactDigestPattern as digestPattern, artifactManifestAccept as accept, inspectArtifactManifest,
  maxArtifactGraphBytes, readArtifactManifestBytes, type ArtifactManifestPin } from './artifact-manifest.ts';

const namespacePattern = /^releases\/[a-z0-9-]{1,100}\/(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/;
const servicePattern = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;
const grantLifetime = 15 * 60 * 1000;

export interface ArtifactConfig {
  origin: string;
  backend: string;
  key: string;
  r2?: { origin: string; bucket: string };
}

export function artifactR2Config(env: NodeJS.ProcessEnv): ArtifactConfig['r2'] {
  const origin = env.PLATFOLIO_ARTIFACT_R2_ORIGIN;
  const bucket = env.PLATFOLIO_ARTIFACT_R2_BUCKET;
  if (!origin && !bucket) return;
  if (!origin || !validR2Origin(origin) || !bucket || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) {
    throw new Error('Configure the artifact R2 S3 endpoint and private bucket together.');
  }
  return { origin, bucket };
}

function validR2Origin(origin: string) {
  return /^https:\/\/[a-f0-9]{32}(?:\.(?:eu|fedramp))?\.r2\.cloudflarestorage\.com$/.test(origin);
}

/** Accept only a signed R2 read for the same digest. Never forward registry authorization to storage. */
export function artifactBlobRedirect(location: string | null, digest: string, r2?: NonNullable<ArtifactConfig['r2']>): URL | undefined {
  if (!location || !digestPattern.test(digest)) return;
  let url: URL;
  try { url = new URL(location); } catch { return; }
  const hex = digest.slice(7);
  const path = `/docker/registry/v2/blobs/sha256/${hex.slice(0, 2)}/${hex}/data`;
  if (!validR2Origin(url.origin) || url.username || url.password || url.hash ||
      (r2 ? url.origin !== r2.origin || url.pathname !== '/' + r2.bucket + path
        : !url.pathname.endsWith(path)) ||
      url.searchParams.get('X-Amz-Algorithm') !== 'AWS4-HMAC-SHA256' ||
      !/^[a-f0-9]{64}$/.test(url.searchParams.get('X-Amz-Signature') ?? '')) return;
  return url;
}

export async function requestArtifactBlob(origin: string, image: ArtifactImage, digest: string,
  init: RequestInit, request = fetch) {
  const response = await request(`${origin}/v2/${image.repo}/blobs/${digest}`, { ...init, redirect: 'manual' });
  if (response.status !== 307) return response;
  const target = artifactBlobRedirect(response.headers.get('location'), digest);
  await response.body?.cancel();
  if (!target) throw new Error('The registry returned an unsupported blob download location');
  return request(target.href, { method: init.method ?? 'GET', signal: init.signal ?? null, redirect: 'error' });
}

export function artifactConfigFromEnv(env: NodeJS.ProcessEnv): ArtifactConfig | undefined {
  const origin = env.PLATFOLIO_ARTIFACT_ORIGIN;
  const backend = env.PLATFOLIO_ARTIFACT_BACKEND;
  const key = env.PLATFOLIO_ARTIFACT_KEY;
  if (!origin && !backend && !key) return;
  if (!origin || !backend || !key || key.length < 32) throw new Error('Configure the artifact registry origin, backend and its signing key together.');
  const external = new URL(origin);
  const internal = new URL(backend);
  if (external.origin !== origin || internal.origin !== backend ||
      (external.protocol !== 'https:' && !(external.protocol === 'http:' && external.hostname === '127.0.0.1')) ||
      !['https:', 'http:'].includes(internal.protocol) || external.origin === internal.origin) {
    throw new Error('Use distinct origins for the marketplace registry and its private backend.');
  }
  const r2 = artifactR2Config(env);
  return { origin, backend, key, ...(r2 ? { r2 } : {}) };
}

export function artifactNamespace(platformId: string, version: string): string {
  const namespace = `releases/${platformId}/${version}`;
  if (!namespacePattern.test(namespace)) throw new Error('Invalid release namespace');
  return namespace;
}

export interface ArtifactImage {
  repo: string;
  tag: string;
  digest: string;
}
type ArtifactAccess = { namespace: string; expires: number } &
  ({ operation: 'push' } | { operation: 'pull'; images: ArtifactImage[] });
type ApprovedArtifactAccess = { operation: 'approved-pull'; namespace: string; expires: number; pins: [string, string][] };

export function artifactImages(config: Pick<ArtifactConfig, 'origin'>, namespace: string, references: readonly string[]): ArtifactImage[] {
  const prefix = `${new URL(config.origin).host}/${namespace}/`;
  const repositories = new Set<string>();
  return references.map((reference) => {
    if (!reference.startsWith(prefix)) throw new Error('Use an image in this release namespace');
    const [name, digest] = reference.slice(prefix.length).split('@');
    const [service, tag] = name?.split(':') ?? [];
    if (!service || !servicePattern.test(service) || !tag || !/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/.test(tag) ||
        !digest || !digestPattern.test(digest) || reference !== `${prefix}${service}:${tag}@${digest}` || repositories.has(service)) {
      throw new Error('Supply one tagged and digest-pinned image per image repository');
    }
    repositories.add(service);
    return { repo: namespace + '/' + service, tag, digest };
  });
}

export function issueArtifactGrant(config: ArtifactConfig, namespace: string, images?: ArtifactImage[], now = Date.now()): MarketplaceArtifactGrant {
  const expires = now + grantLifetime;
  const access: ArtifactAccess = images ? { operation: 'pull', namespace, images, expires } : { operation: 'push', namespace, expires };
  // Store the shared namespace once so an approved multi-service release fits Docker's Basic header.
  const compact: ApprovedArtifactAccess | undefined = images && approvedArtifactNamespacePattern.test(namespace) ? {
    operation: 'approved-pull', namespace, expires, pins: images.map(({ repo, digest }) => [
      repo.slice(namespace.length + 1), Buffer.from(digest.slice(7), 'hex').toString('base64url'),
    ]),
  } : undefined;
  const payload = Buffer.from(JSON.stringify(compact ?? access)).toString('base64url');
  const signature = createHmac('sha256', config.key).update(payload).digest('base64url');
  return { registry: config.origin, namespace, username: 'platfolio', password: payload + '.' + signature, expiresAt: new Date(expires).toISOString() };
}

export function verifyArtifactGrant(config: ArtifactConfig, authorization: string | undefined, now = Date.now()): ArtifactAccess | undefined {
  if (!authorization?.startsWith('Basic ') || authorization.length > 16384) return;
  const raw = Buffer.from(authorization.slice(6), 'base64').toString('utf8');
  const match = /^platfolio:([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/.exec(raw);
  if (!match) return;
  const payload = match[1]!;
  const signature = createHmac('sha256', config.key).update(payload).digest('base64url');
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(match[2]!))) return;
  const access = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as ArtifactAccess | ApprovedArtifactAccess;
  if (access.expires <= now) return;
  if (access.operation === 'approved-pull') {
    const { namespace, expires, pins } = access;
    if (!approvedArtifactNamespacePattern.test(namespace) || pins.length === 0 || pins.length > 64 ||
        pins.some(([service, digest]) => !servicePattern.test(service) || !/^[A-Za-z0-9_-]{43}$/.test(digest))) return;
    return { operation: 'pull', namespace, expires, images: pins.map(([service, encoded]) => ({
      repo: namespace + '/' + service, tag: 'release', digest: 'sha256:' + Buffer.from(encoded, 'base64url').toString('hex'),
    })) };
  }
  if (namespacePattern.test(access.namespace)) return access;
}

export function registryAuthorization(grant: Pick<MarketplaceArtifactGrant, 'username' | 'password'>): string {
  return 'Basic ' + Buffer.from(`${grant.username}:${grant.password}`).toString('base64');
}

export async function loadArtifactManifestGraph(origin: string, image: ArtifactImage, request = fetch, headers?: Headers,
  signal = AbortSignal.timeout(25_000)) {
  const entries = new Map<string, { bytes: Buffer; type: string; children: string[] }>();
  const wire = new Headers(headers);
  wire.set('accept', accept);
  const options = { headers: wire, redirect: 'error', signal } as const;
  const pending: ArtifactManifestPin[] = [{ digest: image.digest }];
  const blobSizes = new Map<string, number>();
  let manifestBytes = 0;
  while (pending.length) {
    const item = pending.pop()!;
    const seen = entries.get(item.digest);
    if (seen) {
      if (item.size !== undefined && seen.bytes.length !== item.size) throw new Error('OCI manifest sizes disagree');
      continue;
    }
    if (entries.size >= 160) throw new Error('Too many nested OCI manifests');
    const response = await request(`${origin}/v2/${image.repo}/manifests/${item.digest}`, options);
    const bytes = await readArtifactManifestBytes(response, maxArtifactGraphBytes - manifestBytes);
    manifestBytes += bytes.length;
    const type = response.headers.get('content-type')?.split(';')[0]?.trim() ?? '';
    // For normal distribution reads, the transport media type selects the parser.
    const graph = inspectArtifactManifest(bytes, { digest: item.digest, ...(item.size === undefined ? {} : { size: item.size }) }, type);
    pending.push(...graph.manifests);
    const children = graph.manifests.map(({ digest }) => digest);
    for (const entry of graph.blobs) {
      const previous = blobSizes.get(entry.digest);
      if (previous !== undefined && previous !== entry.size) throw new Error('OCI blob sizes disagree');
      blobSizes.set(entry.digest, entry.size);
    }
    if (pending.length > 320 || blobSizes.size > 2048) throw new Error('The OCI image exceeds release graph limits');
    entries.set(item.digest, { bytes, type, children });
  }
  return { manifests: entries, blobs: blobSizes };
}

export async function loadArtifactGraph(origin: string, image: ArtifactImage, request = fetch, headers?: Headers) {
  const signal = AbortSignal.timeout(25_000);
  const graph = await loadArtifactManifestGraph(origin, image, request, headers, signal);
  const wire = new Headers(headers);
  wire.set('accept', accept);
  const blobs = [...graph.blobs];
  const parallel = 8;
  for (let start = 0; start < blobs.length; start += parallel) {
    await Promise.all(blobs.slice(start, start + parallel).map(async ([digest, size]) => {
      const response = await requestArtifactBlob(origin, image, digest, {
        headers: wire, method: 'HEAD', signal,
      }, request);
      const complete = response.ok && response.headers.get('content-length') === String(size);
      await response.body?.cancel();
      if (!complete) throw new Error('An OCI image blob is missing or incomplete');
    }));
  }
  return graph;
}

export async function readArtifactGraph(origin: string, image: ArtifactImage, request = fetch, headers?: Headers) {
  const graph = await loadArtifactGraph(origin, image, request, headers);
  return { manifests: new Set(graph.manifests.keys()), blobs: new Set(graph.blobs.keys()) };
}
