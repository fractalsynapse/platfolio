import type { IncomingMessage } from 'node:http';
import type { World } from '../../../fixtures/entities/world.ts';
import { timestamp } from '../../../fixtures/entities/world.ts';
import { feedback } from '../../src/server/feedback.ts';

// Serve only the loopback product API. The ordinary gateway still owns both
// browser endpoints, bearer validation and the frame's origin checks.
export function reporterApi(state: World) {
  const origin = state.installation.origin;
  const expiresAt = new Date(Date.parse(timestamp) + 120_000).toISOString();
  const code = 'x'.repeat(43);
  let nonce: string | undefined;
  let active = false;
  const unauthorized = () => new Response(null, { status: 403 });
  return async (request: IncomingMessage) => {
    const path = new URL(request.url!, origin).pathname.slice('/api/v2/support/projects/platfolio'.length);
    const data: Buffer[] = [];
    for await (const chunk of request) data.push(chunk);
    const bytes = Buffer.concat(data);
    const post = request.method === 'POST';
    const auth = request.headers.authorization;
    const payload = () => JSON.parse(bytes.toString());
    if (post && path === '/embed/handoffs') {
      const input = payload();
      if (auth !== 'Bearer fixture' || input.origin !== origin || !input.frameNonce) return unauthorized();
      nonce = input.frameNonce;
      return Response.json({ code, expiresAt });
    }
    if (post && path === '/session') {
      const input = payload();
      if (
        !nonce ||
        auth !== 'Bearer ' + code ||
        input.handoff !== code ||
        input.origin !== origin ||
        input.frameNonce !== nonce ||
        state.mode === 'rejected'
      )
        return unauthorized();
      nonce = undefined;
      active = true;
      return Response.json({
        sessionCredential: 's'.repeat(43),
        expiresAt,
        ...(state.mode === 'metadata' && { pageContext: ['Domains', 'Studio Workbench', 'Staging'] }),
      });
    }
    if (!active || auth !== 'Bearer ' + 's'.repeat(43)) return unauthorized();
    if (post && path === '/attachments')
      return feedback(
        new Request(origin + '/?upload', {
          method: 'POST',
          headers: { 'content-type': request.headers['content-type']! },
          body: new Uint8Array(bytes),
        }),
        state,
      );
    const reportKeys = new Map(['1047','1040','1024'].map(key=>['00000000-0000-4000-8000-00000000'+key,'pf-'+key]));
    const file = /^\/reports\/([^/]+)\/attachments\/([^/]+)$/.exec(path);
    if (request.method==='GET' && file) {
      const [,record,attachment]=file;
      return feedback(new Request(origin,{
        method:'POST',
        body:JSON.stringify({action:'attachment',id:reportKeys.get(record!)??record,payload:attachment}),
      }),state);
    }
    const report = /^\/reports(?:\/([^/]+)(?:\/(messages|credit-reviews))?)?$/.exec(path);
    if (!report) return new Response(null, { status: 404 });
    const [, id, resource] = report;
    const action = post
      ? resource === 'credit-reviews'
        ? 'priority'
        : id
          ? 'reply'
          : 'submit'
      : resource === 'messages'
        ? 'messages'
        : id
          ? 'detail'
          : 'list';
    // The public transport requires a UUID. Keep the human-readable fixture
    // key in the record store and translate only at the API boundary.
    const key = id ? reportKeys.get(id)??id : request.headers['idempotency-key'];
    const result = await feedback(
      new Request(origin, {
        method: 'POST',
        body: JSON.stringify({ action, id: key, payload: post ? payload() : undefined }),
      }),
      state,
    );
    if (!result.ok || !['list', 'detail'].includes(action)) return result;
    const value = await result.json();
    for (const row of action === 'list' ? value.items : [value])
      for (const [external,internal] of reportKeys) if (row.id===internal) row.id=external;
    return Response.json(value);
  };
}
