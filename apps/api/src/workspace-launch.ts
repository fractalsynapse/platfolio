import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { installationBootstrap, type BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { presentSpoke, spokePackage } from '@platfolio/workspaces';
import type { workspaceConnections } from '@platfolio/workspaces/connections';
import { addressFingerprint, type WorkspaceReview } from '@platfolio/workspaces/plan-review';
import { domainAction, type DomainReview } from '@platfolio/workspaces/domains';
import { journalState, leaseDeadline, runInstallation } from '@platfolio/workspaces/runner';
import { marketplaceEnrollmentPlacement } from '@platfolio/workspaces/marketplace-enrollment';
import { InstallationLaunchInputSchema } from '@platfolio/contracts';
import type { InstallationJournal } from '../../../packages/contracts/src/installation-journal.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import type { Operator } from './operator.ts';
import { bindWorkspaceDomains, workspaceDomainOperations } from './workspace-domains.ts';
import type { bindConnectionReviews } from './connection-reviews.ts';
import type { StoredReviewDocument } from './workspace-reviews.ts';

type Operation = components['schemas']['Operation'];
type Apply = components['schemas']['Apply'];

export function bindWorkspaceLaunch(contract: ProductContract, context: KernelContext, config: BootConfig,
  siteOrigin: string, apiOrigin: string, installationId: string, connections: ReturnType<typeof workspaceConnections> | undefined,
  customDomainsEnabled: boolean, connectionReviews: ReturnType<typeof bindConnectionReviews> | undefined) {
  const { store } = context;
  const secret = config.hubBootstrapKey;
  const bootstrap = secret ? installationBootstrap(secret) : undefined;
  const release = spokePackage(config.installation?.configuration, config.build);
  const active = new Set<() => void>();
  const domains = workspaceDomainOperations(context, connections, active);

  const reply = (review: WorkspaceReview | DomainReview, row: InstallationJournal) => {
    const status = presentSpoke(row);
    const domain = 'kind' in review;
    const current = journalState(row);
    const state = !domain ? status.state : current === 'ready' ? 'succeeded' : current === 'running' ? 'applying' : 'failed';
    const href = new URL('/dashboard/operations/' + encodeURIComponent(review.id), siteOrigin).href;
    const body: Operation = {
      id: review.id, scope: { installationId: review.installationId, teamId: row.teamId, spokeId: row.id, environment: 'production' },
      action: domain ? domainAction(review.command) : 'target' in review ? 'update_private_workspace' : 'launch_private_workspace',
      state, createdAt: review.createdAt, ...(!domain || review.command.action !== 'probe' ? { planId: review.id } : {}),
      evidence: status.evidence ?? [], blockers: [], link: { rel: 'operation', href },
      retryable: state === 'failed' || state === 'uncertain',
      ...(status.state === 'succeeded' && !domain ? { observed: review.release.pin } : {}),
    };
    return { status: 202, body, location: href } as const;
  };

  const resolve = async (id: string, actorId: string) => {
    const saved = await store.readWorkspaceReview(id, actorId);
    if (!saved) return;
    const review = saved.document as StoredReviewDocument;
    const owner = { teamId: saved.teamId, personId: actorId };
    const existing = saved.operation;
    return { review, owner, existing, saved };
  };

  async function update(review: Extract<WorkspaceReview, { target: object }>, owner: { teamId: string; personId: string }, retry: boolean) {
    const row = (await store.readTeamSpokeJournals(owner.teamId, owner.personId))?.find(({ id }) => id === review.target.id);
    const target = review.target;
    if (!row) return { status: 404 } as const;
    if (row.updateOperationId === review.id && (!retry || ['ready', 'running'].includes(journalState(row)))) return reply(review, row);
    if (retry && row.updateOperationId !== review.id) return { status: 409, reason: 'A newer operation changed this workspace' } as const;
    const ready = row.state === 'ready' || (row.updateOperationId === review.id && presentSpoke(row).state !== 'applying');
    if (target.projectId !== row.projectId || target.workspaceId !== row.workspaceId || target.name !== row.name || !ready ||
        review.intent.expectedReleaseId !== row.packageReleaseId ||
        !row.environments.some(({ name, revision }) => name === 'production' && revision === review.expected.sourceCommit)) {
      return { status: 412, reason: 'The workspace or its installed release changed. Request a fresh review.' } as const;
    }
    const grant = connections?.grant(owner, review.hostingConnectionId, target.workspaceId);
    if (!grant?.maintain) return { status: 422, reason: 'Reconnect the original Railway workspace to continue' } as const;
    const maintenance = { action: 'update', environment: 'production', revision: review.release.pin.sourceCommit!, packageReleaseId: review.release.id } as const;
    const next: InstallationJournal = { ...row, state: 'running', leaseUntil: leaseDeadline(), version: row.version + 1,
      updateOperationId: review.id, maintenance, events: row.updateOperationId === review.id ? row.events : [] };
    if (!await store.saveInstallationJournal(next)) {
      const winner = (await store.readWorkspaceReview(review.id, owner.personId))?.operation;
      return winner ? reply(review, winner) : { status: 409, reason: 'Another operation is changing this workspace' } as const;
    }
    const run = grant.maintain.bind(grant);
    runInstallation(store, next, active, (observer, beforeWrite) => run(target, maintenance, observer, beforeWrite));
    return reply(review, next);
  }

  type ProvisioningRecord = Omit<NonNullable<Awaited<ReturnType<typeof resolve>>>, 'review'> & { review: WorkspaceReview | DomainReview };
  async function provision({ review, owner, existing }: ProvisioningRecord, operator: Operator) {
    if (operator.claims.clientId !== 'platfolio-web') return { status: 403 } as const;
    const member = await store.getTeamMember(owner.teamId, owner.personId);
    if (!member.ok) return { status: 404 } as const;
    if (member.value.role !== 'owner') return { status: 403 } as const;
    if ('kind' in review) {
      if (!customDomainsEnabled && review.command.action !== 'probe') return { status: 422 } as const;
      const result = await domains.run(review, owner, Boolean(existing));
      return 'row' in result ? reply(review, result.row) : result;
    }
    if (!release) return { status: 503 } as const;
    if (review.release.id !== release.id || review.release.pin.recipeDigest !== release.pin.recipeDigest) {
      return { status: 412, reason: 'The offered package changed. Review the current release.' } as const;
    }
    if ('target' in review) return update(review, owner, Boolean(existing));
    if (!secret || !bootstrap) return { status: 503 } as const;
    const email = operator.claims.emailVerified ? operator.claims.email : undefined;
    if (!email || addressFingerprint(secret, owner.personId, email) !== review.ownerAddressFingerprint) {
      return { status: 412, reason: 'The verified owner address changed. Review the launch again.' } as const;
    }
    const { hostingConnectionId, providerWorkspace, name } = review.intent;
    const grant = connections?.grant(owner, hostingConnectionId, providerWorkspace);
    if (!grant?.recover) return { status: 422, reason: 'Reconnect the original Railway workspace to continue' } as const;
    const row: InstallationJournal = {
      ...existing, id: review.id, ...owner, name, workspaceId: providerWorkspace, provider: 'railway',
      revision: review.release.pin.sourceCommit!, packageReleaseId: release.id,
      requested: ['production'], submitted: existing?.submitted ?? [], environments: existing?.environments ?? [],
      events: existing?.events ?? [], state: 'running', managedFirstSignIn: ['production'],
      version: existing ? existing.version + 1 : 0, leaseUntil: leaseDeadline(),
    };
    const launch = InstallationLaunchInputSchema.safeParse({ name, workspaceId: providerWorkspace, ownerEmail: email,
      environments: row.requested, ...await bootstrap.verifier(row, 'production') });
    if (!launch.success) return { status: 422, reason: 'Review the workspace name and verified owner address' } as const;
    const teamLabel = config.marketplaceEnabled ? (await store.readTeamPresentation(row.teamId))?.displayName : undefined;
    if (!await store.saveInstallationJournal(row)) {
      const winner = await store.getInstallationJournal(owner.teamId, owner.personId, row.id);
      return winner ? reply(review, winner) : { status: 409, reason: 'A workspace with this name already exists in the Railway target' } as const;
    }
    const run = grant.recover.bind(grant);
    const apiOrigins = new Map<'production', string>();
    runInstallation(store, row, active, (observer, _beforeWrite, checkpoint) => run(launch.data, observer, {
      id: row.id, ...(row.projectId ? { projectId: row.projectId } : {}),
      submitted: row.submitted, verified: row.environments.map(({ name }) => name),
      firstSignIn: (environment) => bootstrap.verifier(row, environment),
      ...(config.marketplaceEnabled ? { marketplaceEnrollment: (projectId: string) => marketplaceEnrollmentPlacement(secret,
        { intentId: row.id, spokeId: projectId, hubTeamId: row.teamId, actorId: row.personId, hub: apiOrigin, ...(teamLabel ? { teamLabel } : {}) }) } : {}),
      observeApiOrigin: (environment, origin) => { if (environment === 'production') apiOrigins.set(environment, origin); },
      beforeWrite: (environment) => checkpoint((current) => environment
        ? { submitted: [...new Set([...current.submitted, environment])] } : {}),
    }), apiOrigins);
    return reply(review, row);
  }

  const apply = bindProtectedOperation(contract, context, 'applyPlan', async ({ path, operator, body }) => {
    const record = await resolve(String(path.planId), operator.person.id);
    if (!record) return { status: 404 };
    const input = body as Apply;
    if (input.digest !== record.saved.digest || input.approvalId !== record.saved.approvalId) return { status: 412 };
    const { review } = record;
    if ('kind' in review && review.kind === 'connection') {
      if (operator.claims.clientId !== 'platfolio-web') return { status: 403 };
      return await connectionReviews?.apply(review, record.saved, input) ?? { status: 503 };
    }
    if (record.existing) return reply(review, record.existing);
    if (Date.parse(record.saved.expiresAt) <= Date.now()) return { status: 412, reason: 'Review and approve the workspace change again' };
    return provision({ ...record, review }, operator);
  });

  async function readOperation(personId: string, id: string) {
    const record = await resolve(id, personId);
    if (!record) return;
    const { review, saved } = record;
    if ('kind' in review && review.kind === 'connection') {
      return saved.completedAt ? connectionReviews?.operation(review, saved.completedAt) : undefined;
    }
    return record.existing ? reply(review, record.existing) : undefined;
  }

  const retry = bindProtectedOperation(contract, context, 'retryOperation', async ({ path, operator }) => {
    const record = await resolve(String(path.operationId), operator.person.id);
    if (!record?.existing) return { status: 404 };
    const { review } = record;
    if ('kind' in review && review.kind === 'connection') return { status: 404 };
    const current = reply(review, record.existing);
    if (!current.body.retryable) return current;
    return provision({ ...record, review }, operator);
  });

  const domainBindings = bindWorkspaceDomains(contract, context, installationId, siteOrigin, customDomainsEnabled, domains, reply);
  return { routes: [apply, retry, ...domainBindings.routes], readers: [domainBindings.reader], readOperation,
    close() { for (const stop of active) stop(); } };
}
