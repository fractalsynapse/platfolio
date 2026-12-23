import { timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { createSessionStore } from '@platfolio/web-session';
import { runnerAttachmentHeader, runnerAttachmentRequestLimit, webHandoffSeconds, webSessionAuthorization, webSessionCommand, webSessionIdleSeconds, webSessionRequestLimit,
  type HubBrowserClient, type WebSessionCommand } from '@platfolio/web-session/protocol';
import { operatorIdentity } from '../../identity/src/browser-identity.ts';

export function webSessionGateway(env: NodeJS.ProcessEnv, allowPrivateDomainVerification: boolean) {
  const key = env.PLATFOLIO_WEB_SESSION_KEY;
  if (!key) return;
  const database = env.PLATFOLIO_DB_URL;
  if (!database) throw new Error('The web session service requires persistent storage');
  const expected = Buffer.from(webSessionAuthorization(key));
  const store = createSessionStore({ key, connectionString: database, schema: env.PLATFOLIO_DB_SCHEMA ?? 'platfolio' });
  const identity = (hub?: HubBrowserClient) => operatorIdentity('', hub, env);
  const app = new Hono();
  app.use('*', async (context, next) => {
    context.header('Cache-Control', 'no-store');
    const auth = Buffer.from(context.req.header('authorization') ?? '');
    if (context.req.header('origin') || context.req.header('cookie') || auth.length !== expected.length ||
        !timingSafeEqual(auth, expected)) return context.body(null, 404);
    return next();
  });
  const sessionLimit = bodyLimit({ maxSize: webSessionRequestLimit });
  const attachmentLimit = bodyLimit({ maxSize: runnerAttachmentRequestLimit });
  app.post('/', (context, next) =>
    (context.req.header(runnerAttachmentHeader) === '1' ? attachmentLimit : sessionLimit)(context, next), async (context) => {
    const parsed = webSessionCommand.safeParse(await context.req.json().catch(() => undefined));
    if (!parsed.success) return context.body(null, 400);
    const attachment = parsed.data.action === 'begin' && Boolean(parsed.data.handoff.runnerAttachment?.content);
    if (attachment !== (context.req.header(runnerAttachmentHeader) === '1')) return context.body(null, 400);
    try {
      return context.json(await execute(parsed.data));
    } catch {
      return context.body(null, 503);
    }
  });

  async function execute(command: WebSessionCommand) {
    switch (command.action) {
      case 'begin':
        await store.beginAuthorization(command.state, command.browser, command.handoff, new Date(Date.now() + webHandoffSeconds * 1000));
        return null;
      case 'take':
        return await store.takeAuthorization(command.state, command.browser) ?? null;
      case 'create':
        return store.create(command.credentials, new Date(Date.now() + webSessionIdleSeconds * 1000),
          allowPrivateDomainVerification && !command.credentials.hub ? command.domainBinding : undefined, command.subject);
      case 'active': {
        const lease = await store.active(command.handle, (previous) => {
          const renewal = identity(previous.hub).refresh(previous);
          return previous.hub ? renewal.catch(() => undefined) : renewal;
        });
        return lease ? { access: lease.access, recentEnvironments: lease.recentEnvironments } : null;
      }
      case 'touch':
        return store.touch(command.handle, command.subject);
      case 'expired-subject':
        return await store.expiredSubject(command.handle) ?? null;
      case 'remember':
        await store.rememberEnvironment(command.handle, command.destination);
        return null;
      case 'revoke': {
        const previous = await store.revoke(command.handle);
        return !command.endIdentity || !previous || await identity(previous.hub).logout(previous).catch(() => false);
      }
      case 'verify-domain':
        return allowPrivateDomainVerification && await store.verifiedWorkspaceDomain(command.binding);
    }
  }
  return { app, close: store.close };
}
