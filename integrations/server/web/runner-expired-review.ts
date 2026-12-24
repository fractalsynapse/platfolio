import { runnerAction, type SessionSubject } from '../../../packages/web-session/src/runner-continuation.ts';

export async function runnerPlanContinuation(request: Request, path: string, session: SessionSubject) {
  const review = /^\/dashboard\/changes\/([a-zA-Z0-9-]{1,128})$/.exec(path);
  if (!review || request.method !== 'POST' ||
      request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded') return;
  const form = await request.formData().catch(() => undefined);
  if (!form || form.has('action') ||
      form.getAll('digest').length !== 1 || form.getAll('continuationTeam').length !== 1 ||
      form.getAll('requestKey').length !== 1 || form.getAll('continuationKind').length > 1) return;
  const rollout = form.get('continuationKind') === 'rollout';
  const intent = runnerAction.safeParse({
    operation: 'approvePlan', path: { planId: review[1] }, teamId: form.get('continuationTeam'), key: form.get('requestKey'),
    body: { digest: form.get('digest'), ...(rollout ? { acceptedAcmeAgreements: form.getAll('acmeAgreement') } : {}) },
    combinedPlan: rollout ? 'rollout' : 'operation',
  });
  if (intent.success && typeof intent.data.body.digest === 'string' && /^(?:sha256:)?[a-f0-9]{64}$/.test(intent.data.body.digest)) {
    return { session, intent: intent.data };
  }
}
