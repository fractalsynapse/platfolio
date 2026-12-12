import { createHash } from 'node:crypto';
import { paginateById } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import { SpokeAcquiredReleaseSchema, type SpokeAcquiredRelease, type SpokeAcquisitionReservation }
  from '../../contracts/src/spoke-acquisition.ts';
import { repositoryAtDigest } from './image-repository.ts';

type Acquire = components['schemas']['Acquire'];
type Scope = { teamId: string; personId: string };
type ReceiptStore = Pick<Store, 'getTeamMember' | 'reserveSpokeAcquisition' | 'saveSpokeAcquisition' |
  'listSpokeAcquisitions' | 'readSpokeAcquisition'>;
export type AcquireThroughWorker = (teamId: string, input: Acquire, requestKey: string) => Promise<
  { ok: true; body: unknown } | { ok: false; status?: number | undefined }>;

function present({ receipt, acquisition: { release } }: SpokeAcquiredRelease, teamId: string) {
  const { pin } = receipt;
  if (pin.kind !== 'release' || !pin.images?.length) return { ...receipt, teamId, version: release.version };
  const approved = new Set(release.images);
  const services = release.bundle?.deployment?.services;
  const images = pin.images.map(({ repository: _repository, ...image }) => {
    const reference = services?.[image.service];
    const repository = reference && approved.has(reference) ? repositoryAtDigest(reference, image.digest) : undefined;
    return { ...image, ...(repository ? { repository } : {}) };
  });
  return { ...receipt, teamId, version: release.version, pin: { ...pin, images } };
}

function receiptPage(items: SpokeAcquiredRelease[], scope: Scope, limit: number, cursor: string | undefined) {
  const receipts = items.map((item) => present(item, scope.teamId))
    .sort((a, b) => b.acquiredAt.localeCompare(a.acquiredAt) || a.id.localeCompare(b.id));
  return paginateById(receipts, limit, cursor, [scope.teamId, scope.personId]);
}

function reserved(result: SpokeAcquisitionReservation, teamId: string) {
  switch (result.status) {
    case 'pending': return;
    case 'saved': {
      const body = present(result.acquired, teamId);
      return { status: 201, body, location: '/api/v2/teams/' + teamId + '/receipts/' + body.id } as const;
    }
    case 'hidden': return { status: 404 } as const;
    case 'forbidden': return { status: 403 } as const;
    case 'conflict': return { status: 409, reason: 'This request key already belongs to a different acquisition.' } as const;
  }
}

export function spokeAcquisitions(store: ReceiptStore, worker: AcquireThroughWorker | undefined,
  readTitle?: (platformId: string) => Promise<string | undefined>) {
  return {
    async list(scope: Scope, limit: number, cursor?: string) {
      if (!(await store.getTeamMember(scope.teamId, scope.personId)).ok) return;
      return receiptPage(await store.listSpokeAcquisitions(scope.teamId), scope, limit, cursor);
    },
    async read(scope: Scope, receiptId: string) {
      if (!(await store.getTeamMember(scope.teamId, scope.personId)).ok) return;
      const acquired = await store.readSpokeAcquisition(scope.teamId, receiptId);
      return acquired && present(acquired, scope.teamId);
    },
    async acquire(scope: Scope, input: Acquire, requestKey: string) {
      const request = { ...scope, ...input, requestDigest: 'sha256:' + createHash('sha256').update(requestKey).digest('hex') };
      const replay = reserved(await store.reserveSpokeAcquisition(request), scope.teamId);
      if (replay) return replay;
      const result = await worker?.(scope.teamId, input, requestKey);
      if (!result?.ok) {
        if (result?.status === 404) return { status: 404 } as const;
        if (result?.status === 409) return { status: 409, reason: 'Check the marketplace connection and coverage for this release.' } as const;
        if (result?.status === 400) return { status: 422, reason: 'Choose an exact release and a valid order when required.' } as const;
        return { status: 503, reason: 'Platfolio couldn’t verify the acquisition. You can retry this request.' } as const;
      }
      const acquired = SpokeAcquiredReleaseSchema.safeParse(result.body);
      if (!acquired.success) return { status: 503, reason: 'The marketplace returned an unverified receipt.' } as const;
      const { acquisition, receipt } = acquired.data;
      const platformTitle = receipt.platformTitle ?? await readTitle?.(acquisition.release.platformId).catch(() => undefined);
      const record = { acquisition, receipt: { ...receipt, version: acquisition.release.version,
        ...(platformTitle ? { platformTitle } : {}) } };
      return reserved(await store.saveSpokeAcquisition(request, record), scope.teamId) ?? { status: 503 } as const;
    },
  };
}
