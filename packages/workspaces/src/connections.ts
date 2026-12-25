import { createHash, randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { InstallationAuthorization, InstallationAuthorizationRequest, InstallationProvider, InstallationTarget } from '../../contracts/src/installation-provider.ts';

type Connection = components['schemas']['Connection'];
type Flow = components['schemas']['BrowserFlow'];
type Owner = { teamId: string; personId: string };
type UpdateConnection = { label: string; maintain: NonNullable<InstallationAuthorization['maintain']> };
export type ExistingWorkspaceUpdateConnection = (owner: Owner, target: InstallationTarget) => UpdateConnection | undefined;
type Origin = { key: string; label: string; path: string; resource?: string; project?: InstallationTarget;
  resumeDomains?: boolean; resumeManagedUpdate?: boolean };
type Callback = Parameters<InstallationAuthorizationRequest['complete']>[0];
type Pending = {
  owner: Owner; origin: Origin; request: InstallationAuthorizationRequest; flow: Flow; expiry: number; sequence: number; claimed: boolean;
};
type ExpiredReturn = { owner: Owner; path: string; project?: InstallationTarget; until: number };
type Authorized = {
  owner: Owner; connection: Connection; grant?: InstallationAuthorization; expiry: number;
  revision: string; sequence: number; disconnectedBy?: string;
};

const attemptLifetime = 10 * 60_000;
const metadataLifetime = 24 * 60 * 60_000;
const sameOwner = (left: Owner, right: Owner) => left.teamId === right.teamId && left.personId === right.personId;
export const railwayWorkspaceConnectionId = (owner: Owner, workspace: string) => 'railway-' + digest([owner.teamId, owner.personId, workspace]);
export const railwayProjectConnectionId = (owner: Owner, target: Pick<InstallationTarget, 'id' | 'workspaceId' | 'projectId'>) =>
  'railway-' + digest([owner.teamId, owner.personId, target.workspaceId, target.projectId, target.id]);
const digest = (parts: unknown) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

/** Provider grants are held only in the installation process. A lost grant requires fresh authorization. */
export function workspaceConnections(provider: InstallationProvider, now = Date.now, existing?: ExistingWorkspaceUpdateConnection) {
  const pending = new Map<string, Pending>();
  const requests = new Map<string, Pending>();
  const expiredReturns = new Map<string, ExpiredReturn>();
  const authorized = new Map<string, Authorized>();
  let sequence = 0;

  function prune() {
    const time = now();
    for (const [key, value] of requests) {
      if (value.expiry > time) continue;
      pending.delete(value.request.state);
      requests.delete(key);
      const until = value.expiry + attemptLifetime;
      if (!value.claimed && until > time) {
        expiredReturns.set(digest(value.request.state), { owner: value.owner, path: value.origin.path,
          ...(value.origin.project ? { project: value.origin.project } : {}), until });
      }
    }
    for (const [key, value] of expiredReturns) if (value.until <= time) expiredReturns.delete(key);
    for (const [id, value] of authorized) {
      if (value.expiry > time) continue;
      delete value.grant;
      if (value.expiry + metadataLifetime <= time) authorized.delete(id);
    }
  }

  function begin(owner: Owner, origin: Origin, authorized?: InstallationAuthorizationRequest) {
    prune();
    if (!/^\/dashboard\/(?:teams\/[a-z0-9][a-z0-9-]*\/(?:spokes\/(?:new|[a-f0-9-]{36}(?:\/domains)?)|connections\/railway-[a-f0-9]{64})|(?:operations|changes)\/[a-f0-9-]{36})$/.test(origin.path)) {
      return { status: 422 } as const;
    }
    const key = digest([owner.teamId, owner.personId, origin.key]);
    const previous = requests.get(key);
    if (previous) {
      const matches = previous.origin.label === origin.label && previous.origin.path === origin.path &&
        previous.origin.resource === origin.resource && digest([previous.origin.project]) === digest([origin.project]) &&
        previous.origin.resumeDomains === origin.resumeDomains && previous.origin.resumeManagedUpdate === origin.resumeManagedUpdate;
      return matches && !previous.claimed ? { status: 200, body: previous.flow } as const : { status: 409 } as const;
    }
    const request = authorized ?? (origin.project ? provider.authorizeProject?.(origin.project) : provider.authorize());
    if (!request) return { status: 503 } as const;
    const expiry = now() + attemptLifetime;
    const flow = { id: randomUUID(), href: request.url, expiresAt: new Date(expiry).toISOString() };
    const record = { owner, origin, request, flow, expiry, sequence: ++sequence, claimed: false };
    pending.set(request.state, record);
    requests.set(key, record);
    return { status: 200, body: flow } as const;
  }

  async function complete(callback: Callback, isOwner: (owner: Owner, target?: InstallationTarget) => Promise<boolean>) {
    prune();
    const record = pending.get(callback.state);
    if (!record) {
      const key = digest(callback.state);
      const expired = expiredReturns.get(key);
      if (!expired) return;
      expiredReturns.delete(key);
      if (await isOwner(expired.owner, expired.project)) return expired.path + (expired.project ? '?railway=project-expired' : '?railway=expired');
      return;
    }
    pending.delete(callback.state);
    record.claimed = true;
    const { origin, owner } = record;
    const rejected = origin.path + (origin.project ? '?railway=project-retry' : '');
    try {
      if (!await isOwner(owner, origin.project)) return rejected;
      if (record.expiry <= now()) return origin.path + (origin.project ? '?railway=project-expired' : '?railway=expired');
      const grant = await record.request.complete(callback);
      if (record.expiry <= now() || grant.expires <= now() || !await isOwner(owner, origin.project)) return rejected;
      if (origin.project) {
        const target = origin.project;
        const project = grant.project;
        if (!project || project.id !== target.projectId || project.workspaceId !== target.workspaceId ||
            project.spokeId !== target.id || project.name !== target.name || grant.workspaces.length || !grant.maintain) return rejected;
        const id = railwayProjectConnectionId(owner, target);
        if ((authorized.get(id)?.sequence ?? 0) > record.sequence) return rejected;
        const connection: Connection = {
          id, integrationId: provider.id, teamId: owner.teamId, label: project.name, status: 'verified',
          approvedBy: owner.personId, allowedResources: [project.id],
          railwayProject: { projectId: project.id, spokeId: target.id, expiresAt: new Date(grant.expires).toISOString() },
          evidence: { source: 'provider', freshness: 'current', observedAt: new Date(now()).toISOString(), result: 'verified' },
        };
        authorized.set(id, { connection, owner, grant, expiry: grant.expires, revision: randomUUID(), sequence: record.sequence });
        return origin.path + (origin.resumeManagedUpdate ? '?resume=managed-update' : '?railway=connected');
      }
      if (grant.project) return rejected;
      let connected = false;
      for (const workspace of grant.workspaces) {
        if (record.origin.resource && workspace.id !== record.origin.resource) continue;
        const id = railwayWorkspaceConnectionId(record.owner, workspace.id);
        if ((authorized.get(id)?.sequence ?? 0) > record.sequence) continue;
        const connection: Connection = {
          id, integrationId: provider.id, teamId: record.owner.teamId, label: workspace.name,
          status: 'verified', approvedBy: record.owner.personId, allowedResources: [workspace.id],
          evidence: { source: 'provider', freshness: 'current', observedAt: new Date(now()).toISOString(), result: 'verified' },
        };
        authorized.set(id, { connection, owner: record.owner, grant, expiry: grant.expires,
          revision: randomUUID(), sequence: record.sequence });
        connected = true;
      }
      if (connected && record.origin.resumeManagedUpdate) return record.origin.path + '?resume=managed-update';
      if (connected && record.origin.resumeDomains) return record.origin.path + '?resume=domain-checks';
    } catch {
      // A rejected callback returns to the same form so the owner can request a new grant.
    }
    return rejected;
  }

  function owned(owner: Owner, id: string) {
    prune();
    const record = authorized.get(id);
    return record && sameOwner(record.owner, owner) ? record : undefined;
  }

  return {
    begin, complete, prune,
    retire() { pending.clear(); requests.clear(); expiredReturns.clear(); authorized.clear(); },
    list(owner: Owner): Connection[] {
      prune();
      return [...authorized.values()].filter((record) => sameOwner(record.owner, owner)).map(({ connection, grant, disconnectedBy }) =>
        grant || disconnectedBy ? connection : { ...connection, status: 'expired', evidence: { ...connection.evidence!, freshness: 'stale' } });
    },
    revision(owner: Owner, id: string) {
      const record = owned(owner, id);
      return record?.disconnectedBy ? undefined : record?.revision;
    },
    disconnect(owner: Owner, id: string, revision: string, planId: string) {
      const record = owned(owner, id);
      if (record?.revision !== revision) return false;
      if (record.disconnectedBy) return record.disconnectedBy === planId;
      delete record.grant;
      record.disconnectedBy = planId;
      record.sequence = ++sequence;
      record.expiry = now();
      record.connection = { ...record.connection, status: 'revoked',
        evidence: { source: 'platfolio', freshness: 'current', result: 'verified', observedAt: new Date(record.expiry).toISOString() } };
      return true;
    },
    grant(owner: Owner, id: string, workspace: string): InstallationAuthorization | undefined {
      const record = owned(owner, id);
      if (record && !record.connection.railwayProject && record.connection.allowedResources?.includes(workspace)) return record.grant;
    },
    projectGrant(owner: Owner, id: string, target: Pick<InstallationTarget, 'id' | 'workspaceId' | 'projectId'>) {
      if (id !== railwayProjectConnectionId(owner, target)) return;
      return owned(owner, id)?.grant;
    },
    updateConnection(owner: Owner, target: InstallationTarget): UpdateConnection | undefined {
      const project = owned(owner, railwayProjectConnectionId(owner, target));
      if (project?.disconnectedBy) return;
      if (project?.grant?.maintain) return { label: project.connection.label!, maintain: project.grant.maintain };
      const workspace = owned(owner, railwayWorkspaceConnectionId(owner, target.workspaceId));
      if (workspace?.disconnectedBy) return;
      if (workspace?.grant?.maintain) return { label: workspace.connection.label!, maintain: workspace.grant.maintain };
      return existing?.(owner, target);
    },
  };
}
