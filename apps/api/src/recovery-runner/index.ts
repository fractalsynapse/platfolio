import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getCookie, setCookie } from 'hono/cookie';
import { listSpokeRecoveryEntries } from '../../../../packages/workspaces/src/recovery-inventory.ts';
import { SpokeRecoveryIndexSchema } from '../../../../packages/contracts/src/spoke-recovery-bundle.ts';
import type { composeSpokeRestore } from '../../../../packages/workspaces/src/spoke-compose-restore.ts';
import { ownerEntry, pointPage, refused, restorePoints, restoreProgress, restoreResult } from './pages.ts';

type RecoverySelection = ReturnType<typeof composeSpokeRestore>;
const interval = 30 * 60_000;
const browserSession = 'platfolio-recovery';
const digest = (value: string) => createHash('sha256').update(value).digest();
const pointId = SpokeRecoveryIndexSchema.shape.id;
const assets = new Map([
  ['palette.css', { location: new URL('../../../../packages/ui/src/styles/palette.css', import.meta.url), type: 'text/css; charset=utf-8' }],
  ['recovery.css', { location: new URL('./recovery.css', import.meta.url), type: 'text/css; charset=utf-8' }],
  ['wordmark.png', { location: new URL('../../../identity/themes/platfolio/login/resources/img/platfolio-wordmark.png', import.meta.url), type: 'image/png' }],
  ['instrument-sans.woff2', { location: new URL('../../../../packages/ui/node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2', import.meta.url), type: 'font/woff2' }],
]);
const safeReasons = new Set([
  'Choose a new project for the original workspace',
  'Load the exact archived runtime images before restoring',
  'Restore requires a fresh Compose project with services created and never started',
  'The restore target changed during review',
  'The recovery copy or target changed after review',
  'The restore target changed before copying',
  'Create the selected Compose project before using recovery',
]);
function detail(error: unknown, fallback: string) {
  return error instanceof Error && (safeReasons.has(error.message) ||
    /^Restore requires empty destination storage for (database|identity|vault|registry|worker)$/.test(error.message)) ? error.message + '.' : fallback;
}

export async function openRecoveryRunner(config: {
  directory: string; workspace: string; project: string; ownerKey: Buffer;
  selection: RecoverySelection; recoveredOrigin?: string; handoff?: { pointId: string; digest: string };
}) {
  const { directory, workspace, project, ownerKey, selection, recoveredOrigin, handoff } = config;
  // Cookie scope is host-based, so each local runner uses its own loopback address.
  const host = '127.' + [...randomBytes(3)].map((part) => 1 + part % 254).join('.');
  const accessCode = randomBytes(18).toString('base64url');
  let entryCode: Buffer | undefined = digest(accessCode);
  const entryExpiry = Date.now() + interval;
  let session: { proof: Buffer; expires: number } | undefined;
  let review: { point: Awaited<ReturnType<RecoverySelection['review']>>['point']; digest: string; expires: number } | undefined;
  let busy = false;
  let applied = false;
  let applying = false;
  let restoreError: { point: NonNullable<typeof review>['point']; message: string } | undefined;
  let pending: Promise<unknown> | undefined;
  let origin = '';
  const app = new Hono();
  const firstPage = handoff ? '/points/' + encodeURIComponent(handoff.pointId) : '/points';
  function ownerSession(context: Context) {
    const token = getCookie(context, browserSession);
    return Boolean(token && session && session.expires > Date.now() && timingSafeEqual(digest(token), session.proof));
  }
  app.use('*', async (context, next) => {
    if (context.req.header('host') !== new URL(origin).host) return context.text('Use the recovery runner address shown in your terminal.', 421);
    context.header('Cache-Control', 'no-store');
    // Browsers can send Origin: null on form navigation under no-referrer.
    context.header('Referrer-Policy', 'same-origin');
    context.header('X-Content-Type-Options', 'nosniff');
    context.header('Content-Security-Policy', "default-src 'none'; style-src 'self'; img-src 'self'; font-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");
    if (context.req.method === 'POST' && context.req.header('origin') !== origin) return context.text('Submit this form from your recovery runner.', 403);
    if (context.req.path === '/' || context.req.path === '/owner' || context.req.path.startsWith('/assets/')) return next();
    if (!ownerSession(context)) return context.redirect('/', 303);
    return next();
  });
  app.use('*', bodyLimit({ maxSize: 4096, onError: (context) => context.text('The recovery form is too large.', 413) }));
  app.onError((_error, context) => context.html(refused('Recovery is unavailable', 'Check the owner’s backup storage and the configured recovery target.'), 503));
  app.get('/assets/:file', async (context) => {
    const asset = assets.get(context.req.param('file'));
    if (!asset) return context.notFound();
    context.header('Content-Type', asset.type);
    return context.body(await readFile(asset.location));
  });
  app.get('/', (context) => ownerSession(context)
    ? context.redirect(applied || applying || restoreError ? '/result' : firstPage, 303) : context.html(ownerEntry()));
  app.post('/owner', async (context) => {
    const body = await context.req.parseBody();
    const granted = entryCode && Date.now() < entryExpiry && typeof body.code === 'string' && timingSafeEqual(digest(body.code.trim()), entryCode);
    if (!granted) return context.html(ownerEntry('The recovery code is invalid, used, or expired. Use the current terminal code or restart the runner.'), 403);
    entryCode = undefined;
    const token = randomBytes(32).toString('base64url');
    session = { proof: digest(token), expires: Date.now() + interval };
    setCookie(context, browserSession, token, { httpOnly: true, sameSite: 'Strict', path: '/', maxAge: interval / 1000 });
    return context.redirect(firstPage, 303);
  });
  const entries = () => listSpokeRecoveryEntries(directory, workspace, ownerKey);
  const findPoint = async (id: string) => pointId.safeParse(id).success ?
    (await entries()).find((point) => point.id === id) : undefined;
  app.get('/points', async (context) => {
    const page = Number(context.req.query('page') ?? '0');
    return context.html(restorePoints(await entries(), Number.isSafeInteger(page) && page >= 0 ? page : 0));
  });
  app.get('/points/:id', async (context) => {
    const point = await findPoint(context.req.param('id'));
    return point ? context.html(pointPage(point)) : context.html(refused('Restore point unavailable', 'Choose a recovery copy for this workspace.'), 404);
  });
  app.post('/review', async (context) => {
    if (applied || applying) return context.redirect('/result', 303);
    if (busy) return context.html(refused('Recovery is in progress', 'Wait for the current recovery request to finish.'), 409);
    busy = true;
    review = undefined;
    restoreError = undefined;
    try {
      const point = await findPoint(String((await context.req.parseBody()).point ?? ''));
      if (!point) return context.html(refused('Restore point unavailable', 'Choose a recovery copy for this workspace.'), 404);
      try {
        const next = selection.review(join(directory, point.id), ownerKey);
        pending = next;
        const verified = await next;
        if (handoff?.pointId === verified.point.id && handoff.digest !== verified.digest) {
          return context.html(pointPage(point, { project, error: 'The copy or destination changed. Restart the runner to publish a fresh preflight.' }), 409);
        }
        review = { ...verified, expires: Date.now() + interval };
        return context.html(pointPage(review.point, { project, digest: review.digest }));
      } catch (error) {
        return context.html(pointPage(point, { project, error: detail(error, 'The copy or its recovery destination could not be verified.') }), 409);
      }
    } finally { busy = false; pending = undefined; }
  });
  app.post('/apply', async (context) => {
    const body = await context.req.parseBody();
    if (applied || applying) return context.redirect('/result', 303);
    if (busy || !review || review.expires <= Date.now() || body.point !== review.point.id ||
        body.digest !== review.digest || body.confirm !== 'yes') {
      return context.html(refused('Restore approval required', 'Review the current point and approve the exact destination before continuing.'), 409);
    }
    const accepted = review;
    review = undefined;
    busy = true;
    applying = true;
    pending = selection.apply(join(directory, accepted.point.id), ownerKey, accepted.digest).then(() => {
      applied = true;
    }, (error: unknown) => {
      restoreError = { point: accepted.point, message: detail(error, 'Recovery could not finish. Keep this project stopped and prepare a fresh destination before trying again.') };
    }).finally(() => { busy = false; applying = false; pending = undefined; });
    return context.redirect('/result', 303);
  });
  app.get('/result', (context) => {
    if (applying) return context.html(restoreProgress(project), 202);
    if (applied) return context.html(restoreResult(project, recoveredOrigin));
    if (restoreError) return context.html(pointPage(restoreError.point, { project, error: restoreError.message }), 409);
    return context.redirect('/points', 303);
  });
  const server = await new Promise<ReturnType<typeof serve>>((resolve, reject) => {
    const listening = serve({ fetch: app.fetch, hostname: host, port: 0 }, ({ port }) => {
      origin = 'http://' + host + ':' + port;
      resolve(listening);
    });
    listening.once('error', reject);
  });
  return {
    origin, accessCode, expiresAt: new Date(entryExpiry).toISOString(),
    async close() {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      await pending?.catch(() => undefined);
    },
  };
}
