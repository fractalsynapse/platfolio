import { createHash, randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { InstallationAuthorization, InstallationAuthorizationRequest, InstallationProvider } from '../../contracts/src/installation-provider.ts';

type Connection = components['schemas']['Connection'];
type Flow = components['schemas']['BrowserFlow'];
type Owner = { teamId: string; personId: string };
type Origin = { key: string; label: string; path: string; resource?: string };
type Callback = Parameters<InstallationAuthorizationRequest['complete']>[0];
type Pending = {
  owner: Owner; origin: Origin; request: InstallationAuthorizationRequest; flow: Flow; expiry: number; claimed: boolean;
};
type Authorized = { owner: Owner; connection: Connection; grant?: InstallationAuthorization; expiry: number };

const attemptLifetime = 10 * 60_000;
const metadataLifetime = 24 * 60 * 60_000;
const sameOwner = (left: Owner, right: Owner) => left.teamId === right.teamId && left.personId === right.personId;
const digest = (parts: unknown) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

/** Provider grants are held only in the installation process. A lost grant requires fresh authorization. */
export function workspaceConnections(provider: InstallationProvider, now = Date.now) {
  const pending = new Map<string, Pending>();
  const requests = new Map<string, Pending>();
  const authorized = new Map<string, Authorized>();

  function prune() {
    const time = now();
    for (const [key, value] of requests) {
      if (value.expiry > time) continue;
      pending.delete(value.request.state);
      requests.delete(key);
    }
    for (const [id, value] of authorized) {
      if (value.expiry > time) continue;
      delete value.grant;
      if (value.expiry + metadataLifetime <= time) authorized.delete(id);
    }
  }

  function begin(owner: Owner, origin: Origin) {
    prune();
    if (!/^\/dashboard\/(?:teams\/[a-z0-9][a-z0-9-]*\/(?:spokes\/(?:new|[a-f0-9-]{36}(?:\/domains)?)|connections\/railway-[a-f0-9]{64})|operations\/[a-f0-9-]{36})$/.test(origin.path)) {
      return { status: 422 } as const;
    }
    const key = digest([owner.teamId, owner.personId, origin.key]);
    const previous = requests.get(key);
    if (previous) {
      const matches = previous.origin.label === origin.label && previous.origin.path === origin.path && previous.origin.resource === origin.resource;
      return matches && !previous.claimed ? { status: 200, body: previous.flow } as const : { status: 409 } as const;
    }
    const request = provider.authorize();
    const expiry = now() + attemptLifetime;
    const flow = { id: randomUUID(), href: request.url, expiresAt: new Date(expiry).toISOString() };
    const record = { owner, origin, request, flow, expiry, claimed: false };
    pending.set(request.state, record);
    requests.set(key, record);
    return { status: 200, body: flow } as const;
  }

  async function complete(callback: Callback, isOwner: (owner: Owner) => Promise<boolean>) {
    prune();
    const record = pending.get(callback.state);
    if (!record) return;
    pending.delete(callback.state);
    record.claimed = true;
    try {
      if (!await isOwner(record.owner)) return record.origin.path;
      const grant = await record.request.complete(callback);
      if (record.expiry <= now() || grant.expires <= now() || !await isOwner(record.owner)) return record.origin.path;
      for (const workspace of grant.workspaces) {
        if (record.origin.resource && workspace.id !== record.origin.resource) continue;
        const id = 'railway-' + digest([record.owner.teamId, record.owner.personId, workspace.id]);
        const connection: Connection = {
          id, integrationId: provider.id, teamId: record.owner.teamId, label: workspace.name,
          status: 'verified', approvedBy: record.owner.personId, allowedResources: [workspace.id],
          evidence: { source: 'provider', freshness: 'current', observedAt: new Date(now()).toISOString(), result: 'verified' },
        };
        authorized.set(id, { connection, owner: record.owner, grant, expiry: grant.expires });
      }
    } catch {
      // A rejected callback returns to the same form so the owner can request a new grant.
    }
    return record.origin.path;
  }

  return {
    begin, complete, prune,
    retire() { pending.clear(); requests.clear(); authorized.clear(); },
    list(owner: Owner): Connection[] {
      prune();
      return [...authorized.values()].filter((record) => sameOwner(record.owner, owner)).map(({ connection, grant }) =>
        grant ? connection : { ...connection, status: 'expired', evidence: { ...connection.evidence!, freshness: 'stale' } });
    },
    grant(owner: Owner, id: string, workspace: string): InstallationAuthorization | undefined {
      prune();
      const record = authorized.get(id);
      if (record && sameOwner(record.owner, owner) && record.connection.allowedResources?.includes(workspace)) return record.grant;
    },
  };
}
