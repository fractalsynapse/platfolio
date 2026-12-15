import { createHash, randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import type { workspaceConnections } from '@platfolio/workspaces/connections';
import { createWorkspaceRemovalReview, workspaceRemovalResult, workspaceRemovalTarget, type WorkspaceRemovalReview } from '@platfolio/workspaces/removal';
import { journalState, leaseDeadline, runInstallation } from '@platfolio/workspaces/runner';
import type { workspacePackages } from '@platfolio/workspaces/spoke-packages';
import type { InstallationJournal } from '../../../packages/contracts/src/installation-journal.ts';
import type { StoredWorkspaceReview } from '../../../packages/contracts/src/workspace-review.ts';

type Owner = { teamId: string; personId: string };
type Removal = components['schemas']['SpokeRemoval'];
type Connections = ReturnType<typeof workspaceConnections>;
type RemovalStore = Pick<Store, 'readTeamSpokeJournals' | 'getTeamMember' | 'saveInstallationJournal' | 'readWorkspaceReview' |
  'findWorkspaceReviewByRequest' | 'reserveWorkspaceReview'>;
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const reconnect = { status: 422, code: 'provider_authorization_required', reason: 'Reconnect the original Railway workspace to continue.' } as const;

export function workspaceRemoval(store: RemovalStore, connections: Connections | undefined, installationId: string,
  siteOrigin: string, active: Set<() => void>, installedPin: ReturnType<typeof workspacePackages>['installedPin']) {
  const connection = (owner: Owner, workspaceId: string) => connections?.list(owner).find(({ status, allowedResources }) =>
    status === 'verified' && allowedResources?.includes(workspaceId));
  const grant = (owner: Owner, workspaceId: string) => {
    const available = connection(owner, workspaceId);
    return available && connections?.grant(owner, available.id, workspaceId);
  };
  const rowFor = async (owner: Owner, id: string) =>
    (await store.readTeamSpokeJournals(owner.teamId, owner.personId))?.find((row) => row.id === id);
  const scopeFor = async (owner: Owner, row: InstallationJournal) =>
    workspaceRemovalTarget(row, await installedPin(owner, row.packageReleaseId));
  const member = async (owner: Owner) => {
    const record = await store.getTeamMember(owner.teamId, owner.personId);
    return !record.ok ? 404 : record.value.role === 'owner' ? 200 : 403;
  };
  const result = (review: WorkspaceRemovalReview, row: InstallationJournal, actorId: string) =>
    workspaceRemovalResult(review, row, siteOrigin, Boolean(grant({ teamId: row.teamId, personId: actorId }, row.workspaceId)));
  const present = (review: WorkspaceRemovalReview) => ({ status: 201, body: review.plan, location: review.plan.review!.href } as const);

  async function preview(owner: Owner, intent: Removal, key: string) {
    const access = await member(owner);
    if (access !== 200) return { status: access } as const;
    const row = await rowFor(owner, intent.spokeId);
    if (!row) return { status: 404 } as const;
    if (intent.checkpointIds.length) return { status: 422, reason: 'Verify and export those checkpoints from the private workspace before removal.' } as const;
    const scope = await scopeFor(owner, row);
    if (!scope || row.state !== 'ready' || row.maintenance) return { status: 409, reason: 'Verify the installed production project and finish any pending workspace change first.' } as const;
    const requestKey = hash(key);
    const intentDigest = hash([installationId, intent, scope.target, scope.pin.releaseId]);
    const previous = await store.findWorkspaceReviewByRequest(owner.teamId, owner.personId, requestKey);
    if (previous) {
      const review = previous.document as WorkspaceRemovalReview;
      return previous.intentDigest === intentDigest && review.kind === 'workspace-removal' ? present(review)
        : { status: 409, reason: 'Request a fresh review for this removal.' } as const;
    }
    const authorized = connection(owner, row.workspaceId);
    const capability = grant(owner, row.workspaceId);
    if (!authorized?.label || !capability?.inspectRemoval || !capability.maintain) return reconnect;
    const inventory = await capability.inspectRemoval(scope.target).catch(() => undefined);
    if (!inventory) return { status: 422, reason: 'The exact Railway inventory could not be verified. Check the project and reconnect before retrying.' } as const;
    if (inventory.volumes.length > 97) return { status: 422, reason: 'The volume inventory exceeds the review limit.' } as const;
    const id = randomUUID();
    const review = createWorkspaceRemovalReview({ ...scope, inventory, id, actorId: owner.personId, installationId, teamId: owner.teamId,
      siteOrigin, createdAt: new Date().toISOString(), workspaceName: authorized.label, connectionId: authorized.id });
    const stored = await store.reserveWorkspaceReview({ id, teamId: owner.teamId, actorId: owner.personId, requestKey, intentDigest,
      digest: review.plan.digest, expiresAt: review.plan.expiresAt, document: review });
    return stored ? present(stored.document as WorkspaceRemovalReview) : { status: 409, reason: 'Request a fresh review for this removal.' } as const;
  }

  async function execute(review: WorkspaceRemovalReview, saved: StoredWorkspaceReview, retry: boolean) {
    const owner = { teamId: saved.teamId, personId: saved.actorId };
    const access = await member(owner);
    if (access !== 200) return { status: access } as const;
    if (saved.operation && (!retry || ['running', 'removed'].includes(journalState(saved.operation)))) return result(review, saved.operation, owner.personId);
    if (!saved.approvalId || !retry && Date.parse(saved.expiresAt) <= Date.now()) return { status: 412, reason: 'Approve a fresh workspace removal review.' } as const;
    const target = review.target;
    const row = await rowFor(owner, target.id);
    const scope = row && await scopeFor(owner, row);
    if (!row || !scope || row.projectId !== target.projectId || row.workspaceId !== target.workspaceId || row.name !== target.name ||
      scope.pin.releaseId !== review.plan.expected?.releaseId || (retry ? row.updateOperationId !== saved.id || row.maintenance?.action !== 'wipe'
        : row.state !== 'ready' || Boolean(row.maintenance))) return { status: 412, reason: 'The recorded workspace changed. Review the original project before retrying.' } as const;
    const capability = grant(owner, row.workspaceId);
    if (!capability?.maintain || !capability.inspectRemoval) return reconnect;
    if (!retry) {
      const current = await capability.inspectRemoval(target).catch(() => undefined);
      if (current?.digest !== review.inventoryDigest) {
        return { status: 412, reason: 'The Railway inventory changed or could not be read. Verify the project and request a fresh review.' } as const;
      }
    }
    const next: InstallationJournal = { ...row, state: 'running', maintenance: { action: 'wipe' },
      updateOperationId: saved.id, version: row.version + 1, leaseUntil: leaseDeadline(),
      events: retry ? row.events : [{ at: new Date().toISOString(), step: 'Confirm the approved target', state: 'READY' }] };
    if (!await store.saveInstallationJournal(next)) {
      const winner = (await store.readWorkspaceReview(saved.id, owner.personId))?.operation;
      return winner ? result(review, winner, owner.personId) : { status: 409, reason: 'Another operation is changing this workspace.' } as const;
    }
    const maintain = capability.maintain.bind(capability);
    runInstallation(store, next, active, (observe, beforeWrite) =>
      maintain(target, { action: 'wipe', inventoryDigest: review.inventoryDigest }, observe, async () => {
        if (await member(owner) !== 200 || grant(owner, row.workspaceId) !== capability) throw new Error('The removal authorization changed');
        await beforeWrite();
      }));
    return result(review, next, owner.personId);
  }

  return { preview, execute, result };
}
