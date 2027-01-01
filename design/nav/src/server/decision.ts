import { operationRevision } from '../../../../apps/web/src/server/decision.ts';
import { planSubject, reviewSubject } from '../../../fixtures/operations/decision-context.ts';
import {orderedTeams} from '../../../../apps/web/src/server/team.ts';
import type { AstroGlobal } from 'astro';
import { randomUUID } from 'node:crypto';
import { current } from '../../../fixtures/runtime/session.ts';
import { productClient } from '../../../fixtures/operations/product.ts';
import { decisions } from '../../../fixtures/scenarios/decisions.ts';
import { catalog } from '../../../viewer/catalog/index.ts';

export async function decisionPage(Astro: Pick<AstroGlobal, 'request' | 'redirect'>, progress: boolean) {
  const { state, screen } = current();
  const change = state.change;
  if (!change?.decision) return new Response(null, { status: 404 });
  const { id, phase, note } = change.decision;

  const client = productClient();
  const path = { planId: id };
  const { data: plan } = await client.GET('/plans/{planId}', { params: { path } });
  const team = state.teams.find((t) => t.id === plan?.scope.teamId);
  if (!plan || !team) return new Response('This plan is unavailable.', { status: 404 });
  const record = 'record' in change.decision ? change.decision.record : decisions[change.decision.id];
  const agent = id.startsWith('mcp-') ? 'Deployment assistant · GR-061' : undefined;
  const confirmation =
    plan.action === 'remove_private_workspace'
      ? 'Studio Sandbox'
      : plan.action === 'remove'
        ? 'workbench/staging'
        : undefined;
  const opPath = { operationId: change.operation?.id ?? id };
  const resultPath = '/dashboard/operations/' + id;
  let error: string | undefined;
  if (Astro.request.method === 'POST') {
    const form = await Astro.request.formData();
    const header = { 'Idempotency-Key': String(form.get('requestKey')) };
    if (progress) {
      const params = { path: opPath, header };
      const outcome =
        form.get('action') === 'cancel'
          ? await client.POST('/operations/{operationId}/cancellation', { params })
          : await client.POST('/operations/{operationId}/retries', { params });
      if (outcome.data) return Astro.redirect(resultPath, 303);
      error = outcome.error?.title ?? 'This operation cannot be updated.';
    } else if (confirmation && form.get('removeTarget') !== confirmation) {
      error = 'Enter the exact target name before removing it.';
    } else if (!change.approval) {
      const digest = String(form.get('digest'));
      const params = { path, header };
      const approval = await client.POST('/plans/{planId}/approvals', { params, body: { digest } });
      if (approval.data) {
        if (agent) return Astro.redirect('/dashboard/changes/' + id, 303);
        const applied = await client.POST('/plans/{planId}/applications', {
          params,
          body: { digest, approvalId: approval.data.id },
        });
        if (applied.data) return Astro.redirect('/dashboard/operations/'+encodeURIComponent(applied.data.id), 303);
        error = applied.error?.title;
      } else error = approval.error?.title;
    }
  }
  const operation =
    change.operation && (await client.GET('/operations/{operationId}', { params: { path: opPath } })).data;
  if (progress && !operation) return new Response('This operation is unavailable.', { status: 404 });
  if (progress && operation && Astro.request.headers.get('accept') === 'application/json') {
    return Response.json({
      working: ['queued', 'applying', 'verifying'].includes(operation.state),
      ready: operation.state === 'succeeded',
      revision: operationRevision(operation),
      checks: operation.evidence.length,
      verified: operation.evidence.filter((e) => e.result === 'verified').length,
    });
  }
  const entry = catalog.screens[screen]!;
  const title = change.summary
    ? progress
      ? change.summary
      : plan.decision?.subject ?? record.submit
    : progress
      ? operation?.decisionSubject ?? record.target
      : entry.page === 'review-plan' && !change.approval
        ? reviewSubject(screen,change.decision)
        : entry.page === 'operation' ? planSubject(change.decision.id) : 'Review change';
  const retry = agent
    ? 'Retry readiness check'
    : plan.action === 'retain_release'
      ? 'Resume registry copy'
      : operation?.state === 'waiting'
        ? 'Check again'
        : 'Retry verification';

  return {
    title,
    team,
    teams: orderedTeams(state.teams),
    record: {
      title,
      description: change.summary ?? record.target,
      plan,
      operation,
      revision: operation && operationRevision(operation),
      progress,
      error,
      approved: Boolean(change.approval),
      requestKey: randomUUID(),
      agent,
      confirmation,
      retry,
      note: !change.summary && ['ready', 'entered', 'confirm', 'approved'].includes(phase) ? note : undefined,
      readOnly: team.role === 'member' ? 'Only a team owner can approve this request.' : undefined,
      submit: record.submit,
      cancel: 'back' in change.decision ? change.decision.back : '/dashboard/teams/' + team.slug,
    },
  };
}
