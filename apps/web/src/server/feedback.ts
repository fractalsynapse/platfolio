import type { SupportProject } from '@platfolio/api-contract/generated/types';
import { productApiOrigin } from './product.ts';

export function retainedFeedback(request: Request, path: string, init?: RequestInit) {
  return fetch(new URL('/api/v1/support/' + path, productApiOrigin()), {
    ...init, redirect: 'error', signal: AbortSignal.any([request.signal, AbortSignal.timeout(8_000)]),
  });
}

export async function feedbackProject(request: Request): Promise<(SupportProject & { applications?: { id: string; label: string; src: string }[] }) | undefined> {
  const result = await retainedFeedback(request, 'project').catch(() => undefined);
  if (!result?.ok) return;
  const value = await result.json().catch(() => undefined) as SupportProject | undefined;
  if (!value || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(value.id) || !Array.isArray(value.allowedOrigins)) return;
  return { ...value, applications: [] };
}

export function feedbackResponse(response: Response) {
  return new Response(response.body, { status: response.status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' } });
}
