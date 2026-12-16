import { createHash } from 'node:crypto';
import { buildImageName, RegistryRepositorySchema, registryBuildNamespace } from '../../../contracts/src/spoke-registry-key.ts';
import { copyImage, type Registry } from './artifact-transfer.ts';
import { loadArtifactGraph } from './marketplace-artifacts.ts';
import { verifyBuildImages } from '../hosting/customer-build-images.ts';
import { publicHttpsRequest } from '../hosting/public-https.ts';

const mediaTypes = ['application/vnd.oci.image.index.v1+json', 'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json', 'application/vnd.docker.distribution.manifest.v2+json'].join(', ');
export const dockerHubRegistryOrigin = 'https://registry-1.docker.io';
const github = 'https://ghcr.io';
const digestPattern = /^sha256:[a-f0-9]{64}$/;
const tagPattern = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/;
type Pull = { source: Registry; request: typeof fetch };

export function parseSourceImage(reference: string) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._/:@-]{0,510}$/.test(reference)) return;
  const [name, digest, extra] = reference.split('@');
  if (extra !== undefined || digest !== undefined && !digestPattern.test(digest)) return;
  const lastColon = name!.lastIndexOf(':');
  const tagged = lastColon > name!.lastIndexOf('/');
  const tag = tagged ? name!.slice(lastColon + 1) : 'latest';
  if (!tagPattern.test(tag)) return;
  const parts = (tagged ? name!.slice(0, lastColon) : name!).split('/');
  const qualified = parts.length > 1 && (parts[0]!.includes('.') || parts[0]!.includes(':') || parts[0] === 'localhost');
  const host = qualified ? parts.shift()! : 'docker.io';
  const dockerHub = ['docker.io', 'index.docker.io', 'registry-1.docker.io'].includes(host);
  if (dockerHub && parts.length === 1) parts.unshift('library');
  const repo = parts.join('/');
  if (!RegistryRepositorySchema.safeParse(repo).success) return;
  const origin = dockerHub ? dockerHubRegistryOrigin : 'https://' + host;
  return { origin, repo, tag, digest, repository: (dockerHub ? 'docker.io' : host) + '/' + repo };
}
type Image = NonNullable<ReturnType<typeof parseSourceImage>>;

function allowedBlob(host: string, origin: string) {
  return origin === dockerHubRegistryOrigin && (host === 'production.cloudflare.docker.com' || host === 'production.cloudfront.docker.com' ||
    /^[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/.test(host)) ||
    origin === github && ['pkg-containers.githubusercontent.com', 'ghcr.blob.core.windows.net'].includes(host);
}

/** The provider token covers one repository. Redirected blob requests carry no credentials. */
export async function imageRegistryPull(image: Pick<Image, 'origin' | 'repo'>, request = publicHttpsRequest(['GET', 'HEAD']),
  credentials?: { username: string; password: string }): Promise<Pull | undefined> {
  const docker = image.origin === dockerHubRegistryOrigin;
  if (!docker && image.origin !== github) return;
  const auth = new URL(docker ? 'https://auth.docker.io/token' : github + '/token');
  auth.searchParams.set('service', docker ? 'registry.docker.io' : 'ghcr.io');
  auth.searchParams.set('scope', 'repository:' + image.repo + ':pull');
  const headers = credentials ? { authorization: 'Basic ' + Buffer.from(credentials.username + ':' + credentials.password).toString('base64') } : undefined;
  const tokenResponse = await request(auth.href, { ...(headers ? { headers } : {}), redirect: 'error', signal: AbortSignal.timeout(8000) });
  if (!tokenResponse.ok) { await tokenResponse.body?.cancel(); return; }
  const { token } = await tokenResponse.json() as { token?: unknown };
  if (typeof token !== 'string' || !/^[A-Za-z0-9._~+/=-]{1,16384}$/.test(token)) return;
  return { source: { origin: image.origin }, async request(input, init) {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    if (url.origin !== image.origin || !url.pathname.startsWith('/v2/' + image.repo + '/') || !['GET', 'HEAD'].includes(method)) {
      throw new Error('Use the selected registry repository');
    }
    const headers = new Headers(init?.headers);
    headers.set('authorization', 'Bearer ' + token);
    const response = await request(url.href, { ...init, headers, redirect: 'manual' });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    await response.body?.cancel();
    const location = URL.parse(response.headers.get('location') ?? '');
    if (!url.pathname.includes('/blobs/') || location?.protocol !== 'https:' || location.port ||
      location.username || location.password || !allowedBlob(location.hostname, image.origin)) {
      throw new Error('The registry returned an unexpected OCI blob origin');
    }
    return request(location.href, { method, signal: init?.signal ?? null, redirect: 'error' });
  } };
}

async function resolveImage(image: Image, read: typeof fetch) {
  if (image.digest) return image.digest;
  const response = await read(image.origin + '/v2/' + image.repo + '/manifests/' + image.tag, {
    redirect: 'error', headers: { accept: mediaTypes }, signal: AbortSignal.timeout(8000),
  });
  if (!response.ok || !response.body) return;
  const hash = createHash('sha256');
  let size = 0;
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > 4 * 1024 * 1024) return;
    hash.update(chunk);
  }
  const calculated = 'sha256:' + hash.digest('hex');
  return response.headers.get('docker-content-digest') === calculated ? calculated : undefined;
}

export async function retainSourceImage(team: string, app: string, service: string, reference: string,
  backend: Registry, gateway: URL, scopedPull?: (image: Image) => Promise<Pull | undefined>, anonymousPull = imageRegistryPull) {
  const image = parseSourceImage(reference);
  if (!image?.digest) return;
  const pull = await scopedPull?.(image) ?? await anonymousPull(image);
  if (!pull) return;
  const { digest } = image;
  const repository = registryBuildNamespace(team, app) + '/' + service;
  if (!RegistryRepositorySchema.safeParse(repository).success) return;
  const selected = { service, repository, digest };
  await copyImage(pull.source, backend, { repo: image.repo, tag: image.tag, digest },
    { repo: repository, digest, tag: buildImageName({ repository: '', digest }).slice(1) }, pull.request);
  const verified = await verifyBuildImages(team, backend, gateway, { app, artifacts: [selected] });
  return { artifact: verified.artifacts[0]!, verifiedAt: verified.verifiedAt,
    upstream: image.repository + '@' + digest };
}

export async function resolveSourceImage(reference: string, scopedPull?: (image: Image) => Promise<Pull | undefined>,
  anonymousPull = imageRegistryPull) {
  const image = parseSourceImage(reference);
  if (!image) return;
  const pull = await scopedPull?.(image) ?? await anonymousPull(image);
  if (!pull) return;
  const digest = await resolveImage(image, pull.request);
  if (digest) return image.repository + '@' + digest;
}

/** Verify anonymously accessible content without copying it into either registry. */
export async function checkPublicSourceImage(reference: string, anonymousPull = imageRegistryPull) {
  const image = parseSourceImage(reference);
  if (!image?.digest || reference !== image.repository + '@' + image.digest) return false;
  const pull = await anonymousPull(image);
  if (!pull) return false;
  await loadArtifactGraph(pull.source.origin, { repo: image.repo, tag: image.tag, digest: image.digest }, pull.request);
  return true;
}
