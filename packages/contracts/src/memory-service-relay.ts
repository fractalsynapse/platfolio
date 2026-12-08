import type { MarketplaceServiceLink, PublishedServiceAdvertisement } from './service-advertisements.ts';
import { activeRelayGrant, serviceRelay, type NewRelayMessage, type RelayTransaction, type StoredRelayKey } from './service-relay.ts';

type Queued = Omit<NewRelayMessage, 'ciphertext'> & { ciphertext: string | null; acknowledged: boolean; sequence: number };

export function memoryServiceRelay(link: (id: string) => MarketplaceServiceLink | undefined,
  publication: (id: string) => Promise<PublishedServiceAdvertisement | undefined>, now: () => number) {
  const messages = new Map<string, Queued>();
  const keys = new Map<string, Map<string, StoredRelayKey>>();
  let sequence = 0;
  let tail = Promise.resolve();

  function transact<T>(ids: string[], action: (data: RelayTransaction) => Promise<T>) {
    const result = tail.then(() => {
      const links = new Map(ids.flatMap((id) => { const saved = link(id); return saved ? [[id, saved] as const] : []; }));
      return action({ ...records, links });
    });
    tail = result.then(() => undefined, () => undefined);
    return result;
  }

  const records: Omit<RelayTransaction, 'links'> = {
    async publication(id) {
      const saved = await publication(id);
      const issuer = saved && link(saved.spokeId);
      return saved && issuer?.teamId === saved.teamId && activeRelayGrant(issuer) ? saved : undefined;
    },
    async activeKey(id) {
      const grant = activeRelayGrant(link(id));
      return structuredClone([...keys.get(id)?.values() ?? []].find((key) => key.current && key.grantDigest === grant));
    },
    async keyUse(id, keyId, grantDigest, requestDigest) {
      const entries = keys.get(id);
      const reused = [...entries?.values() ?? []].find((key) => key.grantDigest === grantDigest && key.requestDigest === requestDigest);
      return structuredClone(reused ?? entries?.get(keyId));
    },
    async replaceKey(id, value) {
      const entries = keys.get(id) ?? new Map<string, StoredRelayKey>();
      for (const stored of entries.values()) stored.current = false;
      entries.set(value.key.id, structuredClone(value));
      keys.set(id, entries);
    },
    async message(id) { return structuredClone(messages.get(id)); },
    async request(senderId, requestId) {
      return structuredClone([...messages.values()].find((row) => row.senderId === senderId && row.route.purpose === 'request' && row.route.requestId === requestId));
    },
    async insert(message) {
      const { route, senderId } = message;
      const duplicate = [...messages.values()].some((row) => row.route.purpose === route.purpose && row.route.requestId === route.requestId &&
        (route.purpose === 'request' ? row.senderId === senderId : row.route.recipientInstallationId === route.recipientInstallationId));
      if (duplicate || messages.has(message.id)) return false;
      messages.set(message.id, { ...structuredClone(message), acknowledged: false, sequence: ++sequence });
      return true;
    },
    async inbox(source, time, after, limit) {
      const rows = [...messages.values()].filter((row) => row.route.recipientInstallationId === source.spokeId &&
        row.recipientGrant === source.registryDigest && row.ciphertext !== null && row.sequence > Number(after ?? '0') &&
        Date.parse(row.route.expiresAt) > Date.parse(time) && activeRelayGrant(link(row.senderId)) === row.senderGrant);
      return structuredClone(rows.slice(0, limit).map(({ id, sequence, acceptedAt, senderId, senderKey, route, ciphertext }) =>
        ({ id, sequence: String(sequence), acceptedAt, senderInstallationId: senderId, senderKey, envelope: { ...route, ciphertext: ciphertext! } })));
    },
    async acknowledge(id) {
      const row = messages.get(id);
      if (row) { row.ciphertext = null; row.acknowledged = true; }
    },
  };

  return serviceRelay({ transact, expire: (time) => transact([], async () => {
    for (const row of messages.values()) if (Date.parse(row.route.expiresAt) <= Date.parse(time)) row.ciphertext = null;
  }) }, now);
}
