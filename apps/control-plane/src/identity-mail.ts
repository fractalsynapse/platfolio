import { createHmac, randomUUID } from 'node:crypto';
import { EmailMessageSchema, type EmailTransport } from '@platfolio/contracts';
import type { NotificationDirectory } from './notification-directory.ts';

export function privateSetupMailKey(setupKey: string) {
  return createHmac('sha256', setupKey).update('platfolio-mail-relay-v1').digest('base64url');
}

export function identityMail(issuer: string, key: string, request: typeof fetch) {
  const endpoint = new URL(issuer.replace(/\/$/, '') + '/platfolio-account-email/delivery');
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(key) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
      !(endpoint.protocol === 'https:' || (endpoint.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)))) {
    throw new Error('The identity mail bridge requires an installation-local key and a trusted issuer');
  }
  function call(path = '', body?: unknown) {
    return request(endpoint.href + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15_000),
      headers: { authorization: `Bearer ${key}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }).catch(() => undefined);
  }
  const transport: EmailTransport = {
    driver: 'smtp',
    async send(message) {
      const parsed = EmailMessageSchema.safeParse(message);
      if (!parsed.success) return { accepted: false, code: 'rejected', reason: 'Invalid email message' };
      const sent = await call('', parsed.data);
      if (sent?.status === 204) return { accepted: true, messageId: randomUUID(), sentAt: new Date().toISOString() };
      if (sent?.status === 400) return { accepted: false, code: 'rejected', reason: 'Identity rejected the email message' };
      return { accepted: false, code: 'transport-unavailable', reason: 'Installation mail delivery is unavailable' };
    },
    async ping() { return (await call())?.status === 204; },
    async close() {},
  };
  const directory: NotificationDirectory = {
    issuer,
    ready: () => transport.ping(),
    async verifiedPrimary(subject) {
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(subject)) return;
      const response = await call('/verified-primary/' + subject);
      if (response?.status === 404) return;
      if (!response?.ok) throw new Error('The verified email directory is unavailable');
      const body = await response.json() as { email?: unknown };
      if (typeof body.email !== 'string' || !body.email) throw new Error('The verified email directory returned an invalid address');
      return body.email;
    },
  };
  return { transport, directory };
}
