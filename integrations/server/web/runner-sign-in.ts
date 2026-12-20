import { runnerAction, type RunnerAction } from '../../../packages/web-session/src/runner-continuation.ts';
import { startSignIn, sessionUnavailable, safeDestination } from '../../../apps/web/src/server/session.ts';
import type { RunnerSignInContext } from './runner-action-resume.ts';

export function confirmRunnerAction(page: RunnerSignInContext, teamId: string, operation: RunnerAction['operation'],
  path: Record<string, string>, key: string, body: unknown, combinedPlan?: RunnerAction['combinedPlan']) {
  const { identity, browserOrigin } = page.locals;
  if (identity.state !== 'authenticated') return sessionUnavailable();
  const intent = runnerAction.safeParse({ operation, path, teamId, key, body, ...(combinedPlan ? { combinedPlan } : {}) });
  if (!intent.success) return new Response('Review the current runner action and try again.', { status: 400, headers: { 'Cache-Control': 'no-store' } });
  const { installationId, issuer, subjectId } = identity.session;
  const destination = safeDestination(page.url.pathname + page.url.search);
  return startSignIn(page.cookies, browserOrigin, destination, true, {
    localOnly: true, runnerContinuation: { session: { installationId, issuer, subjectId }, intent: intent.data },
  });
}
