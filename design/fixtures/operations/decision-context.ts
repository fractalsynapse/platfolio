import { catalog } from '../../viewer/catalog/index.ts';
import { context } from '../runtime/session.ts';
import { decisions, gatewayDecision } from '../scenarios/decisions.ts';
import type { Model } from '../../nav/src/server/contracts.ts';
import type { World } from '../entities/world.ts';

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
        : 'Review change',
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
