import type { Model } from '../../nav/src/server/contracts.ts';
import type { World } from './world.ts';
import { entryOutcome } from './outcome.ts';
import { catalog } from '../../viewer/catalog/index.ts';
import { context } from '../runtime/session.ts';

// Persist a domain event only if the related record supports its outcome. Do
// not synthesize an event for an arbitrary route or for a later mutation.
export function receipt(w: World): Model['Event'] | undefined {
  if (w.services.requestResult && w.session.recentResult?.eventId===w.services.requestResult.id)
    return w.services.requestResult;
  if (w.triage.revisionResult && w.session.recentResult?.eventId===w.triage.revisionResult.id)
    return w.triage.revisionResult;
  if (w.commerce.paymentResult) return w.commerce.paymentResult;
  const run = context.getStore();
  if (!run || run.state !== w || w.writes.size) return;
  const entry = catalog.screens[run.screen];
  if (!entry?.url || entry.scenario !== w.scenario) return;
  const summary = entryOutcome(w);
  if (!summary) return;
  const link = new URL(entry.url, w.installation.origin);
  const slug = link.pathname.split('/')[3];
  const admin = link.pathname.startsWith('/dashboard/administration');
  const team = w.teams.find((t) => t.slug === (admin ? 'product-engineering' : slug) && t.role === 'owner');
  if (!team || (admin && !w.owner)) return;
  const recordedAt = '2026-12-26T15:24:00Z';
  return {
    id: 'result-' + w.scenario,
    actor: w.session.subjectId,
    recordedAt,
    type: 'action_completed',
    target: { installationId: w.installation.id, teamId: team.id },
    summary,
    link: { rel: 'result', href: link.href },
    evidence: { source: 'platfolio', result: 'verified', freshness: 'current', observedAt: recordedAt },
  };
}
