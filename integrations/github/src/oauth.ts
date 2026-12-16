import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

const validState = /^[A-Za-z0-9_-]{43}$/;
const token = z.object({ access_token: z.string().min(1).max(2048), token_type: z.string().regex(/^bearer$/i), scope: z.string() });
const profile = z.object({ id: z.number().int().positive().safe(), login: z.string().min(1).max(100) });

interface OAuthConfiguration {
  clientId: string;
  callback: string;
  /** Resolve the app-identity grant's own secret outside the adapter. */
  clientSecret(): Promise<string>;
  request?: typeof fetch;
}

export function githubHumanIdentity(config: OAuthConfiguration) {
  const callback = new URL(config.callback);
  if (callback.protocol !== 'https:' || callback.username || callback.password || callback.hash || !config.clientId) {
    throw new Error('An exact HTTPS OAuth callback and app client are required');
  }
  const request = config.request ?? fetch;
  return {
    begin() {
      const state = randomBytes(32).toString('base64url');
      const codeVerifier = randomBytes(32).toString('base64url');
      const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
      const url = new URL('https://github.com/login/oauth/authorize');
      url.search = String(new URLSearchParams({
        client_id: config.clientId, redirect_uri: callback.href, state, scope: 'read:user',
        code_challenge_method: 'S256', code_challenge: codeChallenge, prompt: 'select_account',
      }));
      return { href: url.href, state, codeVerifier, expiresAt: new Date(Date.now() + 10 * 60_000).toISOString() };
    },
    async complete(input: { code: string; state: string; intent: { state: string; codeVerifier: string; expiresAt: string } }) {
      if (!validState.test(input.state) || !validState.test(input.intent.state) ||
          !timingSafeEqual(Buffer.from(input.state), Buffer.from(input.intent.state)) ||
          !validState.test(input.intent.codeVerifier) || !(Date.parse(input.intent.expiresAt) > Date.now()) ||
          !/^[A-Za-z0-9_-]{1,1024}$/.test(input.code)) throw new Error('The GitHub authorization handoff expired or changed');
      const secret = await config.clientSecret();
      const timeout = AbortSignal.timeout(10_000);
      const exchanged = await request('https://github.com/login/oauth/access_token', {
        method: 'POST', redirect: 'error', signal: timeout,
        headers: { Accept: 'application/json' },
        body: new URLSearchParams({ client_id: config.clientId, client_secret: secret, code: input.code,
          redirect_uri: callback.href, code_verifier: input.intent.codeVerifier }),
      });
      if (!exchanged.ok) throw new Error('GitHub could not verify this authorization');
      const grant = token.parse(await exchanged.json());
      if (grant.scope !== 'read:user') throw new Error('Use a separate GitHub OAuth app with account-read access');
      const response = await request('https://api.github.com/user', {
        redirect: 'error', signal: timeout, headers: { Authorization: 'Bearer ' + grant.access_token, Accept: 'application/vnd.github+json' },
      });
      if (!response.ok) throw new Error('GitHub did not verify the authorized account');
      const account = profile.parse(await response.json());
      return { issuer: 'https://github.com', subject: String(account.id), login: account.login };
    },
  };
}
