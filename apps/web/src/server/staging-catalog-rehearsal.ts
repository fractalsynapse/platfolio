import type { components } from '@platfolio/api-contract/product-types';
import { stagingCatalogNamespace } from '../../../../packages/integration-marketplace/src/staging-catalog-candidate.ts';
import { productApiOrigin } from './product.ts';

type Submission = components['schemas']['IntegrationSubmission'];

export function stagingCatalogRehearsalTarget(enabled: boolean, submission: Submission | undefined) {
  const candidate = submission?.candidate;
  if (!enabled || submission?.status !== 'admitted' || !candidate) return;
  const catalog = stagingCatalogNamespace(candidate.receiptId);
  if (catalog && submission.package === '@platfolio/' + catalog &&
      /^[a-z0-9][a-z0-9._~-]{0,159}$/i.test(candidate.teamId)) {
    return '/api/v2/staging/marketplace/catalogs/' + catalog + '/teams/' + candidate.teamId + '/';
  }
}

const route = /^[a-z0-9][a-z0-9_-]{0,159}(?:\/[a-z0-9][a-z0-9._~-]{0,159}){0,3}$/i;
const key = /^[a-z0-9-]{1,100}$/i;
const bodyLimit = 16_384;

export async function runStagingCatalogRehearsal(target: string, form: FormData, access: string, signal: AbortSignal,
  request: typeof fetch = fetch): Promise<Response | undefined> {
  const operation = form.get('operation');
  const method = form.get('method');
  const requestKey = form.get('requestKey');
  const body = form.get('payload');
  if (typeof operation !== 'string' || !route.test(operation) ||
      typeof requestKey !== 'string' || !key.test(requestKey) ||
      (method !== 'POST' && method !== 'DELETE') || typeof body !== 'string' ||
      Buffer.byteLength(body) > bodyLimit || (method === 'DELETE' && body.trim())) return;
  if (method === 'POST') {
    try {
      const value: unknown = JSON.parse(body);
      if (!value || typeof value !== 'object' || Array.isArray(value)) return;
    } catch {
      return;
    }
  }

  const result = await request(new URL(target + operation, productApiOrigin()), {
    method, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    headers: { 'Authorization': 'Bearer ' + access, 'Idempotency-Key': requestKey,
      ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
    ...(method === 'POST' ? { body } : {}),
  });

  if (result.status === 204) return result;
  const contentType = result.headers.get('Content-Type')?.split(';')[0];
  if (contentType !== 'application/json' && contentType !== 'application/problem+json') return;
  return new Response(result.body, {
    status: result.status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Type': contentType,
      'Content-Disposition': 'attachment; filename="catalog-rehearsal-result.json"' },
  });
}
