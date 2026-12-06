import { createHash, randomUUID } from 'node:crypto';
import { paginateById } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import type { workspaceConnections } from '@platfolio/workspaces/connections';
import { observeWorkspaceDomains, presentDomainReview, presentWorkspaceDomain, reviewWorkspaceDomain, workspaceDomainTarget,
  type DomainCommand, type DomainReview } from '@platfolio/workspaces/domains';
import { journalState, leaseDeadline, runInstallation } from '@platfolio/workspaces/runner';
import type { InstallationJournal } from '../../../packages/contracts/src/installation-journal.ts';
import type { StoredWorkspaceReview } from '../../../packages/contracts/src/workspace-review.ts';
import { customHostname } from '../../../packages/contracts/src/railway-domains.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation, type OperatorInput } from './protected-operation.ts';

type Owner = { teamId: string; personId: string };
type DomainFailure = { status: 403 | 404 | 409 | 422; reason?: string };
type DomainScope = { owner: Owner; row: InstallationJournal; target: NonNullable<ReturnType<typeof workspaceDomainTarget>> };
const hash = (input: unknown) => createHash('sha256').update(JSON.stringify(input)).digest('hex');

export function workspaceDomainOperations(context: KernelContext, connections: ReturnType<typeof workspaceConnections> | undefined,
  active: Set<() => void>) {
  const { store } = context;
  const read = async (owner: Owner, id: string) =>
    (await store.readTeamSpokeJournals(owner.teamId, owner.personId))?.find((row) => row.id === id);
  function hostingConnection(owner: Owner, workspaceId: string) {
    return connections?.list(owner).find(({ status, allowedResources, id }) =>
      status === 'verified' && allowedResources?.includes(workspaceId) && connections.grant(owner, id, workspaceId)?.domains);
  }

  async function run(review: DomainReview, owner: Owner, retry = false): Promise<{ row: InstallationJournal } | DomainFailure> {
    const row = await read(owner, review.target.id);
    if (!row) return { status: 404 } as const;
    if (row.updateOperationId === review.id && (!retry || ['ready', 'running'].includes(journalState(row)))) return { row };
    const current = workspaceDomainTarget(row);
    const command = review.command;
    const { projectId, workspaceId, name, siteOrigin } = review.target;
    if (!current || current.target.projectId !== projectId || current.target.workspaceId !== workspaceId ||
      current.target.name !== name || current.target.siteOrigin !== siteOrigin || current.expectedReleaseId !== review.expectedReleaseId ||
      current.revision !== review.revision || (retry && row.updateOperationId !== review.id) || (row.state !== 'ready' &&
        (row.updateOperationId !== review.id || journalState(row) === 'running'))) {
      return { status: 409, reason: 'The workspace changed. Reload its domains and request a fresh check.' } as const;
    }
    const changed = command.action === 'attach' ? row.domains?.some(({ host }) => host !== command.hostname)
      : !row.domains?.some(({ id, host }) => id === command.domainId && host === command.hostname);
    if (changed) {
      return { status: 409, reason: 'The domain changed. Reload the workspace domains.' } as const;
    }
    const granted = connections?.grant(owner, review.hostingConnectionId, current.target.workspaceId);
    if (!granted?.domains) return { status: 422, reason: 'Reconnect the original Railway workspace to continue' } as const;
    const next: InstallationJournal = { ...row, state: 'running', version: row.version + 1, leaseUntil: leaseDeadline(),
      updateOperationId: review.id, maintenance: { action: 'domain' }, events: [] };
    if (!await store.saveInstallationJournal(next)) {
      const winner = (await store.readWorkspaceReview(review.id, owner.personId))?.operation;
      return winner ? { row: winner } : { status: 409, reason: 'Another operation is changing this workspace' } as const;
    }
    const administer = granted.domains.bind(granted);
    runInstallation(store, next, active, async (observer, beforeWrite) => {
      const label = command.action === 'attach' ? 'Attach the reviewed hostname' : command.action === 'detach' ? 'Remove the reviewed hostname' : 'Refresh domain evidence';
      await observer.step(label, 'WORKING');
      const domains = await administer(current.target, command.action === 'probe' ? { action: 'list' } : command, beforeWrite);
      const evidence = await observeWorkspaceDomains(domains, current.target, current.revision);
      await observer.step(label, 'READY');
      return { domains: evidence };
    });
    return { row: next };
  }
  return { read, run, hostingConnection };
}

export function bindWorkspaceDomains(contract: ProductContract, context: KernelContext, installationId: string,
  siteOrigin: string, enabled: boolean, operations: ReturnType<typeof workspaceDomainOperations>,
  reply: (review: DomainReview, row: InstallationJournal) => { status: 202; body: components['schemas']['Operation']; location: string }) {
  const { store } = context;
  const reader = bindOperatorReader(contract, context, 'listSpokeDomains', async (personId, { path, query }) => {
    const row = await operations.read({ teamId: String(path.teamId), personId }, String(path.spokeId));
    if (!row) return { status: 404 };
    return { status: 200, body: paginateById((row.domains ?? []).map(presentWorkspaceDomain), typeof query.limit === 'number' ? query.limit : 30,
      typeof query.cursor === 'string' ? query.cursor : undefined, ['workspace-domains', row.teamId, row.id, personId]) };
  });
  async function prepare({ operator, path }: OperatorInput): Promise<DomainScope | DomainFailure> {
    const owner = { teamId: String(path.teamId), personId: operator.person.id };
    const member = await store.getTeamMember(owner.teamId, owner.personId);
    if (!member.ok) return { status: 404 } as const;
    if (member.value.role !== 'owner' || operator.claims.clientId !== 'platfolio-web') return { status: 403 } as const;
    const row = await operations.read(owner, String(path.spokeId));
    if (!row) return { status: 404 } as const;
    const target = workspaceDomainTarget(row);
    if (!target) return { status: 409, reason: 'Finish the workspace launch before managing its hostname' } as const;
    return { owner, row, target };
  }
  async function reserve(input: OperatorInput, scoped: DomainScope, command: DomainCommand): Promise<{ saved: StoredWorkspaceReview; review: DomainReview } | DomainFailure> {
    const { row, owner, target } = scoped;
    const connection = operations.hostingConnection(owner, row.workspaceId);
    if (!connection) return { status: 422, reason: 'Reconnect the original Railway workspace to continue' } as const;
    const review = reviewWorkspaceDomain({ ...target, id: randomUUID(), actorId: owner.personId, teamId: owner.teamId,
      installationId, command, hostingConnectionId: connection.id, createdAt: new Date().toISOString() });
    const requestKey = hash(['workspace-domains', input.headers.get('Idempotency-Key')]);
    const intentDigest = hash([installationId, target, command]);
    const saved = await store.reserveWorkspaceReview({ id: review.id, actorId: owner.personId, teamId: owner.teamId, requestKey,
      intentDigest, digest: review.digest, expiresAt: review.expiresAt, document: review });
    if (!saved) return { status: 409, reason: 'This request key already refers to a different domain action' } as const;
    return { saved, review: saved.document as DomainReview };
  }
  const plan = bindProtectedOperation(contract, context, 'planSpokeDomain', async (input) => {
    const scoped = await prepare(input);
    if ('status' in scoped) return scoped;
    if (!enabled) return { status: 422, reason: 'Custom domains are disabled on this hub' };
    const requested = input.body as components['schemas']['DomainPlan'];
    const hostname = customHostname(requested.hostname);
    if (!hostname || requested.service !== 'site') return { status: 422, reason: 'Enter a hostname for the workspace web service' };
    const current = scoped.row.domains?.find(({ host }) => host === hostname);
    if (scoped.row.state !== 'ready' || (requested.action === 'attach' ? Boolean(scoped.row.domains?.length || requested.currentDomainId)
      : !current || requested.currentDomainId !== current.id)) return { status: 409, reason: 'Reload the workspace domains before reviewing this change' };
    const record = await reserve(input, scoped, requested.action === 'attach' ? { action: 'attach', hostname }
      : { action: 'detach', hostname, domainId: current!.id });
    if ('status' in record) return record;
    const body = presentDomainReview(record.review, siteOrigin);
    return { status: 201, body, location: body.review!.href };
  });
  const probe = bindProtectedOperation(contract, context, 'probeSpokeDomain', async (input) => {
    const scoped = await prepare(input);
    if ('status' in scoped) return scoped;
    const { domainId } = input.body as components['schemas']['DomainRefresh'];
    const domain = scoped.row.domains?.find(({ id }) => id === domainId);
    if (!domain) return { status: 404 };
    const record = await reserve(input, scoped, { action: 'probe', hostname: domain.host, domainId });
    if ('status' in record) return record;
    if (record.saved.operation) return reply(record.review, record.saved.operation);
    const result = await operations.run(record.review, scoped.owner);
    return 'row' in result ? reply(record.review, result.row) : result;
  });
  return { reader, routes: [plan, probe] };
}
