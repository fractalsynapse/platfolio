import { validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import type { SupportConfig } from '@platfolio/workspaces/support-config';
import { issueReporterGrant, registerSupportReporter, supportHostOrigins, supportProofDigest } from '../../control-plane/src/support-handoffs.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { productProblem } from './product-problem.ts';
import { operationPath, type Groups } from './public-operations.ts';

type Model = components['schemas'];
const rawToken = /^[A-Za-z0-9_-]{43}$/;
const time = () => new Date();
const nonce = /^[A-Za-z0-9_-]{32,120}$/;

export function bindFeedbackHandoffs(contract: ProductContract, context: KernelContext, support: SupportConfig | undefined,
  hubIssuer: string | undefined, fetchProvider = fetch) {
  if (support?.role !== 'private') return [];
  const project = support.id;
  const start = bindProtectedOperation(contract, context, 'beginFeedbackHandoff', async ({ operator, path, body }) => {
    const input = body as Model['SupportHandoff'];
    if (path.projectId !== project || input.projectId !== project || input.origin !== support.intakeOrigin) return { status: 404 };
    if (!nonce.test(input.frameNonce)) return { status: 400 };
    const reporter = await registerSupportReporter(context, support, operator.person.id, hubIssuer);
    const admitted = await issueReporterGrant(context, project, 'handoff', reporter, input.origin, time(), 120_000, input.frameNonce);
    return { status: 200, body: admitted };
  });

  const name = 'exchangeFeedbackHandoff';
  const operation = contract.operations.get(name)!;
  return [start, {
    method: operation.method, path: operationPath(contract.base, operation),
    async request(request: Request, params: Groups) {
      if (params.path.projectId !== project) return productProblem(404);
      const key = request.headers.get('Idempotency-Key') ?? '';
      const value: unknown = await request.json().catch(() => undefined);
      if (!/^[ -~]{16,160}$/.test(key) || !validateRequestBody(contract.api, name, value).ok) return productProblem(400);
      const input = value as Model['EmbedSessionRequest'];
      if (!rawToken.test(input.handoff) || !nonce.test(input.frameNonce) ||
          (input.issuer === 'private' ? input.origin !== support.intakeOrigin :
            input.origin === support.intakeOrigin && support.intakeOrigin !== support.hubOrigin)) return productProblem(404);
      try {
        if (!(await supportHostOrigins(context, support)).origins.includes(input.origin)) return productProblem(404);
        const at = time();
        let reporter: string | undefined;
        if (input.issuer === 'private') {
          const proof = await context.store.readSupportGrant({ digest: supportProofDigest(input.handoff, input.origin, input.frameNonce),
            projectId: project, purpose: 'handoff' }, at.toISOString(), input.origin);
          reporter = proof?.reporter;
        } else {
          const response = await fetchProvider(new URL('/api/v1/support/handoffs/redeem', support.hubApiOrigin), {
            method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
            headers: { Authorization: 'Bearer ' + support.publisherKey, 'Content-Type': 'application/json',
              'X-Platfolio-Support-Handoff': input.handoff },
            body: JSON.stringify({ projectId: project, origin: input.origin, frameNonce: input.frameNonce }),
          });
          if (response.status >= 500) return productProblem(503);
          const result: unknown = response.ok && await response.json().catch(() => undefined);
          if (result && typeof result === 'object' && 'reporter' in result &&
              typeof result.reporter === 'string' && /^[a-f0-9]{64}$/.test(result.reporter)) reporter = result.reporter;
        }
        if (!reporter) return productProblem(401);
        const settled = await issueReporterGrant(context, project, 'session', reporter, input.origin, at, 30 * 60_000);
        const body = { sessionCredential: settled.code, expiresAt: settled.expiresAt };
        return validateResponse(contract.api, name, 200, body).ok ? Response.json(body, { headers: { 'Cache-Control': 'no-store' } })
          : productProblem(503);
      } catch { return productProblem(503); }
    },
  }];
}
