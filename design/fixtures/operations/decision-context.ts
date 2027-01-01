import { catalog } from '../../viewer/catalog/index.ts';
import { context } from '../runtime/session.ts';
import { decisions, decisionScenarios, gatewayDecision } from '../scenarios/decisions.ts';
import type { Model } from '../../nav/src/server/contracts.ts';
import type { World } from '../entities/world.ts';

// The plan retains its original subject after approval, even when opened
// from an operation or a recovery screen instead of the review form.
export function planSubject(id: string) {
  return Object.values(catalog.screens).find(screen =>
    screen.page === 'review-plan' && screen.scenario === 'review-' + id &&
    screen.url === '/dashboard/changes/' + encodeURIComponent(id))?.title ?? 'Review change';
}

// A session keeps its entry bookmark after a blocker clears. The subject
// follows the service's current plan, not the historical blocked heading.
export function reviewSubject(screen: string, seed: NonNullable<NonNullable<World['change']>['decision']>) {
  // An ownership transfer or a changed staging pin can arrive while
  // another page is open. Attribute the review to the live decision.
  const redeployReview=seed.id==='mcp-redeploy-studio-web-staging' &&
    (seed.phase==='member' || seed.phase==='blocked') ?
    Object.values(catalog.screens).filter(s=>s.page==='review-plan' &&
      s.url==='/dashboard/changes/'+seed.id &&
      decisionScenarios[s.scenario as keyof typeof decisionScenarios]===seed) : [];
  if (redeployReview.length===1) return redeployReview[0]!.title;
  const entry=catalog.screens[screen];
  const initial=decisionScenarios[entry?.scenario as keyof typeof decisionScenarios];
  return initial?.phase==='blocked' && initial.id===seed.id && seed.phase==='review'
    ? planSubject(seed.id) : entry!.title;
}

export function recordedDecision(w: World) {
  const change = w.change;
  const seed = change?.decision;
  // An independent operation may arrive while a different page is open.
  // Resolve its subject from the actual stored decision and worker phase.
  const incident=change && seed && w.incidentPlans.get(change.plan.id)===change &&
    change.notified;
  const received=incident ? Object.entries(catalog.screens).filter(([,s])=>
    s.page===(change.operation?'operation':'review-plan') &&
    decisionScenarios[s.scenario as keyof typeof decisionScenarios]===seed) : [];
  const selected=received.length===1?received[0]:undefined;
  if (
    !change ||
    !seed ||
    w.scenario === 'managed' ||
    ((change.plan.action==='rollback_images' ||
      ['worker-restored','worker-recovered','worker-checkpoint'].includes(change.plan.id)) &&
      w.incidentPlans.get(change.plan.id)===change) ||
    gatewayDecision(selected?.[1].scenario ?? w.scenario,w.change?.plan.action) ||
    change.plan.publication?.taggedCompose ||
    (change.plan.action === 'redeploy' && change.plan.expected)
  )
    return;
  const record = 'record' in seed ? seed.record : decisions[seed.id];
  const entry = selected?.[1] ?? catalog.screens[context.getStore()?.screen ?? ''];
  const job = change.operation;
  const decision: NonNullable<Model['Plan']['decision']> = {
    // The offer summary describes the target. Keep the review title distinct
    // from its submit button when arriving from a seller's saved draft.
    subject: change.summary
      ? change.plan.action==='activate_offer' ? planSubject(seed.id) : record.submit
      : (entry?.page === 'review-plan' || (entry && seed.id==='mcp-redeploy-studio-web-staging' && seed.phase==='blocked')) && !change.approval
        ? reviewSubject(selected?.[0] ?? context.getStore()!.screen,seed)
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
  // Derive the title from the worker's actual record and stage. A phase
  // shared by several scenarios cannot identify a specific result.
  const matching = job && entry?.page==='review-plan' ? Object.values(catalog.screens).filter(s=>{
    const record=decisionScenarios[s.scenario as keyof typeof decisionScenarios];
    return s.page==='operation' && record?.id===job.planId && record?.phase===job.state &&
      s.url==='/dashboard/operations/'+encodeURIComponent(job.id);
  }) : [];
  // One stage can have distinct records (initial probe and resumed probe).
  // Match actual worker evidence independently of the entry bookmark.
  const observations=entry && job && job.id==='mcp-redeploy-studio-web-staging' ?
    Object.values(catalog.screens).filter(s=>{
      const record=decisionScenarios[s.scenario as keyof typeof decisionScenarios];
      return s.page==='operation' && record?.id===job.planId && record.phase===job.state &&
        record.note && (job.evidence.some(e=>e.source==='application' && e.reference===record.note) ||
                        job.blockers.some(b=>b.message===record.note));
    }) : [];
  const decisionSubject =
    change.summary ?? (observations.length===1 ? observations[0]!.title : undefined) ??
    (entry?.page === 'operation' && job?.state === seed.phase ? entry.title : matching.length===1 ? matching[0]!.title : record.target);
  return { decision, decisionSubject };
}
