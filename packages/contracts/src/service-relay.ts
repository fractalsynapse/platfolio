import { createHash } from 'node:crypto';
import { serviceAdvertisementVisible, type PublishedServiceAdvertisement, type ServiceEnrollment, type MarketplaceServiceLink } from './service-advertisements.ts';

export type ServiceRelayKey = { id: string; algorithm: 'x25519-sealed-box-v1'; publicKey: string };
type Route = { purpose: 'request' | 'decision'; requestId: string; serviceId: string; contractVersion: string;
  recipientInstallationId: string; recipientKeyId: string; expiresAt: string };
export type ServiceRelayEnvelope = Route & { ciphertext: string };
export type ServiceRelayReceipt = { id: string; acceptedAt: string };
type Target = { serviceId: string; contractVersion: string; installationId: string; key: ServiceRelayKey };
type Hidden = { status: 'hidden' };
type Conflict = { status: 'conflict' };
type Invalid = { status: 'invalid' };
export type RelayDelivery = ServiceRelayReceipt & { sequence: string; senderInstallationId: string; senderKey: ServiceRelayKey; envelope: ServiceRelayEnvelope };
export interface ServiceRelay {
  register(source: ServiceEnrollment, key: ServiceRelayKey, requestKey: string): Promise<{ status: 'registered'; key: ServiceRelayKey } | Hidden | Conflict | Invalid>;
  target(source: ServiceEnrollment, serviceId: string, contractVersion: string): Promise<Target | undefined>;
  send(source: ServiceEnrollment, id: string, envelope: ServiceRelayEnvelope, requestKey: string): Promise<
    { status: 'accepted'; receipt: ServiceRelayReceipt } | Hidden | Conflict | Invalid>;
  inbox(source: ServiceEnrollment, after: string | undefined, limit: number): Promise<RelayDelivery[] | undefined>;
  acknowledge(source: ServiceEnrollment, id: string): Promise<boolean>;
  expire(): Promise<void>;
}

export type StoredRelayKey = { key: ServiceRelayKey; grantDigest: string; requestDigest: string; current: boolean };
export type StoredRelayMessage = ServiceRelayReceipt & { route: Route; senderId: string; senderGrant: string; senderKey: ServiceRelayKey;
  recipientGrant: string; intentDigest: string; acknowledged: boolean };
export type NewRelayMessage = Omit<StoredRelayMessage, 'acknowledged'> & { ciphertext: string };
export interface RelayTransaction {
  links: ReadonlyMap<string, MarketplaceServiceLink>;
  publication(id: string): Promise<PublishedServiceAdvertisement | undefined>;
  activeKey(id: string): Promise<StoredRelayKey | undefined>;
  keyUse(id: string, keyId: string, grantDigest: string, requestDigest: string): Promise<StoredRelayKey | undefined>;
  replaceKey(id: string, value: StoredRelayKey): Promise<void>;
  message(id: string): Promise<StoredRelayMessage | undefined>;
  request(senderId: string, requestId: string): Promise<StoredRelayMessage | undefined>;
  insert(message: NewRelayMessage): Promise<boolean>;
  inbox(source: ServiceEnrollment, now: string, after: string | undefined, limit: number): Promise<RelayDelivery[]>;
  acknowledge(id: string, now: string): Promise<void>;
}
export type RelayStorage = {
  transact<T>(ids: string[], work: (data: RelayTransaction) => Promise<T>): Promise<T>;
  expire(now: string): Promise<void>;
};

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const hidden = { status: 'hidden' } as const;
const conflict = { status: 'conflict' } as const;
const invalid = { status: 'invalid' } as const;
const maxLifetime = 24 * 60 * 60 * 1000;

export function activeRelayGrant(link: MarketplaceServiceLink | undefined) {
  return link && !link.disconnected ? link.registryDigest : undefined;
}

function authenticated(tx: RelayTransaction, source: ServiceEnrollment) {
  const link = tx.links.get(source.spokeId);
  return link?.teamId === source.hubTeamId && activeRelayGrant(link) === source.registryDigest;
}

function current(key: StoredRelayKey | undefined, grant: string | undefined) {
  return key && key.current && key.grantDigest === grant ? key.key : undefined;
}

function matchesOffer(publication: PublishedServiceAdvertisement | undefined, source: ServiceEnrollment, version: string) {
  return publication && publication.spokeId !== source.spokeId && publication.advertisement.version === version &&
    publication.advertisement.availability === 'connect_running' && serviceAdvertisementVisible(publication, [source.hubTeamId]);
}

function canonicalBytes(value: string) {
  const bytes = Buffer.from(value, 'base64url');
  return bytes.toString('base64url') === value ? bytes : undefined;
}

function replay(row: StoredRelayMessage, source: ServiceEnrollment, recipientGrant: string, intentDigest: string) {
  if (row.senderId !== source.spokeId || row.senderGrant !== source.registryDigest || row.recipientGrant !== recipientGrant) return hidden;
  return row.intentDigest !== intentDigest ? conflict : { status: 'accepted', receipt: { id: row.id, acceptedAt: row.acceptedAt } } as const;
}

export function serviceRelay(storage: RelayStorage, now = Date.now): ServiceRelay {
  return {
    register(source, key, requestKey) {
      const bytes = canonicalBytes(key.publicKey);
      if (key.algorithm !== 'x25519-sealed-box-v1' || bytes?.length !== 32 || bytes.every((byte) => byte === 0)) return Promise.resolve(invalid);
      const requestDigest = digest(requestKey);
      return storage.transact([source.spokeId], async (tx) => {
        if (!authenticated(tx, source)) return hidden;
        const known = await tx.keyUse(source.spokeId, key.id, source.registryDigest, requestDigest);
        if (known) {
          return current(known, source.registryDigest) && known.key.id === key.id && known.key.publicKey === key.publicKey
            ? { status: 'registered', key: known.key } : conflict;
        }
        await tx.replaceKey(source.spokeId, { key, grantDigest: source.registryDigest, requestDigest, current: true });
        return { status: 'registered', key };
      });
    },
    target(source, serviceId, contractVersion) {
      return storage.transact([source.spokeId], async (tx) => {
        if (!authenticated(tx, source)) return;
        const publication = await tx.publication(serviceId);
        if (!publication || !matchesOffer(publication, source, contractVersion)) return;
        const key = await tx.activeKey(publication.spokeId);
        // The query behind activeKey joins the current enrollment of the target.
        if (key) return { serviceId, contractVersion, installationId: publication.spokeId, key: key.key };
      });
    },
    send(source, id, envelope, requestKey) {
      const { ciphertext, ...route } = envelope;
      const { purpose, requestId, serviceId, contractVersion, recipientInstallationId: recipientId, recipientKeyId, expiresAt } = route;
      const expiry = Date.parse(expiresAt);
      if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(recipientId) || !Number.isFinite(expiry) ||
          ciphertext.length < 64 || ciphertext.length > 32768 || !canonicalBytes(ciphertext)) return Promise.resolve(invalid);
      const intentDigest = digest([requestKey, purpose, requestId, serviceId, contractVersion, recipientId, recipientKeyId, expiresAt, ciphertext]);
      return storage.transact([source.spokeId, recipientId], async (tx) => {
        if (!authenticated(tx, source) || recipientId === source.spokeId) return hidden;
        const recipientGrant = activeRelayGrant(tx.links.get(recipientId));
        if (!recipientGrant) return hidden;
        const prior = await tx.message(id);
        if (prior) return replay(prior, source, recipientGrant, intentDigest);
        const accepted = now();
        if (expiry <= accepted || expiry - accepted > maxLifetime) return invalid;
        const senderKey = current(await tx.activeKey(source.spokeId), source.registryDigest);
        if (!senderKey) return hidden;
        if (purpose === 'request') {
          const publication = await tx.publication(serviceId);
          const key = current(await tx.activeKey(recipientId), recipientGrant);
          if (!matchesOffer(publication, source, contractVersion) || publication?.spokeId !== recipientId || key?.id !== recipientKeyId) return hidden;
        } else {
          const request = await tx.request(recipientId, requestId);
          if (!request || request.recipientGrant !== source.registryDigest || request.senderGrant !== recipientGrant ||
              request.route.recipientInstallationId !== source.spokeId || request.route.serviceId !== serviceId ||
              request.route.contractVersion !== contractVersion || request.senderKey.id !== recipientKeyId ||
              !request.acknowledged && Date.parse(request.route.expiresAt) <= accepted) return hidden;
        }
        const receipt = { id, acceptedAt: new Date(accepted).toISOString() };
        if (await tx.insert({ ...receipt, route, senderId: source.spokeId, senderGrant: source.registryDigest, senderKey,
          recipientGrant, intentDigest, ciphertext })) return { status: 'accepted', receipt };
        const winner = await tx.message(id);
        return winner ? replay(winner, source, recipientGrant, intentDigest) : conflict;
      });
    },
    inbox(source, after, limit) {
      return storage.transact([source.spokeId], async (tx) => authenticated(tx, source)
        ? tx.inbox(source, new Date(now()).toISOString(), after, limit) : undefined);
    },
    acknowledge(source, id) {
      return storage.transact([source.spokeId], async (tx) => {
        if (!authenticated(tx, source)) return false;
        const message = await tx.message(id);
        if (message?.route.recipientInstallationId !== source.spokeId || message.recipientGrant !== source.registryDigest) return false;
        await tx.acknowledge(id, new Date(now()).toISOString());
        return true;
      });
    },
    expire: () => storage.expire(new Date(now()).toISOString()),
  };
}
