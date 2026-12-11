import { createHash, randomUUID } from 'node:crypto';
import { paginateById } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import type { workspaceConnections } from '@platfolio/workspaces/connections';
import { observePublishedDomain, observeWorkspaceDomains, presentDomainReview, presentWorkspaceDomain, probeWorkspaceEndpoint, railwayDomainAuthorization, reviewWorkspaceDomain, workspaceDomainIsActive, workspaceDomainTarget, workspaceServiceAddress,
  type DomainCommand, type DomainReview } from '@platfolio/workspaces/domains';
import { journalState, leaseDeadline, runInstallation } from '@platfolio/workspaces/runner';
import type { InstallationDomainEvidence, InstallationJournal } from '../../../packages/contracts/src/installation-journal.ts';
import type { StoredWorkspaceReview } from '../../../packages/contracts/src/workspace-review.ts';
import { installationPublicServices } from '../../../packages/contracts/src/installation-provider.ts';
import { customHostname } from '../../../packages/contracts/src/railway-domains.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation, type OperatorInput } from './protected-operation.ts';
import { describeProblem } from './product-problem.ts';

type Owner = { teamId: string; personId: string };
type DomainFailure = { status: 403 | 404 | 409 | 422; reason?: string };
type DomainScope = { owner: Owner; row: InstallationJournal; target: NonNullable<ReturnType<typeof workspaceDomainTarget>> };
const hash = (input: unknown) => createHash('sha256').update(JSON.stringify(input)).digest('hex');

export function workspaceDomainOperations(context: KernelContext, connections: ReturnType<typeof workspaceConnections> | undefined,
  active: Set<() => void>, checks: { endpoint?: typeof probeWorkspaceEndpoint; dns?: Parameters<typeof observePublishedDomain>[4] } = {}) {
  const { store } = context;
  const probeEndpoint = checks.endpoint ?? probeWorkspaceEndpoint;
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
    const recoveringDetach = command.action === 'detach' && row.maintenance?.action === 'domain' && journalState(row) === 'failed';
    if (!current || current.target.projectId !== projectId || current.target.workspaceId !== workspaceId ||
      current.target.name !== name || current.target.siteOrigin !== siteOrigin || current.expectedReleaseId !== review.expectedReleaseId ||
      current.revision !== review.revision || (retry && row.updateOperationId !== review.id) || (row.state !== 'ready' &&
        !recoveringDetach && (row.updateOperationId !== review.id || journalState(row) === 'running'))) {
      return { status: 409, reason: 'The workspace changed. Reload its domains and request a fresh check.' } as const;
    }
    const sameService = (entry: InstallationDomainEvidence) => (entry.service ?? 'site') === (command.service ?? 'site');
    const reviewedDomain = command.action === 'attach' ? undefined : row.domains?.find((entry) =>
      sameService(entry) && entry.id === command.domainId && entry.host === command.hostname);
    const changed = command.action === 'attach' ? row.domains?.some((domain) => sameService(domain) && domain.host !== command.hostname)
      : !reviewedDomain || (command.action === 'detach' && Boolean(command.revokeIdentity) !==
        Boolean(reviewedDomain.identityManaged || reviewedDomain.identityConfigured) ||
        command.action === 'detach' && Boolean(command.restoreProviderOrigin) !== Boolean(command.service && reviewedDomain.canonical));
    if (changed) {
      return { status: 409, reason: 'The domain changed. Reload the workspace domains.' } as const;
    }
    const granted = connections?.grant(owner, review.hostingConnectionId, current.target.workspaceId);
    if (!granted?.domains && command.action !== 'probe') {
      return { status: 422, reason: 'Reconnect the original Railway workspace to continue' } as const;
    }
    const next: InstallationJournal = { ...row, state: 'running', version: row.version + 1, leaseUntil: leaseDeadline(),
      updateOperationId: review.id, maintenance: { action: 'domain' }, events: [] };
    if (!await store.saveInstallationJournal(next)) {
      const winner = (await store.readWorkspaceReview(review.id, owner.personId))?.operation;
      return winner ? { row: winner } : { status: 409, reason: 'Another operation is changing this workspace' } as const;
    }
    const administer = granted?.domains?.bind(granted);
    runInstallation(store, next, active, async (observer, beforeWrite, checkpoint) => {
      const label = { attach: 'Attach the reviewed hostname', activate: command.service ? 'Apply the verified service address' : 'Enable the reviewed sign-in callback',
        detach: 'Remove the reviewed hostname', probe: 'Refresh domain evidence' }[command.action];
      await observer.step(label, 'WORKING');
      const loadEvidence = async (action: Parameters<NonNullable<typeof administer>>[1]) => {
        if (!administer) throw new Error('The approved Railway connection expired');
        const observed = await administer(current.target, action, async () => {
          const member = await store.getTeamMember(owner.teamId, owner.personId);
          if (!member.ok || member.value.role !== 'owner' || connections?.grant(owner, review.hostingConnectionId, workspaceId) !== granted) {
            throw new Error('The approved Railway connection or team authority expired');
          }
          await beforeWrite();
        });
        return observeWorkspaceDomains(observed, current.target, current.revision, probeEndpoint);
      };
      const list = { action: 'list' as const, ...(command.service ? { service: command.service } : {}) };
      let evidence;
      if (command.action === 'probe' && reviewedDomain) {
        evidence = administer ? await loadEvidence(list).catch(() => undefined) : undefined;
        if (!evidence) {
          const published = await observePublishedDomain(reviewedDomain, current.target, current.revision, probeEndpoint, checks.dns);
          if (published.needsRailway) await observer.step(railwayDomainAuthorization, 'FAILED');
          evidence = [published.evidence];
        }
      }
      if (command.action === 'activate') {
        const observed = await loadEvidence(list);
        const verified = observed.find(({ id, host }) => id === command.domainId && host === command.hostname);
        if (verified?.endpoint !== 'verified') throw new Error('DNS, HTTPS, or the pinned workspace could not be verified');
        // Keep enough state to safely revoke a callback after an interrupted deployment.
        if (!command.service) await checkpoint((saved) => ({ domains: saved.domains?.map((entry) => entry.id === command.domainId
          ? { ...entry, identityManaged: true } : entry) }));
        if (!command.service && reviewedDomain?.identityManaged && verified.identityConfigured) evidence = observed;
      }
      if (command.action === 'detach' && command.revokeIdentity) {
        await checkpoint((saved) => ({ domains: saved.domains?.map((entry) => entry.id === command.domainId
          ? { ...entry, identityManaged: true, identityConfigured: false, identityVerified: false, canonical: false } : entry) }));
      }
      evidence ??= await loadEvidence(command.action === 'probe' ? list : command);
      if ((command.action === 'activate' || command.action === 'probe') &&
          !evidence.some(({ id, host, identityConfigured, canonical }) => id === command.domainId && host === command.hostname &&
            (command.action === 'probe' || identityConfigured || canonical))) {
        throw new Error('The deployed workspace could not verify the reviewed hostname configuration');
      }
      await observer.step(label, 'READY');
      return { domains: [...(row.domains?.filter((entry) => !sameService(entry)) ?? []), ...evidence.map((entry) => {
        const prior = row.domains?.find(({ id, host }) => id === entry.id && host === entry.host);
        const site = (entry.service ?? 'site') === 'site';
        const activating = command.action === 'activate' && entry.id === command.domainId;
        return { ...entry,
          ...(site && (activating || prior?.identityManaged) ? { identityManaged: true } : {}),
          ...(workspaceDomainIsActive(entry) || prior && workspaceDomainIsActive(prior) ? { canonical: true } : {}) };
      })] };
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
    const page = paginateById((row.domains ?? []).map(presentWorkspaceDomain), typeof query.limit === 'number' ? query.limit : 30,
      typeof query.cursor === 'string' ? query.cursor : undefined, ['workspace-domains', row.teamId, row.id, personId]);
    const activeAddresses = installationPublicServices.flatMap((service) => {
      const address = workspaceServiceAddress(row, service);
      return address ? [{ service, ...address }] : [];
    });
    return { status: 200, body: { ...page, activeAddresses } };
  });
  async function prepare(personId: string, path: OperatorInput['path']): Promise<DomainScope | DomainFailure> {
    const owner = { teamId: String(path.teamId), personId };
    const member = await store.getTeamMember(owner.teamId, owner.personId);
    if (!member.ok) return { status: 404 } as const;
    if (member.value.role !== 'owner') return { status: 403 } as const;
    const row = await operations.read(owner, String(path.spokeId));
    if (!row) return { status: 404 } as const;
    const target = workspaceDomainTarget(row);
    if (!target) return { status: 409, reason: 'Finish the workspace launch before managing its hostname' } as const;
    return { owner, row, target };
  }
  async function reserve(key: string | null, scoped: DomainScope, command: DomainCommand): Promise<{ saved: StoredWorkspaceReview; review: DomainReview } | DomainFailure> {
    const { row, owner, target } = scoped;
    const connection = operations.hostingConnection(owner, row.workspaceId);
    if (!connection && command.action !== 'probe') return { status: 422, reason: 'Reconnect the original Railway workspace to continue' } as const;
    const review = reviewWorkspaceDomain({ ...target, id: randomUUID(), actorId: owner.personId, teamId: owner.teamId,
      installationId, command, hostingConnectionId: connection?.id ?? 'public-domain-evidence', createdAt: new Date().toISOString() });
    const requestKey = hash(['workspace-domains', key]);
    const intentDigest = hash([installationId, target, command]);
    const saved = await store.reserveWorkspaceReview({ id: review.id, actorId: owner.personId, teamId: owner.teamId, requestKey,
      intentDigest, digest: review.digest, expiresAt: review.expiresAt, document: review });
    if (!saved) return { status: 409, reason: 'This request key already refers to a different domain action' } as const;
    return { saved, review: saved.document as DomainReview };
  }
  async function preview(personId: string, path: OperatorInput['path'], requested: components['schemas']['WorkspaceDomainPlan'],
    key: string | null): Promise<DomainFailure | { status: 201; body: components['schemas']['Plan']; location: string }> {
    const scoped = await prepare(personId, path);
    if ('status' in scoped) return scoped;
    if (!enabled) return { status: 422, reason: 'Custom domains are disabled on this hub' };
    const hostname = customHostname(requested.hostname);
    if (!hostname) return { status: 422, reason: 'Enter a valid hostname for the selected public service' };
    const service = requested.service;
    if (service !== 'site' && requested.action === 'attach' && requested.currentDomainId) {
      return { status: 422, reason: 'Select Activate to switch to the verified service hostname' };
    }
    const entries = scoped.row.domains?.filter((entry) => (entry.service ?? 'site') === service) ?? [];
    const current = entries.find(({ host }) => host === hostname);
    const placement = service === 'site' ? {} : { service };
    const recovering = requested.action === 'detach' && scoped.row.maintenance?.action === 'domain' && journalState(scoped.row) === 'failed';
    if (scoped.row.state !== 'ready' && !recovering) return { status: 409, reason: 'Finish the current workspace operation first' };
    let command: DomainCommand;
    if (requested.action === 'attach' && !requested.currentDomainId && !entries.length) {
      command = { action: 'attach', hostname, ...placement };
    } else {
      if (!current || requested.currentDomainId !== current.id) return { status: 409, reason: 'Reload the workspace domains before reviewing this change' };
      const activating = requested.action === 'activate' || requested.action === 'attach';
      if (activating && (current.dnsStatus !== 'verified' || current.certificateStatus !== 'issued' ||
          current.endpoint !== 'verified' || current.identityConfigured || current.canonical)) {
        return { status: 409, reason: 'Check DNS, HTTPS, and the workspace before reviewing sign-in' };
      }
      command = activating ? { action: 'activate', hostname, domainId: current.id, ...placement }
        : { action: 'detach', hostname, domainId: current.id, ...placement,
          ...(current.identityManaged || current.identityConfigured ? { revokeIdentity: true } : {}),
          ...(service !== 'site' && current.canonical ? { restoreProviderOrigin: true } : {}) };
    }
    const record = await reserve(key, scoped, command);
    if ('status' in record) return record;
    const body = presentDomainReview(record.review, siteOrigin);
    return { status: 201, body, location: body.review!.href } as const;
  }
  const plan = bindProtectedOperation(contract, context, 'planSpokeDomain', ({ operator, path, body, headers }) =>
    preview(operator.person.id, path, body as components['schemas']['WorkspaceDomainPlan'], headers.get('Idempotency-Key')));
  const tool = async (args: Record<string, unknown>, personId?: string) => {
    if (!personId) return { status: 403, body: describeProblem(403) };
    const result = await preview(personId, { teamId: args.teamId, spokeId: args.spokeId },
      args.input as components['schemas']['WorkspaceDomainPlan'], String(args.requestKey));
    return 'body' in result ? result : { status: result.status, body: describeProblem(result.status, result.reason) };
  };
  const probe = bindProtectedOperation(contract, context, 'probeSpokeDomain', async (input) => {
    if (input.operator.claims.clientId !== 'platfolio-web') return { status: 403 };
    const scoped = await prepare(input.operator.person.id, input.path);
    if ('status' in scoped) return scoped;
    const { domainId } = input.body as components['schemas']['DomainRefresh'];
    const domain = scoped.row.domains?.find(({ id }) => id === domainId);
    if (!domain) return { status: 404 };
    const record = await reserve(input.headers.get('Idempotency-Key'), scoped, { action: 'probe', hostname: domain.host, domainId, ...(domain.service ? { service: domain.service } : {}) });
    if ('status' in record) return record;
    if (record.saved.operation) return reply(record.review, record.saved.operation);
    const result = await operations.run(record.review, scoped.owner);
    return 'row' in result ? reply(record.review, result.row) : result;
  });
  return { reader, routePreview: tool, routes: [plan, probe] };
}
