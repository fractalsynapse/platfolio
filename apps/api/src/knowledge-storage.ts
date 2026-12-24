import { createHash } from 'node:crypto';
import { TreeDxApiError, TreeDxClient } from '@treeseed/treedx';
import type { KnowledgeLocation, KnowledgeVerification, StoredKnowledgeRelease } from '../../../packages/contracts/src/knowledge-marketplace.ts';

const xmlPath = 'collection.xml';
const manifestPath = 'release.json';
const indexedPaths = ['editions/*.md'];
const checksum = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
const exactRef = (commit: string) => 'refs/treedx/commits/' + commit;

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid TreeDX response');
  return value as Record<string, unknown>;
}

async function checkedBlob(client: TreeDxClient, location: KnowledgeLocation, path: string) {
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(location.commitSha)) throw new Error('Invalid TreeDX commit');
  const result = object(await client.blobs.read(location.repositoryId, { ref: exactRef(location.commitSha), path, encoding: 'base64' }));
  const blob = object(result.blob);
  if (blob.path !== path || blob.encoding !== 'base64' || typeof blob.contentBase64 !== 'string') throw new Error('Invalid TreeDX blob');
  const bytes = Buffer.from(blob.contentBase64, 'base64');
  if (bytes.byteLength !== blob.byteLength || bytes.toString('base64') !== blob.contentBase64) throw new Error('Invalid TreeDX blob encoding');
  return bytes;
}

export interface KnowledgeStorage {
  stage(work: KnowledgeVerification, editions: readonly { editionId: string; markdown: string }[]): Promise<KnowledgeLocation>;
  read(release: StoredKnowledgeRelease): Promise<Buffer>;
  search(release: StoredKnowledgeRelease, query: string): Promise<{ index: number; snippet: string }[]>;
}

export function treeDxKnowledgeStorage(client: TreeDxClient, installationId: string): KnowledgeStorage {
  async function stage(work: KnowledgeVerification, editions: readonly { editionId: string; markdown: string }[]) {
    if (editions.length !== work.input.descriptor.editions.length ||
        !editions.every((row, index) => row.editionId === work.input.descriptor.editions[index]?.editionId)) {
      throw new Error('Invalid edition projection from Knowledge integration');
    }
    const repositoryName = 'knowledge-' + checksum(JSON.stringify([installationId, work.listingId]));
    const repo = object(object(await client.repositories.create({
      repositoryName, source: { type: 'empty' }, placement: { mode: 'local' },
    })).repo);
    const repositoryId = repo.repoId;
    if (typeof repositoryId !== 'string' || repo.repositoryName !== repositoryName || repo.storageKind !== 'managed') {
      throw new Error('Invalid private TreeDX repository');
    }
    const branchName = 'refs/heads/knowledge/' + work.releaseId;
    const files = [
      { path: xmlPath, bytes: work.xml },
      { path: manifestPath, bytes: Buffer.from(JSON.stringify(work.input)) },
      ...editions.map((edition, index) => ({ path: editionPath(index), bytes: Buffer.from(edition.markdown) })),
    ];
    const refs = object(await client.repositories.refs(repositoryId)).refs;
    if (!Array.isArray(refs)) throw new Error('Invalid TreeDX refs');
    const ref = refs.map(object).find(row => row.name === branchName);
    let commitSha = ref?.target;
    if (!ref) {
      let workspaceId: string | undefined;
      try {
        const workspace = object(await client.workspaces.create(repositoryId, {
          baseRef: 'refs/heads/main', branchName, mode: 'writable', allowedPaths: files.map(file => file.path),
        }));
        if (typeof workspace.workspaceId !== 'string' || workspace.branchName !== branchName) throw new Error('Invalid TreeDX workspace');
        workspaceId = workspace.workspaceId;
        for (const file of files) await client.blobs.upload(workspaceId, file.bytes, { path: file.path });
        const saved = object(await client.files.commit(workspaceId, { message: 'Retain exact Knowledge release ' + work.releaseId }));
        if (saved.branchName !== branchName) throw new Error('Wrong TreeDX release branch');
        commitSha = saved.commitSha;
      } finally {
        if (workspaceId) await client.workspaces.close(workspaceId).catch(() => {});
      }
    }
    if (typeof commitSha !== 'string') throw new Error('Missing TreeDX release commit');
    const location = { repositoryId, commitSha };
    for (const file of files) {
      if (!(await checkedBlob(client, location, file.path)).equals(file.bytes)) throw new Error('Retained Knowledge bytes differ');
    }
    const reference = exactRef(commitSha);
    await client.searchIndex.refresh(repositoryId, { ref: reference, paths: indexedPaths });
    const index = object(object(await client.searchIndex.status(repositoryId, { ref: reference })).index);
    if (index.ready !== true || index.stale !== false || index.sourceCommit !== commitSha || index.indexedPathCount !== editions.length) {
      throw new Error('The exact Knowledge release search index is unavailable');
    }
    return location;
  }

  function editionPath(index: number) {
    return 'editions/' + String(index + 1).padStart(3, '0') + '.md';
  }

  return {
    stage,
    async read({ descriptor, location }) {
      const bytes = await checkedBlob(client, location, xmlPath);
      if (bytes.length !== descriptor.bytes || checksum(bytes) !== descriptor.sha256) throw new Error('Knowledge release checksum mismatch');
      return bytes;
    },
    async search({ descriptor, location }, query) {
      const { repositoryId, commitSha } = location;
      const ref = exactRef(commitSha);
      const response = object(await client.query.searchFiles(repositoryId, {
        ref, query, paths: indexedPaths, limit: 100, includeFrontmatter: false,
      }));
      if (!Array.isArray(response.results) || response.ref !== ref || response.repoId !== repositoryId) {
        throw new Error('Invalid exact TreeDX search response');
      }
      const eligible = new Map(descriptor.editions.map((_, index) => [editionPath(index), index]));
      const results = new Map<number, string>();
      for (const value of response.results) {
        const row = object(value);
        const index = typeof row.path === 'string' ? eligible.get(row.path) : undefined;
        if (index !== undefined && typeof row.snippet === 'string' && !results.has(index)) results.set(index, row.snippet);
      }
      return [...results].sort(([a], [b]) => a - b).map(([index, snippet]) => ({ index, snippet }));
    },
  };
}

export function configuredKnowledgeStorage(env: NodeJS.ProcessEnv, installationId: string) {
  const origin = env.PLATFOLIO_KNOWLEDGE_TREEDX_ORIGIN?.trim();
  const token = env.PLATFOLIO_KNOWLEDGE_TREEDX_TOKEN?.trim();
  if (!origin && !token) return;
  const url = origin && new URL(origin);
  if (!url || !token || !['http:', 'https:'].includes(url.protocol) || url.href !== url.origin + '/') {
    throw new Error('Set the private Knowledge TreeDX origin and token');
  }
  return treeDxKnowledgeStorage(new TreeDxClient({ baseUrl: url.origin, token }), installationId);
}

export function retryKnowledgeStorage(error: unknown) {
  return !(error instanceof TreeDxApiError) || error.status !== 422;
}
