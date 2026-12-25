import type { APIRoute } from 'astro';
import { feedbackFileLimit } from '@platfolio/contracts/support-attachment';
import { productApiOrigin } from '../../../../server/product.ts';
import { feedbackProject, feedbackResponse } from '../../../../server/feedback.ts';

const credential = /^Bearer [A-Za-z0-9_-]{43}$/;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function readBytes(request: Request, limit: number): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const reader = request.body?.getReader();
  if (!reader) return;
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) {
        await reader.cancel();
        return;
      }
      chunks.push(chunk.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  } catch { return; } finally { reader.releaseLock(); }
}

export const POST: APIRoute = async ({ params, locals, request }) => {
  const token = request.headers.get('Authorization') ?? '';
  if (!credential.test(token)) return new Response(null, { status: 401 });
  const project = await feedbackProject(request);
  if (project?.role !== 'private' || project.id !== params.projectId || project.intakeOrigin !== locals.browserOrigin) {
    return new Response(null, { status: 404 });
  }
  const address = '/api/v2/support/projects/' + encodeURIComponent(project.id);
  async function postProduct(path: string, key: string, type: string, body: BodyInit) {
    const response = await fetch(new URL(address + path, productApiOrigin()), {
      method: 'POST', redirect: 'error', signal: AbortSignal.any([request.signal, AbortSignal.timeout(20_000)]),
      headers: { Authorization: token, 'Content-Type': type, 'Idempotency-Key': key }, body,
    }).catch(() => undefined);
    return response ? feedbackResponse(response) : new Response(null, { status: 503 });
  }
  if (new URL(request.url).searchParams.has('upload')) {
    const key = request.headers.get('Idempotency-Key') ?? '';
    const type = request.headers.get('Content-Type') ?? '';
    if (!uuid.test(key) || !type.toLowerCase().startsWith('multipart/form-data;')) return new Response(null, { status: 400 });
    const data = await readBytes(request, feedbackFileLimit + 16_384);
    return data ? postProduct('/attachments', key, type, data) : new Response(null, { status: 400 });
  }
  const bytes = await readBytes(request, 40_000);
  let raw: unknown;
  try { raw = bytes && JSON.parse(new TextDecoder().decode(bytes)); } catch { return new Response(null, { status: 400 }); }
  if (!raw || typeof raw !== 'object') return new Response(null, { status: 400 });
  const input = raw as { action?: unknown; origin?: unknown; issuer?: unknown; frameNonce?: unknown; id?: unknown; payload?: unknown };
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
          typeof input.frameNonce !== 'string' || !uuid.test(input.frameNonce) ||
          (input.issuer !== 'hub' && input.issuer !== 'private') ||
          (input.issuer === 'private' && input.origin !== project.intakeOrigin) ||
          (input.issuer === 'hub' && input.origin === project.intakeOrigin && project.hubOrigin !== project.intakeOrigin)) {
        return new Response(null, { status: 400 });
      }
      return postProduct('/session', crypto.randomUUID(), 'application/json', JSON.stringify({
        origin: input.origin, issuer: input.issuer, frameNonce: input.frameNonce, handoff: token.slice(7),
      }));
    case 'list':
    case 'detail':
    case 'messages':
    case 'attachment': {
      if (input.action !== 'list' && (typeof input.id !== 'string' || !uuid.test(input.id))) return new Response(null, { status: 400 });
      const suffix = input.action === 'list' ? '' : '/' + encodeURIComponent(String(input.id));
      const endpoint = new URL(address + '/reports' + suffix, productApiOrigin());
      if (input.action === 'attachment') {
        if (typeof input.payload !== 'string' || !uuid.test(input.payload)) return new Response(null, { status: 400 });
        endpoint.pathname += '/attachments/' + encodeURIComponent(input.payload);
      } else {
        if (input.action === 'messages') endpoint.pathname += '/messages';
        if (typeof input.payload === 'string' && input.payload.length <= 2048) endpoint.searchParams.set('cursor', input.payload);
      }
      const result = await fetch(endpoint, { headers: { Authorization: token }, redirect: 'error',
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]) }).catch(() => undefined);
      if (!result) return new Response(null, { status: 503 });
      if (input.action !== 'attachment' || !result.ok) return feedbackResponse(result);
      return new Response(result.body, { status: 200, headers: { 'Content-Type': 'application/octet-stream',
        'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
    }
    case 'submit': {
      if (typeof input.id !== 'string' || !uuid.test(input.id) || typeof input.payload !== 'object' || !input.payload) {
        return new Response(null, { status: 400 });
      }
      return postProduct('/reports', input.id, 'application/json', JSON.stringify(input.payload));
    }
    case 'reply': {
      if (typeof input.id !== 'string' || !uuid.test(input.id) || typeof input.payload !== 'object' || !input.payload) return new Response(null, { status: 400 });
      const payload = input.payload as { id?: unknown; message?: unknown };
      if (typeof payload.id !== 'string' || !uuid.test(payload.id) || typeof payload.message !== 'string') return new Response(null, { status: 400 });
      return postProduct('/reports/' + encodeURIComponent(input.id) + '/messages', payload.id, 'application/json', JSON.stringify({ message: payload.message }));
    }
    default: return new Response(null, { status: 400 });
  }
};
