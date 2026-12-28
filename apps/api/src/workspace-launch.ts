import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { configuredHubSignInRegistration, installationBootstrap, type BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { presentSpoke } from '@platfolio/workspaces';
import type { workspaceConnections } from '@platfolio/workspaces/connections';
import { addressFingerprint, reviewedWorkspaceAdditions, type WorkspaceReview } from '@platfolio/workspaces/plan-review';
import { domainAction, railwayDomainAuthorization, workspaceServiceAddress, type DomainReview } from '@platfolio/workspaces/domains';
import { journalState, leaseDeadline, runInstallation } from '@platfolio/workspaces/runner';
import { marketplaceEnrollmentPlacement } from '@platfolio/workspaces/marketplace-enrollment';
import { createManagedUpdateBinding, hubUpdateKey } from '@platfolio/workspaces/managed-update-proof';
import { workspacePackages } from '@platfolio/workspaces/spoke-packages';
import { InstallationLaunchInputSchema } from '@platfolio/contracts';
import { replayRailwayInstaller } from '@platfolio/contracts/railway-installation';
import { installationPublicChecks } from '../../../packages/contracts/src/installation-runtime.ts';
import type { InstallationJournal } from '../../../packages/contracts/src/installation-journal.ts';
import type { StoredWorkspaceReview } from '../../../packages/contracts/src/workspace-review.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import type { Operator } from './operator.ts';
import { bindWorkspaceDomains, workspaceDomainOperations } from './workspace-domains.ts';
import type { StoredReviewDocument } from './workspace-reviews.ts';
import { workspaceRemoval } from './workspace-removal.ts';
import type { WorkspaceRemovalReview } from '@platfolio/workspaces/removal';

type Operation = components['schemas']['Operation'];

export function bindWorkspaceLaunch(contract: ProductContract, context: KernelContext, config: BootConfig,
  siteOrigin: string, apiOrigin: string, installationId: string, connections: ReturnType<typeof workspaceConnections> | undefined,
  customDomainsEnabled: boolean, domainChecks?: Parameters<typeof workspaceDomainOperations>[3], request: typeof fetch = fetch) {
  const { store } = context;
  const secret = config.hubBootstrapKey;
  const bootstrap = secret ? installationBootstrap(secret) : undefined;
  const updateKey = secret && hubUpdateKey(secret);
  const makeUpdateBinding = (id: string) => updateKey ? createManagedUpdateBinding(id, apiOrigin, siteOrigin, updateKey) : undefined;
  const registration = configuredHubSignInRegistration(config);
  const packages = workspacePackages(store, config.installation?.configuration, config.build);
  const release = packages.standard;
  const active = new Set<() => void>();
  const removal = workspaceRemoval(store, connections, installationId, siteOrigin, active, packages.installedPin);
  const domains = workspaceDomainOperations(context, connections, active, domainChecks);

  const reply = (review: WorkspaceReview | DomainReview | WorkspaceRemovalReview, row: InstallationJournal, actorId = row.personId) => {
    if ('kind' in review && review.kind === 'workspace-removal') return removal.result(review, row, actorId);
    const status = presentSpoke(row);
    const domain = 'kind' in review;
    const current = journalState(row);
    const state = !domain ? status.state : current === 'ready' ? 'succeeded' : current === 'running' ? 'applying' : 'failed';
    const href = new URL('/dashboard/operations/' + encodeURIComponent(review.id), siteOrigin).href;
    const body: Operation = {
      id: review.id, scope: { installationId: review.installationId, teamId: row.teamId, spokeId: row.id, environment: 'production' },
      action: domain ? domainAction(review.command) : 'target' in review ? 'update_private_workspace' : 'launch_private_workspace',
      state, createdAt: review.createdAt, ...(!domain || review.command.action !== 'probe' ? { planId: review.id } : {}),
      evidence: status.evidence ?? [],
      ...(!domain && review.release.buildEvidence ? { spokePackage: review.release.buildEvidence } : {}),
      blockers: domain && review.command.action === 'probe' && row.events.some(({ step }) => step === railwayDomainAuthorization)
        ? [{ code: 'provider_authorization_required', message: railwayDomainAuthorization }] : [],
      link: { rel: 'operation', href },
      retryable: state === 'failed' || state === 'uncertain',
      ...(status.state === 'succeeded' && !domain ? { observed: review.release.pin } : {}),
    };
    return { status: 202, body, location: href } as const;
  };

  async function update(review: Extract<WorkspaceReview, { target: object }>, owner: { teamId: string; personId: string }, retry: boolean) {
    const row = (await store.readTeamSpokeJournals(owner.teamId, owner.personId))?.find(({ id }) => id === review.target.id);
    const target = review.target;
    if (!row) return { status: 404 } as const;
    if (row.updateOperationId === review.id && (!retry || ['ready', 'running'].includes(journalState(row)))) return reply(review, row);
    if (row.state === 'ready' && row.updateOperationId && row.updateOperationId !== review.id) {
      const previous = await store.readWorkspaceReview(row.updateOperationId, owner.personId);
      if (previous?.managedUpdateSubmission && previous.operation?.state === 'ready' && !previous.completedAt) {
        return { status: 409, reason: 'Finish the local owner check on the previous workspace update.' } as const;
      }
    }
    if (retry && row.updateOperationId !== review.id) return { status: 409, reason: 'A newer operation changed this workspace' } as const;
    const ready = row.state === 'ready' || (row.updateOperationId === review.id && presentSpoke(row).state !== 'applying');
    if (target.projectId !== row.projectId || target.workspaceId !== row.workspaceId || target.name !== row.name || !ready ||
        review.intent.expectedReleaseId !== row.packageReleaseId ||
        !row.environments.some(({ name, revision }) => name === 'production' && revision === review.expected.sourceCommit)) {
      return { status: 412, reason: 'The workspace or its installed release changed. Request a fresh review.' } as const;
    }
    const connection = connections?.updateConnection(owner, target);
    if (!connection) return { status: 422, code: 'provider_authorization_required',
      reason: 'Reconnect the original Railway project to continue.' } as const;
    const additionsSubmitted = row.updateOperationId === review.id && row.maintenance?.action === 'update' &&
      row.maintenance.additionsSubmitted === true;
    const maintenance = { action: 'update', environment: 'production', revision: review.release.pin.sourceCommit!,
      packageReleaseId: review.release.id, ...(additionsSubmitted ? { additionsSubmitted } : {}) } as const;
    const next: InstallationJournal = { ...row, state: 'running', leaseUntil: leaseDeadline(), version: row.version + 1,
      updateOperationId: review.id, maintenance, events: row.updateOperationId === review.id ? row.events : [] };
    if (!await store.saveInstallationJournal(next)) {
      const winner = (await store.readWorkspaceReview(review.id, owner.personId))?.operation;
      return winner ? reply(review, winner) : { status: 409, reason: 'Another operation is changing this workspace' } as const;
    }
    const binding = !row.managedUpdateKey && makeUpdateBinding(row.id);
    const placement = { ...target, deploymentControl: 'hub_managed' as const,
      ...(binding ? { managedUpdateCredential: binding.material } : {}),
      ...(registration ? { hubSignInRegistration: registration.enrollment(row, maintenance.environment) } : {}),
      ...(bootstrap ? { identityAdministrator: await bootstrap.verifier(row, maintenance.environment, 'identity-admin') } : {}),
    };
    const reviewed = { ...maintenance, addServices: reviewedWorkspaceAdditions(review) };
    runInstallation(store, next, active, async (observer, beforeWrite, checkpoint) => {
      await connection.maintain(placement, {
        ...reviewed, ...(review.recipe ? { recipe: review.recipe } : {}),
        checkpointAddition: () => checkpoint(() => ({ maintenance: { ...maintenance, additionsSubmitted: true } })),
      }, observer, async () => {
        const membership = await store.getTeamMember(owner.teamId, owner.personId);
        if (!membership.ok || membership.value.role !== 'owner' || connections?.updateConnection(owner, target)?.maintain !== connection.maintain) {
          throw new Error('Reconnect the original Railway project to continue.');
        }
        await beforeWrite();
      });
      if (binding) return { managedUpdateKey: binding.publicKey };
    });
    return reply(review, next);
  }

  type ProvisioningRecord = {
    review: WorkspaceReview | DomainReview; owner: { teamId: string; personId: string }; existing: InstallationJournal | undefined;
  };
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
    if (!release && !review.recipe) return { status: 503 } as const;
    const currentPackage = review.release.id === release?.id && review.release.pin.recipeDigest === release.pin.recipeDigest;
    const savedRecipe = review.release.buildEvidence && review.recipe &&
      review.release.buildEvidence.digest === review.intent.packageEvidenceDigest &&
      review.recipe.profileDigest === review.release.buildEvidence.profileDigest &&
      'sha256:' + review.recipe.templateDigest === review.release.buildEvidence.recipeDigest &&
      review.recipe.revision === review.release.buildEvidence.sourceCommit && review.recipe.releaseTag === review.release.buildEvidence.releaseTag &&
      config.installation && replayRailwayInstaller(config.installation.configuration, review.recipe) ? review.recipe : undefined;
    if ('target' in review) {
      return currentPackage || savedRecipe ? update(review, owner, Boolean(existing))
        : { status: 412, reason: 'The offered package changed. Review the current release.' } as const;
    }
    const { sourceCommit, recipeDigest, images } = review.release.pin;
    const priorRecipe = !currentPackage && existing?.packageReleaseId === review.release.id && existing.revision === sourceCommit &&
      sourceCommit && recipeDigest && images
      ? { revision: sourceCommit, templateDigest: recipeDigest.slice('sha256:'.length), images } : undefined;
    const recipe = savedRecipe ?? priorRecipe;
    if (!currentPackage && (!recipe || !config.installation || !replayRailwayInstaller(config.installation.configuration, recipe))) {
      return { status: 412, reason: 'The offered package changed. Review the current release.' } as const;
    }
    if (!secret || !bootstrap) return { status: 503 } as const;
    const email = operator.claims.emailVerified ? operator.claims.email : undefined;
    if (!email || addressFingerprint(secret, owner.personId, email) !== review.ownerAddressFingerprint) {
      return { status: 412, reason: 'The verified owner address changed. Review the launch again.' } as const;
    }
    const { hostingConnectionId, providerWorkspace, name } = review.intent;
    const grant = connections?.grant(owner, hostingConnectionId, providerWorkspace);
    if (!grant?.recover) return { status: 422, reason: 'Reconnect the original Railway workspace to continue' } as const;
    const binding = !existing?.submitted.includes('production') && makeUpdateBinding(review.id);
    const row: InstallationJournal = {
      ...existing, ...(binding ? { managedUpdateKey: binding.publicKey } : {}), id: review.id, ...owner, name, workspaceId: providerWorkspace, provider: 'railway',
      revision: review.release.pin.sourceCommit!, packageReleaseId: review.release.id,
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
      id: row.id, deploymentControl: 'hub_managed', ...(binding ? { managedUpdateCredential: binding.material } : {}), ...(row.projectId ? { projectId: row.projectId } : {}),
      ...(row.projectCreateSubmitted ? { projectCreateSubmitted: true } : {}),
      ...(review.teamSlug ? { teamSlug: review.teamSlug } : {}),
      ...(recipe ? { recipe } : {}),
      submitted: row.submitted, verified: row.environments.map(({ name }) => name),
      firstSignIn: (environment) => bootstrap.verifier(row, environment),
      identityAdministrator: (environment) => bootstrap.verifier(row, environment, 'identity-admin'),
      ...(registration ? { hubSignInRegistration: (environment: InstallationJournal['requested'][number]) =>
        registration.enrollment(row, environment) } : {}),
      ...(config.marketplaceEnabled ? { marketplaceEnrollment: (projectId: string) => marketplaceEnrollmentPlacement(secret,
        { intentId: row.id, spokeId: projectId, hubTeamId: row.teamId, actorId: row.personId, hub: apiOrigin, ...(teamLabel ? { teamLabel } : {}) }) } : {}),
      observeApiOrigin: (environment, origin) => { if (environment === 'production') apiOrigins.set(environment, origin); },
      beforeWrite: (environment) => checkpoint((current) => environment
        ? { submitted: [...new Set([...current.submitted, environment])] } : {}),
      beforeProjectCreate: () => checkpoint(() => ({ projectCreateSubmitted: true })),
    }), apiOrigins);
    return reply(review, row);
  }

  async function apply(review: WorkspaceReview | DomainReview | WorkspaceRemovalReview, saved: StoredWorkspaceReview, operator: Operator) {
    if ('kind' in review && review.kind === 'workspace-removal') {
      if (operator.claims.clientId !== 'platfolio-web') return { status: 403 } as const;
      return removal.execute(review, saved, false);
    }
    if (!('kind' in review) && 'target' in review && review.managedUpdate) return { status: 403, reason: 'Approve this update from the private workspace.' } as const;
    if (saved.operation) return reply(review, saved.operation);
    if (Date.parse(saved.expiresAt) <= Date.now()) return { status: 412, reason: 'Review and approve the workspace change again' } as const;
    return provision({ review, owner: { teamId: saved.teamId, personId: saved.actorId }, existing: undefined }, operator);
  }

  const retry = bindProtectedOperation(contract, context, 'retryOperation', async ({ path, operator }) => {
    const saved = await store.readWorkspaceReview(String(path.operationId), operator.person.id);
    if (!saved?.operation) return { status: 404 };
    const review = saved.document as StoredReviewDocument;
    if ('kind' in review && review.kind === 'workspace-removal') {
      return operator.claims.clientId === 'platfolio-web' ? removal.execute(review, saved, true) : { status: 403 };
    }
    if ('kind' in review && review.kind !== 'domain') return { status: 404 };
    if (!('kind' in review) && 'target' in review && review.managedUpdate) return { status: 403, reason: 'Resume this update from the private workspace.' };
    const current = reply(review, saved.operation);
    if (!current.body.retryable) return current;
    return provision({ review, owner: { teamId: saved.teamId, personId: saved.actorId }, existing: saved.operation }, operator);
  });

  function hubUpdateReview(saved: StoredWorkspaceReview) {
    const review = saved.document as StoredReviewDocument;
    if (!saved.approvalId || saved.operation?.state !== 'ready' || saved.operation.removedAt || saved.managedUpdateSubmission ||
        'kind' in review || !('target' in review) || review.managedUpdate || review.installationId !== installationId ||
        review.actorId !== saved.actorId || review.teamId !== saved.teamId) return;
    return review;
  }

  function ownerCheckOperation(review: Extract<WorkspaceReview, { target: object }>, saved: StoredWorkspaceReview) {
    const result = reply(review, saved.operation!, saved.actorId);
    if (!('body' in result) || result.body.state !== 'succeeded') return result;
    return { ...result, body: { ...result.body, hubWorkspaceOwnerCheck: saved.completedAt ? 'confirmed' : 'awaiting_confirmation' } } as const;
  }

  function readHubUpdate(saved: StoredWorkspaceReview, interactive: boolean) {
    const review = hubUpdateReview(saved);
    return review && (saved.completedAt || interactive) ? ownerCheckOperation(review, saved) : undefined;
  }

  const confirmHubUpdate = bindProtectedOperation(contract, context, 'confirmHubWorkspaceUpdate', async ({ path, operator, body }) => {
    const saved = await store.readWorkspaceReview(String(path.operationId), operator.person.id);
    const review = saved && hubUpdateReview(saved);
    if (!saved?.approvalId || !review) return { status: 404 };
    const input = body as components['schemas']['ManagedWorkspaceUpdateVerification'];
    const { pin } = review.release;
    if (input.packageDigest !== pin.digest) return { status: 409, reason: 'The confirmation must match the applied package.' };
    if (saved.completedAt) {
      const completed = ownerCheckOperation(review, saved);
      return 'body' in completed ? { status: 200, body: completed.body } : { status: 409 };
    }
    const row = (await store.readTeamSpokeJournals(saved.teamId, saved.actorId))?.find(({ id }) => id === review.target.id);
    const production = row?.environments.find(({ name }) => name === 'production');
    if (!row || row.provider !== 'railway' || row.removedAt || row.state !== 'ready' || row.updateOperationId !== saved.id ||
        row.packageReleaseId !== review.release.id || row.projectId !== review.target.projectId ||
        row.workspaceId !== review.target.workspaceId || row.name !== review.target.name || !pin.sourceCommit ||
        production?.revision !== pin.sourceCommit || saved.operation?.version !== row.version) {
      return { status: 409, reason: 'The approved update is no longer the verified build on this workspace.' };
    }
    const site = workspaceServiceAddress(row, 'site')?.url;
    const api = workspaceServiceAddress(row, 'api')?.url;
    const identity = workspaceServiceAddress(row, 'identity')?.url;
    if (!site || !api || !identity) return { status: 422, reason: 'Verify the workspace addresses before confirming the update.' };
    const valid = (address: string) => {
      const url = URL.parse(address);
      return url?.protocol === 'https:' && url.origin === address;
    };
    if (![site, api, identity].every(valid)) return { status: 422, reason: 'The workspace must have verified HTTPS addresses.' };
    const identityAliases = row.domains?.filter((domain) => domain.service === 'identity' && domain.canonical)
      .map(({ host }) => 'https://' + host);
    const checks = installationPublicChecks({ origins: { site, api, identity }, revision: pin.sourceCommit, role: 'private',
      ...(identityAliases ? { identityAliases } : {}) }, request, 6000);
    if (!(await Promise.all(checks.map(({ read }) => read()))).every(Boolean)) {
      return { status: 422, reason: 'The spoke did not report the reviewed build and its HTTPS readiness checks. Check the workspace and retry.' };
    }
    const completed = await store.completeWorkspaceReview(saved.id, saved.actorId, saved.approvalId, new Date().toISOString());
    if (!completed) return { status: 409, reason: 'The workspace changed during verification. Refresh the operation and check the running build.' };
    const result = ownerCheckOperation(review, completed);
    return 'body' in result ? { status: 200, body: result.body } : { status: 409 };
  });

  const domainBindings = bindWorkspaceDomains(contract, context, installationId, siteOrigin, customDomainsEnabled, domains, reply);
  async function executeManaged(review: Extract<WorkspaceReview, { target: object }>, saved: StoredWorkspaceReview, retry: boolean) {
    if (!review.managedUpdate || !saved.managedUpdateSubmission || !saved.approvalId) return { status: 403 } as const;
    const owner = { teamId: saved.teamId, personId: saved.actorId };
    if ((await packages.get(owner, review.release.id, retry && Boolean(saved.operation)))?.release.pin.digest !== review.release.pin.digest) {
      return { status: 412, reason: 'The offered release changed or was withdrawn. Request a new review.' } as const;
    }
    return update(review, owner, retry && Boolean(saved.operation));
  }
  return { executeManaged, readHubUpdate, routes: [retry, confirmHubUpdate, ...domainBindings.routes], readers: [domainBindings.reader], apply, operation: reply, removal,
    domainPreview: domainBindings.routePreview,
    close() { for (const stop of active) stop(); } };
}
