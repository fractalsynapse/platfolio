import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { InvalidCursor, scopedCursor, validateAgainst, validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { KernelContext } from '@platfolio/kernel';
import type {
  KnowledgeGrant, KnowledgeMarketplaceBinding, KnowledgePublicationInput, KnowledgeReceipt, StoredKnowledgeRelease,
} from '../../../packages/contracts/src/knowledge-marketplace.ts';
import { knowledgeMarketplaceCapability, treeSeedIntegrationPackage } from '../../../packages/contracts/src/runtime-integration.ts';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import { bindProtectedOperation, type OperatorInput } from './protected-operation.ts';
import { describeProblem, productProblem } from './product-problem.ts';
import { declaredParameters, operationPath, validateParameters, type Groups } from './public-operations.ts';
import { retryKnowledgeStorage, type KnowledgeStorage } from './knowledge-storage.ts';

const maxXml = 8 * 1024 * 1024;
const maxIntent = 512 * 1024;
const workspace = { kind: 'workspace' } as const;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const noStore = { 'Cache-Control': 'no-store' };
const empty = () => new Response(null, { status: 204, headers: noStore });

function publicRelease({ id, listingId, publishedAt, descriptor }: StoredKnowledgeRelease) {
  return { id, listingId, publishedAt, descriptor };
}
function publicListing({ id, listingId, teamId, title, summary }: StoredKnowledgeRelease) {
  return { id: listingId, publisherTeamId: teamId, title, summary, currentReleaseId: id };
}

function window(query: Groups['query'], scope: unknown) {
  const pageCursor = scopedCursor(scope);
  const after = typeof query.cursor === 'string' ? pageCursor.decode(query.cursor) : undefined;
  const limit = typeof query.limit === 'number' ? query.limit : 30;
  return { after, limit, pageCursor };
}

function page<Row, Item>(rows: Row[], limit: number, cursor: (row: Row) => string, item: (row: Row) => Item) {
  const visible = rows.slice(0, limit);
  return { items: visible.map(item), ...(rows.length > limit ? { nextCursor: cursor(visible.at(-1)!) } : {}) };
}

function validOrigin(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.href === url.origin + '/' ? url.origin : undefined;
  } catch {
    return undefined;
  }
}
function matchesOrigin(value: string, origin: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === origin && !url.username && !url.password;
  } catch {
    return false;
  }
}

class BodySizeError extends Error {}
async function readBody(request: Request, limit: number) {
  if (Number(request.headers.get('content-length')) > limit) throw new BodySizeError();
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) return Buffer.concat(chunks, size);
      size += next.value.byteLength;
      if (size > limit) {
        await reader.cancel().catch(() => {});
        throw new BodySizeError();
      }
      chunks.push(next.value);
    }
  } finally {
    reader.releaseLock();
  }
}

export function bindKnowledgeMarketplace(contract: ProductContract, context: KernelContext,
  runtime: ReturnType<typeof runtimeIntegrations>, storage: KnowledgeStorage) {
  const catalog = context.store.knowledgeMarketplace;
  const use = <T>(invoke: (binding: KnowledgeMarketplaceBinding) => Promise<T>) =>
    runtime.use(workspace, treeSeedIntegrationPackage, 'api', knowledgeMarketplaceCapability, async binding => {
      const typed = binding as KnowledgeMarketplaceBinding;
      if (typeof typed.project !== 'function') throw new Error('Knowledge integration has no collection projection');
      return invoke(typed);
    });

  const publicOperations = {
    searchKnowledge: ({ query }: Groups) => use(async () => {
      const q = String(query.q);
      const pinned = typeof query.releaseId === 'string' ? query.releaseId : undefined;
      const { after, limit, pageCursor } = window(query, ['knowledge-search', q, pinned]);
      const [previousListing, previousRelease, previousIndex, extra] = after?.split(':') ?? [];
      if (after && (!previousListing || !previousRelease || !previousIndex || !/^\d{1,3}$/.test(previousIndex) || extra !== undefined)) {
        throw new InvalidCursor();
      }

      const hits: { listingId: string; releaseId: string; edition: StoredKnowledgeRelease['descriptor']['editions'][number]; snippet: string; index: number }[] = [];
      const first = pinned
        ? await catalog.release(pinned)
        : previousListing ? await catalog.listing(previousListing) : undefined;
      if (pinned && !first) return;
      if (first && after && pinned && (first.listingId !== previousListing || first.id !== previousRelease)) throw new InvalidCursor();

      async function search(row: StoredKnowledgeRelease) {
        const matches = await storage.search(row, q);
        const stillAvailable = pinned ? await catalog.release(row.id, row.listingId) : await catalog.listing(row.listingId);
        if (stillAvailable?.id !== row.id) return;
        const start = row.id === previousRelease ? Number(previousIndex) + 1 : 0;
        for (const hit of matches) {
          const edition = row.descriptor.editions[hit.index];
          if (!edition || hit.index < start) continue;
          hits.push({ listingId: row.listingId, releaseId: row.id, edition, snippet: hit.snippet, index: hit.index });
          if (hits.length > limit) return;
        }
      }

      if (first && (pinned || previousIndex !== '100')) await search(first);
      let resumeAfter: StoredKnowledgeRelease | undefined;
      if (!pinned && hits.length <= limit) {
        // Keep a request bounded even when many available repositories have no matches.
        const rows = await catalog.listings({ after: previousListing, limit: 21 });
        for (const row of rows.slice(0, 20)) {
          await search(row);
          if (hits.length > limit) break;
          if (rows.length > 20) resumeAfter = row;
        }
      }
      const results = page(hits, limit, hit => pageCursor.encode([hit.listingId, hit.releaseId, hit.index].join(':')),
        ({ index, ...hit }) => hit);
      return !results.nextCursor && resumeAfter
        ? { ...results, nextCursor: pageCursor.encode([resumeAfter.listingId, resumeAfter.id, 100].join(':')) }
        : results;
    }),
    listKnowledge: ({ query }: Groups) => use(async () => {
      const term = typeof query.q === 'string' ? query.q : undefined;
      const { after, limit, pageCursor } = window(query, ['knowledge', term]);
      const rows = await catalog.listings({ after, limit: limit + 1, query: term });
      return page(rows, limit, row => pageCursor.encode(row.listingId), publicListing);
    }),
    getKnowledgeListing: ({ path }: Groups) => use(async () => {
      const row = await catalog.listing(String(path.listingId));
      return row && publicListing(row);
    }),
    listKnowledgeReleases: ({ path, query }: Groups) => use(async () => {
      const id = String(path.listingId);
      if (!await catalog.listing(id)) return;
      const { after, limit, pageCursor } = window(query, ['knowledge-releases', id]);
      const rows = await catalog.releases(id, { after, limit: limit + 1 });
      return page(rows, limit, row => pageCursor.encode(row.id), publicRelease);
    }),
    getKnowledgeRelease: ({ path }: Groups) => use(async () => {
      const row = await catalog.release(String(path.releaseId), String(path.listingId));
      return row && publicRelease(row);
    }),

  };

  const activeOwner = async ({ path, operator }: OperatorInput) => {
    const membership = await context.store.getTeamMember(String(path.teamId), operator.person.id);
    return !membership.ok ? 404 : membership.value.role !== 'owner' ? 403 : 200;
  };
  type OwnerAction = Parameters<typeof bindProtectedOperation>[3];
  const protectedOwner = (name: string, action: OwnerAction) => bindProtectedOperation(contract, context, name,
    async input => await use(() => action(input)) ?? { status: 404 });
  const create = protectedOwner('createKnowledgePublisherGrant', async input => {
    const allowed = await activeOwner(input);
    if (allowed !== 200) return { status: allowed };
    const { sourceInstallationId, sourceOrigin } = input.body as { sourceInstallationId: string; sourceOrigin: string };
    const origin = validOrigin(sourceOrigin);
    if (!origin) return { status: 400, reason: 'Use the HTTPS origin of the publishing TreeSeed hub' };
    const id = randomUUID();
    const credential = 'kp_' + randomBytes(32).toString('base64url');
    const granted = await catalog.grant({ id, teamId: String(input.path.teamId), sourceInstallationId, sourceOrigin: origin },
      digest(credential), input.headers.get('Idempotency-Key')!);
    return granted ? { status: 201, body: { id, credential } } : { status: 409 };
  });
  const revoke = protectedOwner('revokeKnowledgePublisherGrant', async input => {
    const allowed = await activeOwner(input);
    if (allowed !== 200) return { status: allowed };
    return { status: await catalog.revoke(String(input.path.teamId), String(input.path.grantId)) ? 204 : 404 };
  });
  const ownerWithdraw = protectedOwner('withdrawKnowledgeReleaseAsPublisher', async input => {
    const allowed = await activeOwner(input);
    if (allowed !== 200) return { status: allowed };
    return { status: await catalog.withdraw(String(input.path.teamId), String(input.path.releaseId)) ? 204 : 404 };
  });

  function route(name: string, run: (request: Request, input: Groups) => Promise<Response>) {
    const operation = contract.operations.get(name);
    if (!operation || operation.contributionOwner !== treeSeedIntegrationPackage) throw new Error('Unapproved Knowledge operation ' + name);
    const parameters = declaredParameters(contract.api, operation);
    return {
      method: operation.method, path: operationPath(contract.base, operation),
      async request(request: Request, raw: Groups) {
        const target = validateParameters(contract.api, parameters.filter(parameter => parameter.in !== 'header'), raw);
        if (!target.valid) return productProblem(400, 'Check the ' + target.name + ' parameter');
        for (const header of parameters.filter(parameter => parameter.in === 'header')) {
          const value = request.headers.get(header.name);
          if (value === null && !header.required) continue;
          if (!validateAgainst(contract.api, header.schema, value).ok) return productProblem(400, 'Check the ' + header.name + ' header');
        }
        try {
          return await use(() => run(request, target.input)) ?? productProblem(404);
        } catch (error) {
          if (error instanceof BodySizeError) {
            return name === 'uploadKnowledgePublication' ? Response.json({
              ...describeProblem(400, 'The XML exceeds the 8 MiB upload limit'), status: 413,
            }, { status: 413, headers: { ...noStore, 'Content-Type': 'application/problem+json' } }) : productProblem(400);
          }
          return productProblem(503);
        }
      },
    };
  }
  function publisher(name: string, run: (request: Request, input: Groups, grant: KnowledgeGrant) => Promise<Response>) {
    return route(name, async (request, input) => {
      const credential = /^Bearer (kp_[A-Za-z0-9_-]{43})$/i.exec(request.headers.get('authorization') ?? '')?.[1];
      const grant = credential && await catalog.authorize(String(input.path.teamId), digest(credential));
      return grant ? run(request, input, grant) : productProblem(401, 'A current Knowledge publisher grant is required');
    });
  }
  function reply(name: string, status: 200 | 201 | 202, row: KnowledgeReceipt) {
    const { failure, ...saved } = row;
    const body = { ...saved, ...(failure ? { problem: describeProblem(422, failure) } : {}) };
    return validateResponse(contract.api, name, status, body).ok
      ? Response.json(body, { status, headers: noStore }) : productProblem(503);
  }

  const begin = publisher('beginKnowledgePublication', async (request, _input, grant) => {
    const bytes = await readBody(request, maxIntent);
    let body: unknown;
    try { body = JSON.parse(bytes.toString('utf8')); } catch { return productProblem(400); }
    if (!validateRequestBody(contract.api, 'beginKnowledgePublication', body).ok) return productProblem(400);
    const input = body as KnowledgePublicationInput;
    const { descriptor } = input;
    if (descriptor.sourceInstallationId !== grant.sourceInstallationId ||
        !matchesOrigin(descriptor.citation, grant.sourceOrigin) ||
        !descriptor.editions.every(edition => matchesOrigin(edition.citation, grant.sourceOrigin))) {
      return productProblem(403, 'The release and edition citations must belong to the approved TreeSeed installation');
    }
    const row = await catalog.begin(grant, input, request.headers.get('Idempotency-Key')!);
    return row === 'conflict' ? productProblem(409) : row ? reply('beginKnowledgePublication', 201, row) : productProblem(401);
  });
  const read = publisher('getKnowledgePublication', async (_request, { path }, grant) => {
    const row = await catalog.receipt(grant, String(path.publicationId));
    return row ? reply('getKnowledgePublication', 200, row) : productProblem(404);
  });
  const upload = publisher('uploadKnowledgePublication', async (request, { path }, grant) => {
    if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/xml') return productProblem(400);
    const xml = await readBody(request, maxXml);
    const row = await catalog.upload(grant, String(path.publicationId), xml);
    return row === 'invalid' ? productProblem(422, 'The uploaded XML does not match the reviewed checksum and length')
      : row ? reply('uploadKnowledgePublication', 202, row) : productProblem(404);
  });
  const withdraw = publisher('withdrawKnowledgeRelease', async (_request, { path }, grant) =>
    await catalog.withdraw(grant.teamId, String(path.releaseId), grant) ? empty() : productProblem(404));
  const download = route('downloadKnowledgeRelease', async (_request, { path }) => {
    const row = await catalog.release(String(path.releaseId), String(path.listingId));
    if (!row) return productProblem(404);
    const bytes = await storage.read(row);
    if (!await catalog.release(row.id, row.listingId)) return productProblem(404);
    return new Response(Uint8Array.from(bytes), { headers: {
      ...noStore, 'Content-Type': 'application/xml', 'Content-Length': String(bytes.byteLength),
      'Content-Disposition': 'attachment; filename="collection.xml"', 'X-Content-Type-Options': 'nosniff',
    } });
  });

  async function verify() {
    await use(async binding => {
      const work = await catalog.claim();
      if (!work) return;
      try {
        const projected = await binding.project(work.input, work.xml);
        const outcome = projected.ok ? await storage.stage(work, projected.editions) : { failure: projected.reason };
        await catalog.complete(work, outcome);
      } catch (error) {
        await catalog.complete(work, retryKnowledgeStorage(error) ? 'retry' : { failure: 'TreeDX rejected this release payload' });
      }
    });
  }

  let running: Promise<void> | undefined;
  const timer = setInterval(() => {
    if (!running) running = verify().catch(() => context.logger.warn('Could not verify a Knowledge publication.')).finally(() => { running = undefined; });
  }, 1_000);
  timer.unref();
  return {
    publicOperations, routes: [create, revoke, ownerWithdraw, begin, read, upload, withdraw, download],
    async close() {
      clearInterval(timer);
      await running;
    },
  };
}
