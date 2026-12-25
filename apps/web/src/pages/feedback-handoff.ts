import type { APIRoute } from 'astro';
import { productClient } from '../server/product.ts';
import { feedbackProject, feedbackResponse, retainedFeedback } from '../server/feedback.ts';

export const POST: APIRoute = async ({ locals, request }) => {
  if (locals.identity.state !== 'authenticated') return new Response(null, { status: 401 });
  const project = await feedbackProject(request);
  if (!project?.allowedOrigins.includes(locals.browserOrigin)) return new Response(null, { status: 404 });
  const input = await request.json().catch(() => undefined) as { frameNonce?: string } | undefined;
  if (!input?.frameNonce || !/^[a-f0-9-]{36}$/.test(input.frameNonce)) return new Response(null, { status: 400 });
  if (project.role === 'private') {
    const result = await productClient(request, locals.identity.access).POST('/support/projects/{projectId}/embed/handoffs', {
      params: { path: { projectId: project.id }, header: { 'Idempotency-Key': crypto.randomUUID() } },
      body: { projectId: project.id, origin: locals.browserOrigin, frameNonce: input.frameNonce },
    }).catch(() => undefined);
    return result?.data ? Response.json(result.data, { headers: { 'Cache-Control': 'private, no-store' } })
      : new Response(null, { status: result?.response.status ?? 503 });
  }
  const response = await retainedFeedback(request, 'handoffs', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + locals.identity.access },
    body: JSON.stringify({ origin: locals.browserOrigin, frameNonce: input.frameNonce }),
  }).catch(() => undefined);
  return response ? feedbackResponse(response) : new Response(null, { status: 503 });
};
