import { createHash } from 'node:crypto';
import { GithubComposeSourceSchema, GithubTagNameSchema } from '../packages/contracts/src/github-connection.ts';
import { githubTagCommit } from '../packages/contracts/src/github-tags.ts';
import { RegistryRepositorySchema } from '../packages/contracts/src/spoke-registry-key.ts';

type Source = { repository: string; tag: string; commit: string };
type Assets = { name: string; digest?: string; size: number; browser_download_url: string };
const digest = /^sha256:[a-f0-9]{64}$/;
const downloadHosts = new Set(['release-assets.githubusercontent.com', 'objects.githubusercontent.com']);

async function readReleaseAsset(asset: Assets, repository: string, tag: string, request: typeof fetch) {
  const url = new URL(asset.browser_download_url);
  const expected = '/' + repository + '/releases/download/' + tag.split('/').map(encodeURIComponent).join('/') + '/' + asset.name;
  if (url.origin !== 'https://github.com' || decodeURIComponent(url.pathname) !== decodeURIComponent(expected) ||
    url.username || url.password || url.search || url.hash || asset.size < 1 || asset.size > 65536 || !asset.digest || !digest.test(asset.digest)) return;
  const init = { redirect: 'manual' as const, signal: AbortSignal.timeout(8000) };
  let reply = await request(url.href, init);
  if ([301, 302, 303, 307, 308].includes(reply.status)) {
    await reply.body?.cancel();
    const destination = URL.parse(reply.headers.get('location') ?? '');
    if (!destination || destination.protocol !== 'https:' || destination.port || destination.username ||
      destination.password || !downloadHosts.has(destination.hostname)) return;
    reply = await request(destination.href, { ...init, redirect: 'error' });
  }
  if (!reply.ok || !reply.body) return;
  const bytes: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of reply.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > asset.size) return;
    bytes.push(chunk);
  }
  const content = Buffer.concat(bytes);
  if (size !== asset.size || 'sha256:' + createHash('sha256').update(content).digest('hex') !== asset.digest) return;
  return JSON.parse(content.toString('utf8')) as unknown;
}

async function sameRepository(alias: string, source: Source, id: number, request: typeof fetch) {
  if (alias.toLowerCase() === source.repository.toLowerCase()) return true;
  if (!GithubComposeSourceSchema.shape.repository.safeParse(alias).success) return false;
  const init = { redirect: 'manual' as const, signal: AbortSignal.timeout(5000),
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'platfolio' } };
  const reply = await request('https://api.github.com/repos/' + alias, init);
  if (reply.status === 301) {
    await reply.body?.cancel();
    return reply.headers.get('location') === 'https://api.github.com/repositories/' + id;
  }
  if (!reply.ok) return false;
  const value = await reply.json() as { id?: unknown };
  return value.id === id;
}

type ReleaseImage = { service: string; image: string };

/** Read repo-owned release metadata, then bind its artifact to the checked-out source and named service. */
export async function publishedGithubImage(source: Source, repositoryId: number, service: string,
  singleBuild: boolean, api: (path: string) => Promise<Response>, request: typeof fetch): Promise<ReleaseImage | undefined> {
  if (!GithubTagNameSchema.safeParse(source.tag).success || await githubTagCommit(source.tag, api) !== source.commit) return;
  const tag = source.tag.split('/').map(encodeURIComponent).join('/');
  const response = await api('/releases/tags/' + tag);
  if (!response.ok) return;
  const release = await response.json() as { tag_name?: string; draft?: boolean; assets?: Assets[] };
  if (release.draft !== false || release.tag_name !== source.tag || !Array.isArray(release.assets)) return;
  const asset = release.assets.find(({ name }) => name === 'platfolio-images.json' || name === 'component-release.json');
  if (!asset) return;
  const metadata = await readReleaseAsset(asset, source.repository, source.tag, request) as {
    schemaVersion?: string; applicationVersion?: string; tag?: string; source?: { repository?: string; commit?: string };
    images?: { service?: string; role?: string; repository?: string; digest?: string }[];
    runtime?: { services?: { id?: string; composeService?: string }[] };
  } | undefined;
  if (!metadata || metadata.source?.commit !== source.commit || typeof metadata.source.repository !== 'string' ||
    !await sameRepository(metadata.source.repository, source, repositoryId, request) || !Array.isArray(metadata.images)) return;
  const component = metadata.schemaVersion === 'treeseed.component-release/v1' && asset.name === 'component-release.json';
  if (component ? metadata.applicationVersion !== source.tag : asset.name !== 'platfolio-images.json' || metadata.tag !== source.tag) return;
  const single = component && singleBuild && metadata.runtime?.services?.length === 1 && metadata.images.length === 1
    ? metadata.runtime.services[0] : undefined;
  const matches = metadata.images.filter((image) => image.service === service || component && Boolean(image.role) &&
    (image.role === service || single?.id === image.role && Boolean(single?.composeService)));
  const [image] = matches;
  if (matches.length !== 1 || !image?.repository || !RegistryRepositorySchema.safeParse(image.repository).success ||
    !image.digest || !digest.test(image.digest) || await githubTagCommit(source.tag, api) !== source.commit) return;
  return { service, image: image.repository + '@' + image.digest };
}
