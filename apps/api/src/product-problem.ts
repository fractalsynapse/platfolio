import { randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';

export type ProductProblem = components['schemas']['Problem'];
type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 412 | 422 | 429 | 503;

const knownErrors = {
  400: { code: 'invalid_request', title: 'Check the request and try again' },
  401: { code: 'authentication_required', title: 'Sign in to this installation' },
  403: { code: 'permission_denied', title: 'Your account does not have permission for this action' },
  404: { code: 'not_found', title: 'The requested page is unavailable' },
  409: { code: 'idempotency_conflict', title: 'The request conflicts with an existing record' },
  412: { code: 'precondition_failed', title: 'Refresh and review the current state before trying again' },
  422: { code: 'invalid_request', title: 'Review the request details and try again' },
  429: { code: 'rate_limited', title: 'This action was requested recently. Try again in a moment.' },
  503: { code: 'temporarily_unavailable', title: 'Platfolio could not load the result' },
} satisfies Record<ErrorStatus, { code: ProductProblem['code']; title: string }>;

export function describeProblem(status: ErrorStatus, title?: string, code?: ProductProblem['code']): ProductProblem {
  return { type: 'about:blank', ...knownErrors[status], ...(title ? { title } : {}),
    ...(code ? { code } : {}),
    status, requestId: randomUUID(), retryable: status === 503 };
}

export function productProblem(status: ErrorStatus, title?: string, code?: ProductProblem['code'], next?: ProductProblem['next']): Response {
  return Response.json({ ...describeProblem(status, title, code), ...(next ? { next } : {}) }, { status, headers: {
    'Cache-Control': 'no-store', 'Content-Type': 'application/problem+json',
    ...(status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {}),
  } });
}
