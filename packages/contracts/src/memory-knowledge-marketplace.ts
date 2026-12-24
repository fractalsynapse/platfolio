import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type {
  KnowledgeCatalog, KnowledgeGrant, KnowledgeLocation, KnowledgePublicationInput, KnowledgeReceipt, StoredKnowledgeRelease,
} from './knowledge-marketplace.ts';

type Listing = { id: string; scope: KnowledgeGrant; collectionId: string };
type Publication = KnowledgeReceipt & {
  input: KnowledgePublicationInput;
  grantId: string;
  xml?: Buffer;
  leaseId?: string;
  readyAt: number;
  publishedAt?: string;
  location?: KnowledgeLocation;
};

const sameSource = (left: KnowledgeGrant, right: KnowledgeGrant) =>
  left.teamId === right.teamId && left.sourceInstallationId === right.sourceInstallationId && left.sourceOrigin === right.sourceOrigin;
const receipt = ({ id, listingId, releaseId, status, failure }: Publication): KnowledgeReceipt =>
  ({ id, listingId, releaseId, status, ...(failure ? { failure } : {}) });

export function memoryKnowledgeMarketplace(now = Date.now): KnowledgeCatalog {
  const grants = new Map<string, { scope: KnowledgeGrant; digest: string; requestKey: string; revoked: boolean }>();
  const listings = new Map<string, Listing>();
  const publications = new Map<string, Publication>();
  const requests = new Map<string, string>();

  function owned(grant: KnowledgeGrant, id: string) {
    const saved = grants.get(grant.id);
    const row = publications.get(id);
    const listing = row && listings.get(row.listingId);
    return saved && !saved.revoked && sameSource(saved.scope, grant) && listing && sameSource(listing.scope, grant) ? row : undefined;
  }

  function exposed(item: Publication): StoredKnowledgeRelease | undefined {
    if (item.status !== 'published' || !item.location || !item.publishedAt) return;
    return {
      id: item.releaseId, listingId: item.listingId, publishedAt: item.publishedAt, location: item.location,
      descriptor: item.input.descriptor, title: item.input.title, summary: item.input.summary,
      teamId: listings.get(item.listingId)!.scope.teamId,
    };
  }

  function current(id: string) {
    const rows = [...publications.values()].filter(row => row.listingId === id).flatMap(row => exposed(row) ?? []);
    return rows.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || b.id.localeCompare(a.id))[0];
  }

  return {
    async grant(grant, digest, requestKey) {
      const exists = [...grants.values()].some(row => row.digest === digest || (row.scope.teamId === grant.teamId &&
        (row.requestKey === requestKey || !row.revoked && row.scope.sourceInstallationId === grant.sourceInstallationId)));
      if (exists || grants.has(grant.id)) return false;
      grants.set(grant.id, { scope: structuredClone(grant), digest, requestKey, revoked: false });
      return true;
    },
    async authorize(teamId, digest) {
      const row = [...grants.values()].find(row => row.scope.teamId === teamId && row.digest === digest && !row.revoked);
      return row && structuredClone(row.scope);
    },
    async revoke(teamId, id) {
      const row = grants.get(id);
      if (row?.scope.teamId !== teamId) return false;
      row.revoked = true;
      return true;
    },
    async begin(grant, input, requestKey) {
      const saved = grants.get(grant.id);
      if (!saved || saved.revoked || !sameSource(saved.scope, grant) || input.descriptor.sourceInstallationId !== grant.sourceInstallationId) return;
      const key = JSON.stringify([grant.id, requestKey]);
      const priorId = requests.get(key);
      if (priorId) {
        const row = publications.get(priorId)!;
        return isDeepStrictEqual(row.input, input) ? receipt(row) : 'conflict';
      }
      let listing = [...listings.values()].find(row => row.scope.teamId === grant.teamId &&
        row.scope.sourceInstallationId === grant.sourceInstallationId && row.collectionId === input.descriptor.sourceCollectionId);
      if (listing && !sameSource(listing.scope, grant)) return 'conflict';
      if (!listing) {
        listing = { id: randomUUID(), scope: structuredClone(grant), collectionId: input.descriptor.sourceCollectionId };
        listings.set(listing.id, listing);
      }
      const existing = [...publications.values()].find(row => row.listingId === listing.id &&
        row.input.descriptor.sourceReleaseId === input.descriptor.sourceReleaseId);
      if (existing) {
        if (!isDeepStrictEqual(existing.input, input)) return 'conflict';
        if (existing.status === 'verifying' || existing.status === 'awaiting_artifact') existing.grantId = grant.id;
        requests.set(key, existing.id);
        return receipt(existing);
      }
      const next: Publication = {
        id: randomUUID(), listingId: listing.id, releaseId: randomUUID(), input: structuredClone(input),
        grantId: grant.id, status: 'awaiting_artifact', readyAt: now(),
      };
      publications.set(next.id, next);
      requests.set(key, next.id);
      return receipt(next);
    },
    async receipt(grant, id) {
      const row = owned(grant, id);
      return row && receipt(row);
    },
    async upload(grant, id, xml) {
      const row = owned(grant, id);
      if (!row) return;
      if (xml.byteLength !== row.input.descriptor.bytes || createHash('sha256').update(xml).digest('hex') !== row.input.descriptor.sha256) return 'invalid';
      if (row.status !== 'awaiting_artifact') return receipt(row);
      row.status = 'verifying';
      row.xml = Buffer.from(xml);
      row.grantId = grant.id;
      row.readyAt = now();
      return receipt(row);
    },
    async claim() {
      const instant = now();
      const row = [...publications.values()].filter(row => row.status === 'verifying' && row.readyAt <= instant && !grants.get(row.grantId)?.revoked)
        .sort((a, b) => a.readyAt - b.readyAt || a.id.localeCompare(b.id))[0];
      if (!row?.xml) return;
      row.leaseId = randomUUID();
      row.readyAt = instant + 300_000;
      return { id: row.id, listingId: row.listingId, releaseId: row.releaseId, input: structuredClone(row.input),
        xml: Buffer.from(row.xml), leaseId: row.leaseId };
    },
    async complete(work, outcome) {
      const row = publications.get(work.id);
      if (!row || row.status !== 'verifying' || row.leaseId !== work.leaseId || grants.get(row.grantId)?.revoked) return false;
      delete row.leaseId;
      if (outcome === 'retry') {
        row.readyAt = now() + 15_000;
        return true;
      }
      delete row.xml;
      if ('failure' in outcome) {
        row.status = 'failed';
        row.failure = outcome.failure;
      } else {
        row.status = 'published';
        row.location = structuredClone(outcome);
        row.publishedAt = new Date(now()).toISOString();
      }
      return true;
    },
    async withdraw(teamId, releaseId, grant) {
      const row = [...publications.values()].find(row => row.releaseId === releaseId);
      if (!row || listings.get(row.listingId)?.scope.teamId !== teamId || (grant && !owned(grant, row.id))) return false;
      row.status = 'withdrawn';
      delete row.xml;
      delete row.leaseId;
      delete row.failure;
      return true;
    },
    async listing(id) {
      const row = current(id);
      return row && structuredClone(row);
    },
    async listings({ after, limit, query }) {
      const term = query?.toLowerCase();
      return [...listings.keys()].sort().filter(id => id > (after ?? '')).flatMap(id => {
        const row = current(id);
        return row && (!term || row.title.toLowerCase().includes(term) || row.summary.toLowerCase().includes(term)) ? [structuredClone(row)] : [];
      }).slice(0, limit);
    },
    async releases(listingId, { after, limit }) {
      return [...publications.values()].filter(row => row.listingId === listingId && row.releaseId > (after ?? ''))
        .sort((a, b) => a.releaseId.localeCompare(b.releaseId)).flatMap(row => {
          const publicRow = exposed(row);
          return publicRow ? [structuredClone(publicRow)] : [];
        }).slice(0, limit);
    },
    async release(releaseId, listingId) {
      const row = [...publications.values()].find(row => row.releaseId === releaseId && (!listingId || row.listingId === listingId));
      const publicRow = row && exposed(row);
      return publicRow && structuredClone(publicRow);
    },
  };
}
