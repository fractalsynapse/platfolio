import { createHash } from 'node:crypto';
import { stringify } from 'yaml';
import type { components } from '@platfolio/api-contract/product-types';
import { approvedInstallBundle, buildPlan, inspectComposeSource, marketplaceBundleManifest, parseCompose,
  parseComposeYaml, portableInstallRecipe } from '@platfolio/manifest';
import { GithubComposePathSchema, GithubComposeSourceSchema, GithubTagNameSchema } from '../../contracts/src/github-connection.ts';
import { githubTagCommit } from '../../contracts/src/github-tags.ts';
import { publicArtifactRepository } from '../../contracts/src/marketplace-publication.ts';

type Model = components['schemas'];
type Selection = Model['TaggedComposeSelection'];
type Listing = Pick<Model['ListingWrite'], 'slug' | 'summary' | 'title' | 'kind'>;
const sha = /^[a-f0-9]{40}$/;
const maxComposeBytes = 131072;
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};

function githubRepository(repository: string, request: typeof fetch) {
  if (!GithubComposeSourceSchema.shape.repository.safeParse(repository).success) return;
  const base = new URL('https://api.github.com/repos/' + repository);
  const api = (path: string) => request(base.href + path, {
    redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'platfolio' },
  });
  return api;
}

async function publicRepository(repository: string, request: typeof fetch) {
  const api = githubRepository(repository, request);
  const response = await api?.('');
  if (!api || !response?.ok) return;
  const data = object(await response.json());
  const canonical = GithubComposeSourceSchema.shape.repository.safeParse(data.full_name);
  if (!canonical.success || canonical.data.toLowerCase() !== repository.toLowerCase() ||
      typeof data.id !== 'number' || !Number.isSafeInteger(data.id) || data.id < 1 ||
      data.private !== false || data.visibility !== 'public') return;
  return { api, repository: canonical.data, repositoryId: data.id };
}

export async function listPublicPlatformTags(repository: string, page: number, limit: number, request = fetch) {
  const source = await publicRepository(repository, request);
  if (!source) return;
  const query = new URLSearchParams({ per_page: String(limit), page: String(page) });
  const response = await source.api('/tags?' + query);
  if (!response.ok) return;
  const data: unknown = await response.json();
  if (!Array.isArray(data) || data.length > limit) return;
  const items = data.map(item => GithubTagNameSchema.safeParse(object(item).name))
    .flatMap(tag => tag.success && tag.data.length <= 80 ? [tag.data] : []);
  return { items, hasNext: page < 1000 && (response.headers.get('link') ?? '').includes('rel="next"') };
}

async function readComposeBlob(api: NonNullable<ReturnType<typeof githubRepository>>, commit: string, path: string) {
  const response = await api('/git/commits/' + commit);
  if (!response.ok) return;
  const definition = object(await response.json());
  if (definition.sha !== commit) return;
  let tree = object(definition.tree).sha;
  const segments = path.split('/');
  for (const [index, segment] of segments.entries()) {
    if (typeof tree !== 'string' || !sha.test(tree)) return;
    const reply = await api('/git/trees/' + tree);
    if (!reply.ok) return;
    const listing = object(await reply.json());
    if (listing.sha !== tree || !Array.isArray(listing.tree) || listing.truncated) return;
    const entry = listing.tree.map(object).find(file => file.path === segment);
    if (!entry) return;
    const leaf = index === segments.length - 1;
    if (!leaf) {
      if (entry.type !== 'tree' || entry.mode !== '040000') return;
      tree = entry.sha;
      continue;
    }
    if (entry.type !== 'blob' || !['100644', '100755'].includes(String(entry.mode)) ||
        typeof entry.sha !== 'string' || !sha.test(entry.sha) || typeof entry.size !== 'number' ||
        entry.size < 1 || entry.size > maxComposeBytes) return;
    const blob = await api('/git/blobs/' + entry.sha);
    if (!blob.ok) return;
    const content = object(await blob.json());
    if (content.encoding !== 'base64' || content.sha !== entry.sha || content.size !== entry.size ||
        typeof content.content !== 'string' || content.content.length > 2 * maxComposeBytes) return;
    const bytes = Buffer.from(content.content, 'base64');
    if (bytes.length !== entry.size ||
        createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex') !== entry.sha) return;
    return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes),
      digest: 'sha256:' + createHash('sha256').update(bytes).digest('hex') };
  }
}

export async function prepareTaggedPlatformRelease(selection: Selection, listing: Listing, request = fetch) {
  const { repository, tag, composePath } = selection;
  if (!GithubTagNameSchema.safeParse(tag).success || !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,79}$/.test(tag) ||
      !GithubComposePathSchema.safeParse(composePath).success || composePath.split('/').length > 8 ||
      listing.kind === 'starter_template') throw new Error('Choose a public GitHub release tag and Compose file.');
  const source = await publicRepository(repository, request);
  const commit = source && await githubTagCommit(tag, source.api);
  const compose = source && commit && await readComposeBlob(source.api, commit, composePath);
  if (!source || !commit || !compose) throw new Error('GitHub could not verify this tagged Compose file.');
  const inspection = inspectComposeSource(compose.text);
  if (inspection.issues.length || !inspection.services.length || inspection.services.length > 64 ||
      inspection.services.some(({ image, source }) => source !== 'image' || !image?.includes('@sha256:'))) {
    throw new Error('Use a supported Compose recipe with an immutable public image for every service.');
  }
  const definition = object(parseComposeYaml(compose.text));
  const platform = object(definition['x-platfolio']);
  const meta = { name: listing.slug, title: listing.title, summary: listing.summary, version: tag };
  const rendered = stringify({ ...definition, 'x-platfolio': { ...platform, metadata: { ...meta, mode: 'hosted',
    kind: Object.values(object(definition.services)).some(service => object(object(service)['x-platfolio']).public === true) ? 'web' : 'worker' } } });
  const { manifest, issues } = parseCompose(rendered, { publishedRecipe: true });
  if (!manifest || issues.length) throw new Error('The tagged Compose recipe does not satisfy the Platforms installer.');
  const placement = buildPlan(manifest, { instanceId: 'publication-review', teamId: 'publication-review',
    environment: 'production', domains: 'generated-public' }).environments[0]!;
  const images: Model['ReleaseImage'][] = placement.services.map(({ name, image, digest }) =>
    ({ service: name, repository: image, digest, delivery: 'public_upstream' }));
  if (images.length !== inspection.services.length ||
      images.some(({ repository: ref }) => !publicArtifactRepository.test(ref))) {
    throw new Error('Use a portable production recipe with public registry addresses and exact digests.');
  }
  const recipe = portableInstallRecipe(rendered, placement, images, meta);
  const refs = [...new Set(images.map(({ repository, digest }) => repository + '@' + digest))];
  const bundle = approvedInstallBundle(recipe, images, 'free');
  const variant = listing.kind === 'shared_service' ? 'shared-service' : 'hosted-application';
  marketplaceBundleManifest(bundle, refs, variant, tag, true);
  const taggedCompose: Model['TaggedComposePin'] = { repository: source.repository, repositoryId: source.repositoryId, tag,
    commit, compose: { path: composePath, digest: compose.digest } };
  return { taggedCompose, recipe, refs, bundle, images, variant } as const;
}

export async function readTaggedPublicationWorkflow(pin: Model['TaggedComposePin'], workflow: string, request = fetch) {
  if (!/^\.github\/workflows\/[A-Za-z0-9_.-]+\.ya?ml$/.test(workflow)) return;
  const source = await publicRepository(pin.repository, request);
  if (source?.repositoryId === pin.repositoryId) return (await readComposeBlob(source.api, pin.commit, workflow))?.digest;
}
