import {approve,overview} from '../../../viewer/server/promotion.ts';
import {witness} from '../../../viewer/server/changes.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inputs } from '../../../viewer/server/signature.ts';
import { prepare, readCapture, evidenceState } from '../../../viewer/server/evidence.ts';
import { root } from '../../../viewer/server/store.ts';
import type { APIRoute } from 'astro';
import { randomUUID } from 'node:crypto';
import { ReviewStore, reviewer } from '../../../viewer/server/store.ts';
import { mutation } from '../../../viewer/server/contracts.ts';
const nonce = randomUUID();
const isolated = process.argv.includes('--isolated-review-test');
const temp = isolated ? mkdtempSync(join(tmpdir(), 'platfolio-reviews-')) : undefined;
if (temp) {
  process.once('exit', () => rmSync(temp, { recursive: true, force: true }));
  process.once('SIGTERM', () => process.exit(0));
}
const store = new ReviewStore(temp);
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const snapshot = () => {
  const data = store.read();
  return json({ ...data, ...evidenceState(data.reviews), reviewer: reviewer(), isolated, nonce });
};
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
    if (request.method === 'GET' && url.searchParams.has('changes')) {
      if(url.searchParams.has('variant'))return json(witness(root,url.searchParams));
      return json(overview(root,temp));
    }
    if (request.method === 'GET') return snapshot();
    if (
      request.method !== 'POST' ||
      h.get('origin') !== url.origin ||
      h.get('x-review-token') !== nonce ||
      h.get('content-type') !== 'application/json'
    )
      return json({ error: 'Invalid viewer request' }, 403);
    const raw = await request.text();
    if(url.searchParams.has('changes')){
      if(raw.length>100000)return json({error:'Decision is too large'},413);
      approve(root,JSON.parse(raw).decision,reviewer(),temp);
      return json(overview(root,temp));
    }
    if (raw.length > 48000) return json({ error: 'Review is too large' }, 413);
    const { version, action, prepare: screen } = JSON.parse(raw);
    if (typeof screen === 'string') return json({ signature: await prepare(screen) });
    const op = mutation.parse(action);
    const evidence =
      op.op === 'decide' && op.status === 'accepted'
        ? readCapture(op.screen, inputs(root))?.evidence
        : undefined;
    store.save(op, version, {
      human: true,
      ...(evidence && { evidence }),
      ...(op.op === 'save' && { inventory: evidenceState([]).inventory }),
    });
    return snapshot();
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'Review unavailable' }, 409);
  }
};
