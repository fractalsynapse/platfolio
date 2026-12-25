import type { APIRoute } from 'astro';
import { productApiOrigin } from '../../../../server/product.ts';
import { feedbackProject, feedbackResponse, retainedFeedback } from '../../../../server/feedback.ts';

const credential = /^Bearer [A-Za-z0-9_-]{43}$/;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const limit = 800_000;
async function readInput(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) {
        await reader.cancel();
        return;
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch { return; } finally { reader.releaseLock(); }
}

export const POST: APIRoute = async ({ params, locals, request }) => {
  const token = request.headers.get('Authorization') ?? '';
  if (!credential.test(token)) return new Response(null, { status: 401 });
  const project = await feedbackProject(request);
  if (project?.role !== 'private' || project.id !== params.projectId || project.intakeOrigin !== locals.browserOrigin) {
    return new Response(null, { status: 404 });
  }
  const raw = await readInput(request);
  if (!raw || typeof raw !== 'object') return new Response(null, { status: 400 });
  const input = raw as { action?: unknown; origin?: unknown; issuer?: unknown; id?: unknown; payload?: unknown };
  let path: string;
  let body: unknown;
  let method: 'POST' | 'GET' = 'POST';
  switch (input.action) {
    case 'priority': {
      if (typeof input.id !== 'string' || !uuid.test(input.id) || typeof input.payload !== 'object' || !input.payload) {
        return new Response(null, { status: 400 });
      }
      const { credits, requestId } = input.payload as { credits?: unknown; requestId?: unknown };
      if (typeof credits !== 'number' || !Number.isInteger(credits) || credits < 0 || credits > 100 ||
          typeof requestId !== 'string' || !uuid.test(requestId)) return new Response(null, { status: 400 });
      const address = new URL('/api/v2/support/projects/' + encodeURIComponent(project.id) + '/reports/' +
        encodeURIComponent(input.id) + '/credit-reviews', productApiOrigin());
      const response = await fetch(address, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8_000),
        headers: { Authorization: token, 'Content-Type': 'application/json', 'Idempotency-Key': requestId },
        body: JSON.stringify({ credits }),
      }).catch(() => undefined);
      return response ? feedbackResponse(response) : new Response(null, { status: 503 });
    }
    case 'session':
      if (typeof input.origin !== 'string' || !project.allowedOrigins.includes(input.origin) ||
          (input.issuer !== 'hub' && input.issuer !== 'private') ||
          (input.issuer === 'private' && input.origin !== project.intakeOrigin) ||
          (input.issuer === 'hub' && input.origin === project.intakeOrigin && project.hubOrigin !== project.intakeOrigin)) {
        return new Response(null, { status: 400 });
      }
      path = 'session';
      body = { origin: input.origin, issuer: input.issuer };
      break;
    case 'list':
      method = 'GET';
      path = 'reports';
      break;
    case 'submit':
      path = 'reports';
      body = input.payload;
      break;
    case 'reply':
      if (typeof input.id !== 'string' || !uuid.test(input.id)) return new Response(null, { status: 400 });
      path = 'reports/' + input.id + '/reply';
      body = input.payload;
      break;
    default: return new Response(null, { status: 400 });
  }
  const response = await retainedFeedback(request, path, { method,
    headers: { 'Content-Type': 'application/json', Authorization: token },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }).catch(() => undefined);
  return response ? feedbackResponse(response) : new Response(null, { status: 503 });
};
