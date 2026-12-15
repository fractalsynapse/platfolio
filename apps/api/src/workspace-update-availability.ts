import { createHash } from 'node:crypto';
import { validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { customerLaunch, type BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { bootstrapDisclosureExpiry } from '@platfolio/workspaces/bootstrap';
import { managedUpdateClient, managedUpdateSelectionDigest, readManagedUpdateCredential, updateDigest } from '@platfolio/workspaces/managed-update-proof';
import { installationDeploymentControlVariable, managedUpdateCredentialVariable } from '../../../packages/contracts/src/installation-provider.ts';
import type { StoredWorkspaceReview } from '../../../packages/contracts/src/workspace-review.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import type { Operator } from './operator.ts';

type Schemas = components['schemas'];
type Availability = Schemas['WorkspaceUpdateAvailability'];
type Plan = Schemas['Plan'];
type Operation = Schemas['Operation'];
export type LocalWorkspaceUpdateReview = {
  kind: 'managed-update-local'; plan: Plan; binding: string; appPins: string;
};
const now = () => new Date().toISOString();

export function bindWorkspaceUpdateAvailability(contract: ProductContract, context: KernelContext, config: BootConfig, env: NodeJS.ProcessEnv,
  installationId: string, siteOrigin: string, request: typeof fetch) {
  const { store } = context;
  const teamId = config.customerLaunch?.teamId;
  const version = config.build.version;
  const provenance = env[installationDeploymentControlVariable];
  const settings = provenance === 'hub_managed' && readManagedUpdateCredential(env[managedUpdateCredentialVariable]);
  const peer = settings ? managedUpdateClient(settings, installationId, request) : undefined;
  const prefix = contract.base + '/managed-spoke-updates';
  const worker = config.customerLaunch && customerLaunch(config.customerLaunch, request);
  const route = (section: string, id: string) => new URL('/dashboard/' + section + '/' + encodeURIComponent(id), siteOrigin).href;
  let last: Pick<Availability, 'installed' | 'lastCheckedAt'> | undefined;

  async function owns(personId: string) {
    const member = teamId && await store.getTeamMember(teamId, personId);
    return member && member.ok && member.value.role === 'owner';
  }

  async function interactive(operator: Operator) {
    return operator.claims.clientId === 'platfolio-web' && operator.claims.issuer === config.issuer && await owns(operator.person.id);
  }

  async function appPins() {
    const pins = [];
    for (const app of await store.listAppDrafts(teamId!)) {
      for (const environment of await store.listAppEnvironments(teamId!, app.id)) {
        const deployment = await store.latestAppDeployment({ teamId: teamId!, appId: app.id, environment: environment.name });
        if (deployment?.observed?.length) pins.push([app.id, environment.name,
          deployment.observed.map(({ service, digest }) => [service, digest]).sort(([a], [b]) => a!.localeCompare(b!))]);
      }
    }
    return updateDigest(pins.sort(([a, x], [b, y]) => String(a).localeCompare(String(b)) || String(x).localeCompare(String(y))));
  }

  async function discovery() {
    const value = await peer?.(prefix, 'GET');
    if (value?.status !== 200 || !validateResponse(contract.api, 'getManagedWorkspaceUpdates', 200, value.body).ok) return;
    const status = value.body as Availability;
    if (status.deploymentControl !== 'hub_managed' || (status.status !== 'up_to_date' && status.status !== 'update_available')) return;
    last = { ...(status.installed ? { installed: status.installed } : {}), ...(status.lastCheckedAt ? { lastCheckedAt: status.lastCheckedAt } : {}) };
    return status;
  }

  async function availability(personId: string): Promise<Availability> {
    const installed = version ? { installedVersion: version } : {};
    if (provenance === 'repository_ci') return { ...installed, deploymentControl: 'repository_ci', status: 'repository_ci' };
    if (provenance !== 'hub_managed') return { ...installed, deploymentControl: 'unverified', status: 'unverified' };
    if (!peer || !teamId) return { ...installed, deploymentControl: 'hub_managed', status: 'binding_required' };
    const [found, active] = await Promise.all([discovery(), store.latestLocalWorkspaceUpdate(teamId, personId)]);
    const status: Availability = found ?? { deploymentControl: 'hub_managed', status: 'hub_unavailable', ...last, ...installed };
    return active ? { ...status, operation: { rel: 'operation', href: route('operations', active.id) } } : status;
  }

  const reader = bindOperatorReader(contract, context, 'getWorkspaceUpdates', async (personId) =>
    await owns(personId) ? { status: 200, body: await availability(personId) } : { status: 403 });

  function matches(review: LocalWorkspaceUpdateReview) {
    return settings && review.binding === settings.binding && review.plan.scope.installationId === installationId &&
      review.plan.scope.spokeId === settings.binding && review.plan.scope.teamId === teamId;
  }

  function validHubLink(link: Schemas['Link'] | undefined, section: string, id: string) {
    return link && settings && link.href === new URL('/dashboard/' + section + '/' + id, settings.site).href ? link : undefined;
  }

  const preview = bindProtectedOperation(contract, context, 'planWorkspaceUpdate', async ({ operator, body, headers }) => {
    if (!await interactive(operator)) return { status: 403 };
    if (!peer || !settings || !teamId) return { status: 409, reason: 'This workspace does not have a Hub-managed update connection.' };
    const input = body as Schemas['WorkspaceUpdateSelection'];
    const key = updateDigest([installationId, operator.person.id, headers.get('Idempotency-Key')]).slice(7);
    const intentDigest = managedUpdateSelectionDigest(input);
    const existing = await store.findWorkspaceReviewByRequest(teamId, operator.person.id, key);
    if (existing && existing.intentDigest !== intentDigest) return { status: 409 };
    const saved = await peer(prefix + '/plans', 'POST', key, input);
    if (saved?.status !== 201 || !validateResponse(contract.api, 'planManagedWorkspaceUpdate', 201, saved.body).ok) {
      return saved?.status === 409 ? { status: 409, reason: 'The installed or offered release changed. Check for updates again.' } : { status: 503 };
    }
    const plan = saved.body as Plan;
    const details = plan.workspaceUpdate;
    if (!details || plan.scope.spokeId !== settings.binding || plan.action !== 'update_private_workspace' ||
        details.target.projectId !== installationId || details.installed.packageDigest !== input.expectedPackageDigest ||
        details.installed.releaseId !== input.expectedReleaseId || details.proposed.releaseId !== input.releaseId ||
        details.proposed.packageDigest !== input.packageDigest || details.proposed.recipeDigest !== input.recipeDigest ||
        details.proposed.buildEvidenceDigest !== input.buildEvidenceDigest ||
        plan.expected?.digest !== input.expectedPackageDigest || plan.proposed?.digest !== input.packageDigest ||
        plan.proposed.releaseId !== input.releaseId || plan.proposed.recipeDigest !== input.recipeDigest ||
        !/^[0-9a-f-]{36}$/.test(plan.id)) return { status: 503 };
    const { reconnectRailway, ...exact } = details;
    const continuation = validHubLink(reconnectRailway, 'changes', plan.id);
    if (reconnectRailway && !continuation) return { status: 503 };
    const local: Plan = { ...plan, scope: { installationId, teamId, spokeId: settings.binding, environment: 'production' },
      workspaceUpdate: { ...exact, ...(continuation ? { reconnectRailway: continuation } : {}) },
      evidence: [], review: { rel: 'review', href: route('changes', plan.id) } };
    const document: LocalWorkspaceUpdateReview = {
      kind: 'managed-update-local', plan: local, binding: settings.binding,
      appPins: existing ? (existing.document as LocalWorkspaceUpdateReview).appPins : await appPins(),
    };
    const recorded = existing ?? await store.reserveWorkspaceReview({ id: local.id, teamId, actorId: operator.person.id,
      requestKey: key, intentDigest, digest: local.digest, expiresAt: local.expiresAt, document });
    return recorded ? { status: 201, body: local, location: local.review!.href } : { status: 409 };
  });

  async function authenticatedPlan(review: LocalWorkspaceUpdateReview, saved: StoredWorkspaceReview, operator: Operator | undefined) {
    if (!operator || !matches(review) || !await interactive(operator)) return { status: 404 } as const;
    const list = Date.parse(saved.expiresAt) > Date.now() ? await discovery() : undefined;
    const plan = review.plan;
    const valid = list?.installed?.packageDigest === plan.expected?.digest &&
      list?.releases?.some(({ packageDigest, releaseId }) => packageDigest === plan.proposed?.digest && releaseId === plan.proposed?.releaseId);
    if (!valid && !saved.managedUpdateSubmission) {
      return { status: 200, body: { ...plan, blockers: [{ code: list ? 'precondition_failed' : 'temporarily_unavailable',
        message: list ? 'The installed or offered release changed. Check for updates again.' : 'Platfolio could not verify this review with the Hub.' }] } } as const;
    }
    // The Hub can refresh a Railway blocker under the same signed plan ID and digest.
    if (!saved.approvalId && plan.workspaceUpdate?.reconnectRailway && peer) {
      const details = plan.workspaceUpdate;
      const input = { expectedReleaseId: details.installed.releaseId, expectedPackageDigest: details.installed.packageDigest,
        releaseId: details.proposed.releaseId, packageDigest: details.proposed.packageDigest, recipeDigest: details.proposed.recipeDigest,
        ...(details.proposed.buildEvidenceDigest ? { buildEvidenceDigest: details.proposed.buildEvidenceDigest } : {}) };
      const current = await peer(prefix + '/plans', 'POST', saved.requestKey, input);
      if (current?.status === 201 && validateResponse(contract.api, 'planManagedWorkspaceUpdate', 201, current.body).ok) {
        const next = current.body as Plan;
        if (next.id === plan.id && next.digest === plan.digest && !next.blockers.length && !next.workspaceUpdate?.reconnectRailway) {
          const { reconnectRailway: _link, ...target } = details;
          return { status: 200, body: { ...plan, blockers: [], workspaceUpdate: target } } as const;
        }
      }
    }
    return { status: 200, body: plan } as const;
  }

  async function canApprove(review: LocalWorkspaceUpdateReview, saved: StoredWorkspaceReview, operator: Operator) {
    if (!matches(review) || !await interactive(operator)) return { status: 404 } as const;
    if (!bootstrapDisclosureExpiry(operator.claims.authenticatedAt, Date.now())) {
      return { status: 403, code: 'verification_required', reason: 'Confirm local owner sign-in to approve this update.' } as const;
    }
    const plan = await authenticatedPlan(review, saved, operator);
    if (plan.status !== 200 || plan.body.blockers.length) return { status: 422, reason: 'Resolve the review blocker before approving.' } as const;
  }

  function operationView(review: LocalWorkspaceUpdateReview, remote: Operation): Operation | undefined {
    if (!settings || remote.id !== review.plan.id || remote.scope.spokeId !== settings.binding ||
        remote.action !== 'update_private_workspace' || remote.before?.digest !== review.plan.expected?.digest ||
        remote.observed && remote.observed.digest !== review.plan.proposed?.digest || !remote.workspaceUpdate) return;
    const { hubProgress, reconnectRailway, phase } = remote.workspaceUpdate;
    const href = route('operations', remote.id);
    const progress = validHubLink(hubProgress, 'operations', remote.id);
    const continuation = validHubLink(reconnectRailway, 'operations', remote.id);
    if (reconnectRailway && !continuation) return;
    return { ...remote, scope: review.plan.scope, link: { rel: 'operation', href },
      evidence: remote.evidence.filter(({ link }) => !link), workspaceUpdate: { phase,
        ...(progress ? { hubProgress: progress } : {}), ...(continuation ? { reconnectRailway: continuation } : {}) } };
  }

  const operationPath = (id: string) => prefix + '/operations/' + encodeURIComponent(id);
  async function readOperation(review: LocalWorkspaceUpdateReview, saved: StoredWorkspaceReview, personId: string, browser: boolean) {
    if (!browser || !matches(review) || !saved.managedUpdateSubmission || !await owns(personId)) return;
    if (saved.managedUpdateSubmission.rejectedAt) {
      return { id: saved.id, planId: saved.id, scope: review.plan.scope, action: review.plan.action, state: 'failed',
        createdAt: saved.managedUpdateSubmission.submittedAt, evidence: [],
        blockers: [{ code: 'precondition_failed', message: 'The reviewed update changed. Check for updates and open a fresh review.' }],
        link: { rel: 'operation', href: route('operations', saved.id) }, retryable: false, cancellable: false,
        workspaceUpdate: { phase: 'needs_attention' },
      } satisfies Operation;
    }
    const remote = await peer?.(operationPath(saved.id), 'GET');
    if (remote?.status === 200 && validateResponse(contract.api, 'getManagedWorkspaceUpdateOperation', 200, remote.body).ok) {
      const view = operationView(review, remote.body as Operation);
      if (view) {
        if (view.state === 'succeeded' && saved.approvalId) await store.finishManagedWorkspaceUpdate(saved.id, personId, saved.approvalId, now());
        return view;
      }
    }
    const href = route('operations', saved.id);
    return { id: saved.id, planId: saved.id, scope: review.plan.scope, action: review.plan.action, state: 'uncertain',
      createdAt: saved.managedUpdateSubmission.submittedAt, evidence: [],
      blockers: [{ code: 'temporarily_unavailable', message: 'The Hub has not confirmed this operation. Resume the saved update.' }],
      link: { rel: 'operation', href }, retryable: true, cancellable: false,
      workspaceUpdate: { phase: 'needs_attention' },
    } satisfies Operation;
  }

  async function apply(review: LocalWorkspaceUpdateReview, saved: StoredWorkspaceReview, operator: Operator, retryKey?: string) {
    if (!peer || !matches(review) || !await interactive(operator) || !saved.approvalId || !saved.approvedAt) return { status: 403 } as const;
    if (retryKey && !saved.managedUpdateSubmission) return { status: 404 } as const;
    if (saved.managedUpdateSubmission?.rejectedAt) return { status: 409, reason: 'Open a fresh review for this workspace.' } as const;
    if (!saved.managedUpdateSubmission && saved.approvedAt && !bootstrapDisclosureExpiry(operator.claims.authenticatedAt, Date.now())) {
      return { status: 403, code: 'verification_required', reason: 'Confirm local owner sign-in to approve this update.' } as const;
    }
    const proof: Schemas['ManagedWorkspaceUpdateApproval'] = {
      digest: saved.digest, approvalId: saved.approvalId, actorRef: createHash('sha256').update(installationId + '\0' + saved.actorId).digest('hex'),
      approvedAt: saved.approvedAt, approvalExpiresAt: saved.expiresAt,
    };
    const recorded = saved.managedUpdateSubmission ? saved : await store.submitManagedWorkspaceUpdate(saved.id, saved.actorId,
      saved.approvalId, { submittedAt: now(), intentDigest: updateDigest(proof).slice(7) });
    if (!recorded) return { status: 409, reason: 'Review and approve the workspace update again.' } as const;
    const requestKey = updateDigest(['apply', saved.id, saved.approvalId]).slice(7);
    let remote = retryKey ? await peer(operationPath(saved.id) + '/retries', 'POST',
      updateDigest(['retry', saved.id, retryKey]).slice(7)) : undefined;
    if (!retryKey || remote?.status === 404) {
      remote = await peer(prefix + '/plans/' + saved.id + '/applications', 'POST', requestKey, proof);
    }
    if (remote?.status === 409) {
      const current = await peer(operationPath(saved.id), 'GET');
      if (current?.status === 200 && validateResponse(contract.api, 'getManagedWorkspaceUpdateOperation', 200, current.body).ok) {
        const operation = operationView(review, current.body as Operation);
        if (operation?.workspaceUpdate?.phase === 'applying' || operation?.workspaceUpdate?.phase === 'awaiting_owner_check' ||
            operation?.workspaceUpdate?.phase === 'verified') {
          return { status: 202, body: operation, location: operation.link.href } as const;
        }
      }
      await store.rejectLocalWorkspaceUpdate(saved.id, operator.person.id, now());
      return { status: 409, reason: 'The installed or offered release changed. Open a fresh review.' } as const;
    }
    const view = remote?.status === 202 && validateResponse(contract.api, 'applyManagedWorkspaceUpdate', 202, remote.body).ok
      ? operationView(review, remote.body as Operation) : await readOperation(review, recorded, operator.person.id, true);
    return view ? { status: 202, body: view, location: view.link.href } as const : { status: 503 } as const;
  }

  const verify = bindProtectedOperation(contract, context, 'verifyWorkspaceUpdate', async ({ operator, path, headers }) => {
    if (!peer || !worker || !await interactive(operator)) return { status: 403 };
    const saved = await store.readWorkspaceReview(String(path.operationId), operator.person.id);
    const review = saved?.document as LocalWorkspaceUpdateReview | undefined;
    if (!saved?.approvalId || !review || review.kind !== 'managed-update-local' || !matches(review)) return { status: 404 };
    const operation = await readOperation(review, saved, operator.person.id, true);
    if (operation?.state === 'succeeded') return { status: 200, body: operation };
    const version = review.plan.workspaceUpdate?.proposed.version;
    if (operation?.workspaceUpdate?.phase !== 'awaiting_owner_check' || operation.observed?.sourceCommit !== config.build.commit ||
        (version && !version.startsWith('Build ') && version !== config.build.version) || !operation.observed?.digest) {
      return { status: 409, reason: 'Wait for the private workspace to report the reviewed release.' };
    }
    const storage = await worker.call('setup', { vaultOnly: true });
    if (!storage.ok || (storage.body as { openBao?: string } | null)?.openBao !== 'ready') return { status: 422, reason: 'Check Vault readiness and try again.' };
    if (review.appPins !== await appPins()) return { status: 409, reason: 'An existing app pin changed. Verify the affected deployment before completing the update.' };
    const proof: Schemas['ManagedWorkspaceUpdateVerification'] = {
      packageDigest: operation.observed.digest, localOwnerAccess: true, vaultReady: true, appPinsRetained: true,
    };
    const key = updateDigest(['verify', saved.id, headers.get('Idempotency-Key')]).slice(7);
    const remote = await peer(operationPath(saved.id) + '/verifications', 'POST', key, proof);
    if (remote?.status !== 200 || !validateResponse(contract.api, 'verifyManagedWorkspaceUpdate', 200, remote.body).ok) return { status: 503 };
    const confirmed = operationView(review, remote.body as Operation);
    if (!confirmed || confirmed.state !== 'succeeded') return { status: 503 };
    await store.finishManagedWorkspaceUpdate(saved.id, operator.person.id, saved.approvalId, now());
    return { status: 200, body: confirmed };
  });

  return { reader, routes: [preview, verify], authenticatedPlan, canApprove, apply, readOperation };
}
