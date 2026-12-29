import type { components } from '@platfolio/api-contract/product-types';
import { createHash, randomUUID } from 'node:crypto';
import { safeDestination } from './session.ts';
import type { PageInputs } from './page-inputs.d.ts';

type Model = components['schemas'];
type Decision = NonNullable<PageInputs['review']>['decision'];

// The server-rendered watcher and JSON status route must agree even if
// evidence changes while the operation remains in the same state.
export function operationRevision(operation: Model['Operation']) {
  const checks = operation.evidence.map(({ source, result, freshness, reference, link }) =>
    [source, result, freshness, reference, link]);
  const images = operation.action === 'build_source' ? operation.imagePreparation : undefined;
  return createHash('sha256').update(JSON.stringify([
    operation.state, operation.firstAdministrator, checks, images, operation.blockers,
    operation.retryable, operation.cancellable, operation.workspaceUpdate, operation.railwayAppRemoval,
  ])).digest('hex');
}

// Only join records returned by the authenticated client for this exact plan.
export function decisionRecord(
  plan: Model['Plan'],
  job: Model['Operation'] | undefined,
  team: Model['Team'],
  teams: Model['Team'][],
  progress: boolean,
  error?: string,
): Decision | undefined {
  const decision = plan.decision;
  if (!decision || plan.scope.teamId !== team.id || (progress && !job?.decisionSubject)) return;
  if (
    job &&
    (job.planId !== plan.id ||
      job.id !== decision.operationId ||
      job.action !== plan.action ||
      job.scope.teamId !== team.id ||
      job.scope.installationId !== plan.scope.installationId ||
      job.scope.appId !== plan.scope.appId ||
      job.scope.environment !== plan.scope.environment ||
      job.scope.spokeId !== plan.scope.spokeId)
  )
    return;
  const title = progress ? job!.decisionSubject! : decision.subject;
  const retry = decision.requester
    ? 'Retry readiness check'
    : plan.action === 'retain_release'
      ? 'Resume registry copy'
      : job?.state === 'waiting'
        ? 'Check again'
        : 'Retry verification';
  return {
    team,
    teams,
    record: {
      title,
      description: decision.target,
      plan,
      operation: job,
      revision: job && operationRevision(job),
      progress,
      error,
      requestKey: randomUUID(),
      agent: decision.requester,
      approved: decision.approved,
      note: decision.instruction,
      submit: decision.intent,
      retry,
      readOnly: team.role !== 'owner' ? 'Only a team owner can approve this request.' : undefined,
      cancel: safeDestination(
        decision.returnPath ?? null,
        '/dashboard/teams/' + encodeURIComponent(team.slug),
      ),
    },
  };
}

// Never join an operation from another scope to a submitted plan.
export function matchesSubmittedPlan(plan: Model['Plan'], job: Model['Operation']) {
  return job.id === plan.id && job.planId === plan.id && job.action === plan.action &&
    job.scope.installationId === plan.scope.installationId && job.scope.teamId === plan.scope.teamId &&
    job.scope.appId === plan.scope.appId && job.scope.environment === plan.scope.environment &&
    job.scope.spokeId === plan.scope.spokeId;
}
