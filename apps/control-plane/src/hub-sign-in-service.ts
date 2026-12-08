import { EndpointKeySource, IdentityConfigSchema, JwksIdentityProvider, type HubSignInTrust } from '@platfolio/contracts';
import type { KernelContext } from '@platfolio/kernel';
import type { spokeSignInRegistration } from './hub-sign-in-registration.ts';

export const hubSignInScope = 'platfolio.hub-sign-in';

/** Read an untrusted issuer only to select the verifier. */
export function forIssuer(token: string, issuer: string): boolean {
  if (token.length > 16_384) return false;
  const payload = token.split('.')[1];
  if (!payload) return false;
  try { return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))?.iss === issuer; }
  catch { return false; }
}

export function hubSignInService(teamId: string | undefined, trust: HubSignInTrust | undefined, request: typeof fetch,
  registration?: ReturnType<typeof spokeSignInRegistration>) {
  const keys: typeof fetch = (input, init) => request(input, { ...init, redirect: 'error', signal: AbortSignal.timeout(4000) });
  const preferred = registration?.trust ?? trust;
  const candidates = [registration?.trust, trust].filter((option): option is HubSignInTrust => Boolean(option)).map((option) => {
    const config = IdentityConfigSchema.parse({ issuer: option.issuer, audience: option.clientId, cacheTtlSeconds: 60 });
    return { trust: option, verifier: new JwksIdentityProvider({ config,
      keySource: new EndpointKeySource(config, keys, config.issuer + '/protocol/openid-connect/certs') }) };
  });

  async function enabled({ store }: Pick<KernelContext, 'store'>) {
    if (!teamId || !preferred) return;
    const saved = await store.getHubSignIn(teamId);
    return saved && candidates.find((candidate) => candidate.trust.issuer === saved.issuer && candidate.trust.clientId === saved.clientId);
  }

  async function verify(token: string, { trust, verifier }: typeof candidates[number]) {
    if (!forIssuer(token, trust.issuer)) return;
    const verified = await verifier.verifyAccessToken(token, { requiredScope: hubSignInScope });
    if (verified.ok && verified.claims.clientId === trust.clientId &&
        verified.claims.audience.length === 1 && verified.claims.audience[0] === trust.clientId) return verified;
  }

  async function reconcile({ store }: KernelContext, actorId: string, activate: boolean): Promise<boolean> {
    if (!teamId || activate && !preferred) return false;
    if (activate && registration && !await registration.register()) return false;
    const member = await store.getTeamMember(teamId, actorId);
    if (!member.ok || member.value.role !== 'owner') return false;
    await store.setHubSignIn(teamId, activate ? preferred : undefined);
    await store.appendAudit({ actorKind: 'user', actorRef: actorId, action: 'hub-sign-in.update', target: teamId, detail: { enabled: activate } });
    return Boolean(await enabled({ store })) === activate;
  }

  return { preferred, candidates, enabled, verify, reconcile };
}
