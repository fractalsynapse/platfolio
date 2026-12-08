import type { Store } from './persistence.ts';
import { sameServiceEnvironment } from './service-drafts.ts';
import { completeConsumerCutover, type SpokeServiceRequest, type SpokeServiceRequests } from './spoke-service-requests.ts';

export function memorySpokeServiceRequests(store: Pick<Store, 'getTeamMember' | 'listAppEnvironments'>): SpokeServiceRequests {
  const rows = new Map<string, SpokeServiceRequest>();
  const address = (installationId: string, id: string) => JSON.stringify([installationId, id]);
  const byKey = (installationId: string, key: string) => [...rows.values()].find((row) => row.scope.installationId === installationId && row.key === key);
  let tail = Promise.resolve();
  function write<T>(change: () => Promise<T>) {
    const result = tail.then(change);
    tail = result.then(() => undefined, () => undefined);
    return result;
  }
  async function admitted({ scope }: SpokeServiceRequest, owner?: string) {
    if (owner) {
      const membership = await store.getTeamMember(scope.teamId, owner);
      if (!membership.ok || membership.value.role !== 'owner') return false;
    }
    return (await store.listAppEnvironments(scope.teamId, scope.appId)).some(({ name }) => name === scope.environment);
  }
  return {
    async get({ installationId, id }) { return structuredClone(rows.get(address(installationId, id))); },
    async pendingBindings(installationId, limit) {
      return structuredClone([...rows.values()].filter((row) => row.scope.installationId === installationId && row.direction === 'outgoing' &&
        ((row.consumerWork?.revoke ?? row.consumerWork?.bind)?.state === 'queued' || row.successorWork?.state === 'queued' || row.successorCutover?.state === 'queued'))
        .sort((a, b) => ((a.successorCutover ?? a.successorWork)?.observedAt ?? '').localeCompare((b.successorCutover ?? b.successorWork)?.observedAt ?? '')).slice(0, limit));
    },
    async hasPlacement(appId, environment) {
      return [...rows.values()].some((row) => row.scope.appId === appId && row.scope.environment === environment &&
        (row.placement === 'placing' || row.placement === 'placed' || row.placement === 'revoking'));
    },
    async byKey(installationId, key) { return structuredClone(byKey(installationId, key)); },
    async list(scope) {
      return structuredClone([...rows.values()].filter((row) => sameServiceEnvironment(row.scope, scope) && row.direction === scope.direction &&
        (!scope.serviceId || row.serviceId === scope.serviceId)));
    },
    async pending(installationId, time, limit) {
      return structuredClone([...rows.values()].filter((row) => row.scope.installationId === installationId && row.outbox && (!row.retryAt || row.retryAt <= time))
        .sort((a, b) => a.outbox!.envelope.expiresAt.localeCompare(b.outbox!.envelope.expiresAt)).slice(0, limit));
    },
    reserve(record, owner) {
      return write(async () => {
        if (!await admitted(record, owner)) return;
        const prior = byKey(record.scope.installationId, record.key);
        if (prior) return structuredClone(prior);
        const id = address(record.scope.installationId, record.id);
        if (rows.has(id)) return;
        rows.set(id, structuredClone(record));
        return structuredClone(record);
      });
    },
    update({ installationId, id }, owner, change) {
      return write(async () => {
        const row = rows.get(address(installationId, id));
        if (!row || !await admitted(row, owner)) return;
        const next = change(structuredClone(row));
        if (!next) return;
        rows.set(address(installationId, id), structuredClone(next));
        return next;
      });
    },
    completeCutover(intent) {
      return write(async () => {
        const previous = address(intent.installationId, intent.id);
        const successor = address(intent.installationId, intent.successorId);
        const done = completeConsumerCutover(rows.get(previous), rows.get(successor), intent);
        if (!done) return false;
        rows.set(previous, done[0]);
        rows.set(successor, done[1]);
        return true;
      });
    },
  };
}
