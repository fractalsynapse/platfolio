import { createHash, randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import type { PrivateRegistryReleaseStatus } from '../../contracts/src/customer-hosting-commands.ts';
import type { SpokeAcquiredRelease, SpokeRetentionOperation } from '../../contracts/src/spoke-acquisition.ts';

type RetentionStore = Pick<Store, 'getTeamMember' | 'getTeam' | 'readSpokeAcquisition' | 'reserveSpokeRetention' |
  'readSpokeRetention' | 'reserveSpokeRetentionRetry'>;
type Status = components['schemas']['RetainedRelease']['status'];
type Observation = components['schemas']['Observation'];
type Scope = { teamId: string; personId: string };
type Copy = (teamId: string, record: SpokeAcquiredRelease, mode: 'status' | 'sync') => Promise<PrivateRegistryReleaseStatus | undefined>;

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const projection: Record<PrivateRegistryReleaseStatus['state'], Status> = {
  unconfigured: 'upstream_only', available: 'upstream_only', syncing: 'copying', failed: 'failed', ready: 'verified_offline',
};

function statusForOperation(row: SpokeRetentionOperation, status: PrivateRegistryReleaseStatus): PrivateRegistryReleaseStatus {
  if (status.state === 'ready' && Date.parse(status.verifiedAt) < Date.parse(row.createdAt)) return { state: 'available' };
  return status;
}

function retryable({ state }: PrivateRegistryReleaseStatus) {
  return state === 'available' || state === 'failed';
}

function retainedPin({ receipt: { pin }, acquisition }: SpokeAcquiredRelease,
  status?: PrivateRegistryReleaseStatus): components['schemas']['Pin'] {
  if (pin.kind !== 'release') throw new Error('Retention requires an image release');
  const images = pin.images?.map(({ service, digest }) => {
    if (status?.state !== 'ready') return { service, digest };
    const published = acquisition.release.bundle?.deployment?.services[service];
    const matched = published ? status.images.filter((image) => image.published === published)
      : status.images.filter(({ retained }) => retained.endsWith('@' + digest));
    if (matched.length !== 1) return { service, digest };
    const [reference, actual] = matched[0]!.retained.split('@');
    const colon = reference?.lastIndexOf(':') ?? -1;
    const repository = reference && (colon > reference.lastIndexOf('/') ? reference.slice(0, colon) : reference);
    return { service, digest, ...(actual === digest && repository && repository.length <= 256 ? { repository } : {}) };
  });
  return { kind: pin.kind, digest: pin.digest, releaseId: pin.releaseId, recipeDigest: pin.recipeDigest,
    ...(images ? { images } : {}) };
}

export function spokeRetention(store: RetentionStore, installationId: string, siteOrigin: string, copy: Copy) {
  async function receipt(scope: Scope, receiptId: string, write = false) {
    const membership = await store.getTeamMember(scope.teamId, scope.personId);
    if (!membership.ok) return { status: 404 } as const;
    if (write && membership.value.role !== 'owner') return { status: 403 } as const;
    const acquired = await store.readSpokeAcquisition(scope.teamId, receiptId);
    if (!acquired) return { status: 404 } as const;
    if (acquired.receipt.pin.kind !== 'release') return { status: 422, reason: 'A source starter is copied to a Git repository.' } as const;
    return { acquired };
  }

  function evidence(status: PrivateRegistryReleaseStatus, link?: components['schemas']['Link']): Observation {
    const { state } = status;
    return { source: 'registry', freshness: state === 'unconfigured' ? 'unknown' : 'current',
      result: state === 'ready' ? 'verified' : state === 'failed' ? 'failed' : 'pending',
      ...(status.state === 'ready' ? { observedAt: status.verifiedAt } : {}),
      reference: 'Spoke registry copy', ...(link ? { link } : {}) };
  }

  async function operation(row: SpokeRetentionOperation, acquired: SpokeAcquiredRelease, snapshot: PrivateRegistryReleaseStatus) {
    const team = await store.getTeam(row.teamId);
    if (!team.ok) return { status: 404 } as const;
    const status = statusForOperation(row, snapshot);
    const href = new URL('/dashboard/operations/' + row.id, siteOrigin).href;
    const address = '/dashboard/teams/' + encodeURIComponent(team.value.name) + '/marketplace/acquisitions/' + encodeURIComponent(row.receiptId);
    const state = status.state === 'ready' ? 'succeeded' : status.state === 'syncing' ? 'applying' :
      status.state === 'failed' || status.state === 'unconfigured' ? 'failed' : 'waiting';
    const message = status.state === 'unconfigured' ? 'Select and verify a spoke registry before syncing the release.'
      : 'The copy could not be verified. Check the registry and upstream access, then retry the same release.';
    const body: components['schemas']['Operation'] = {
      id: row.id, scope: { installationId, teamId: row.teamId }, action: 'retain_release',
      state, createdAt: row.createdAt,
      ...(retryable(status) ? { retryable: true } : {}),
      ...(status.state === 'ready' ? { updatedAt: status.verifiedAt, observed: retainedPin(acquired) } : {}),
      evidence: [evidence(status, { rel: 'receipt', href: new URL(address, siteOrigin).href })],
      blockers: state === 'failed' ? [{ code: 'temporarily_unavailable', message }] : [],
      link: { rel: 'operation', href },
    };
    return { status: 202, body, location: href } as const;
  }

  return {
    async read(scope: Scope, receiptId: string) {
      const target = await receipt(scope, receiptId);
      if (!target.acquired) return target;
      const status = await copy(scope.teamId, target.acquired, 'status');
      if (!status) return { status: 503, reason: 'The private registry is unavailable.' } as const;
      const body: components['schemas']['RetainedRelease'] = {
        id: 'retained-' + hash(JSON.stringify([scope.teamId, receiptId])), receiptId,
        releaseId: target.acquired.receipt.releaseId, status: projection[status.state],
        pin: retainedPin(target.acquired, status), evidence: [evidence(status)],
      };
      return { status: 200, body } as const;
    },
    async start(scope: Scope, receiptId: string, key: string) {
      const target = await receipt(scope, receiptId, true);
      if (!target.acquired) return target;
      const id = randomUUID();
      const row = await store.reserveSpokeRetention({ ...scope, receiptId, id,
        requestDigest: hash(key), createdAt: new Date().toISOString() });
      if (!row) return { status: 409, reason: 'This request key already identifies a different receipt.' } as const;
      const replay = row.id !== id;
      let status = await copy(scope.teamId, target.acquired, replay ? 'status' : 'sync');
      // A lost request or worker restart can leave the operation without new registry evidence.
      if (replay && status && statusForOperation(row, status).state === 'available') {
        status = await copy(scope.teamId, target.acquired, 'sync');
      }
      if (!status) return { status: 503, reason: 'The private registry is unavailable. You can retry this request.' } as const;
      return operation(row, target.acquired, status);
    },
    async retry(personId: string, id: string, key: string) {
      const row = await store.readSpokeRetention(id, personId);
      if (!row) return;
      const target = await receipt({ personId, teamId: row.teamId }, row.receiptId, true);
      if (!target.acquired) return target;
      let status = await copy(row.teamId, target.acquired, 'status');
      if (status && retryable(statusForOperation(row, status)) && await store.reserveSpokeRetentionRetry(id, personId, hash(key))) {
        status = await copy(row.teamId, target.acquired, 'sync');
      }
      return status ? operation(row, target.acquired, status) : { status: 503, reason: 'The private registry is unavailable.' } as const;
    },
    async readOperation(personId: string, id: string) {
      const row = await store.readSpokeRetention(id, personId);
      if (!row) return;
      const acquired = await store.readSpokeAcquisition(row.teamId, row.receiptId);
      if (!acquired) return { status: 404 } as const;
      const status = await copy(row.teamId, acquired, 'status');
      return status ? operation(row, acquired, status) : { status: 503, reason: 'The private registry is unavailable.' } as const;
    },
  };
}
