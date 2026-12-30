import type { APIRoute } from 'astro';
import { randomUUID } from 'node:crypto';
import { ReviewStore, reviewer } from '../../../viewer/server/store.ts';
import { mutation } from '../../../viewer/server/contracts.ts';
const nonce = randomUUID();
const store = new ReviewStore();
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
export const ALL: APIRoute = async ({ request, url }) => {
  const h = request.headers;
  if (
    !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
    h.get('sec-fetch-site') !== 'same-origin' ||
    h.get('x-viewer') !== 'review' ||
    new URL(h.get('referer') || url).pathname !== '/viewer'
  )
    return json({ error: 'Local viewer only' }, 403);
  try {
    if (request.method === 'GET') return json({ ...store.read(), reviewer: reviewer(), nonce });
    if (
      request.method !== 'POST' ||
      h.get('origin') !== url.origin ||
      h.get('x-review-token') !== nonce ||
      h.get('content-type') !== 'application/json'
    )
      return json({ error: 'Invalid viewer request' }, 403);
    const raw = await request.text();
    if (raw.length > 48000) return json({ error: 'Review is too large' }, 413);
    const { version, action } = JSON.parse(raw);
    const op = mutation.parse(action);
    store.save(op, version, { human: true });
    return json({ ...store.read(), reviewer: reviewer(), nonce });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'Review unavailable' }, 409);
  }
};
