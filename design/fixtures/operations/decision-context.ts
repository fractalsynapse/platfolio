import { catalog } from '../../viewer/catalog/index.ts';
import { context } from '../runtime/session.ts';
import { decisions, gatewayDecision } from '../scenarios/decisions.ts';
import type { Model } from '../../nav/src/server/contracts.ts';
import type { World } from '../entities/world.ts';

// The plan retains its original subject after approval, even when opened
// from an operation or a recovery screen instead of the review form.
export function planSubject(id: string) {
  return Object.values(catalog.screens).find(screen =>
    screen.page === 'review-plan' && screen.scenario === 'review-' + id &&
    screen.url === '/dashboard/changes/' + encodeURIComponent(id))?.title ?? 'Review change';
}

export function recordedDecision(w: World) {
  const change = w.change;
  const seed = change?.decision;
  if (
    !change ||
    !seed ||
    w.scenario === 'managed' ||
    gatewayDecision(w.scenario) ||
    change.plan.publication?.taggedCompose ||
    (change.plan.action === 'redeploy' && change.plan.expected)
  )
    return;
  const record = 'record' in seed ? seed.record : decisions[seed.id];
  const entry = catalog.screens[context.getStore()?.screen ?? ''];
  const job = change.operation;
  const decision: NonNullable<Model['Plan']['decision']> = {
    subject: change.summary
      ? record.submit
      : entry?.page === 'review-plan' && !change.approval
        ? entry.title
        : entry?.page === 'operation' ? planSubject(seed.id) : 'Review change',
    target: change.summary ?? record.target,
    intent: record.submit,
    approved: !!change.approval,
    ...('back' in seed && { returnPath: seed.back }),
    ...(seed.id.startsWith('mcp-') && { requester: 'Deployment assistant · GR-061' }),
    ...(!change.summary &&
      ['ready', 'entered', 'confirm', 'approved'].includes(seed.phase) && { instruction: seed.note }),
    ...(job && { operationId: job.id }),
  };
  const decisionSubject =
    change.summary ??
    (entry?.page === 'operation' && job?.state === seed.phase ? entry.title : record.target);
  return { decision, decisionSubject };
}
