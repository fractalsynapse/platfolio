import { Resolver } from 'node:dns/promises';
import { z } from 'zod';
import { runnerDnsConnectionId, runnerDnsOwner, runnerDnsZone } from '../../../packages/contracts/src/runner-dns-challenge.ts';
import type { RunnerSchemas as Model } from '../../../packages/workspaces/src/server-runner-wire.ts';
import { exactTxtQuery, scopedRunnerDns, type DnsProofScope } from './runner-dns-broker.ts';

type Policy = Extract<Model['ServerRunnerTlsPreference'], { mode: 'dns_01' }>;
const oauth = 'https://dash.cloudflare.com';
const provider = 'https://api.cloudflare.com/client/v4';
const scopes = ['zone.read', 'dns.write'];
const cloudflareId = z.string().regex(/^[a-f0-9]{32}$/);
const connection = z.strictObject({
  teamId: runnerDnsConnectionId, id: runnerDnsConnectionId, revision: z.number().int().positive(),
  releaseId: runnerDnsConnectionId, bundleDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  clientId: z.string().regex(/^[A-Za-z0-9._~-]{1,255}$/), accountId: cloudflareId,
  zone: runnerDnsZone.extend({ id: cloudflareId }), delegatedOwners: z.record(runnerDnsOwner, runnerDnsOwner).optional(),
});
const accessReply = z.object({
  access_token: z.string().regex(/^[\x21-\x7e]{1,8192}$/),
  token_type: z.string().refine(value => value.toLowerCase() === 'bearer'),
  expires_in: z.number().int().positive(), scope: z.string(),
});
const zoneReply = z.object({
  success: z.literal(true),
  result: z.object({ id: cloudflareId, name: z.string(), status: z.literal('active'), account: z.object({ id: cloudflareId }) }),
});
const recordsReply = z.object({ success: z.literal(true), result: z.array(z.object({
  name: z.string(), type: z.literal('TXT'),
})).max(99) });

export function cloudflareRunnerOAuth(config: string, site: string, request: typeof fetch) {
  const entries = z.array(connection).max(100).parse(JSON.parse(config));
  if (new Set(entries.map(row => JSON.stringify([row.teamId, row.id]))).size !== entries.length) {
    throw new Error('Duplicate runner DNS connection');
  }
  const redirect = new URL('/callback', site).href;
  function select(team: string, policy: Policy) {
    if (policy.credentialMode !== 'hub_oauth_bootstrap') return;
    return entries.find(row => row.teamId === team && row.id === policy.connectionId && row.revision === policy.connectionRevision &&
      row.releaseId === policy.dnsReleaseId && row.bundleDigest === policy.bundleDigest && row.accountId === policy.providerAccountId &&
      row.zone.id === policy.zoneId && row.zone.name === policy.zoneName);
  }

  return {
    issuer: oauth,
    async choices(scope: Model['ServerRunnerIssuerScope']): Promise<Model['ServerRunnerDnsChoice'][]> {
      return entries.filter(row => row.teamId === scope.teamId).map(row => ({
        connectionId: row.id, connectionRevision: row.revision, packageName: '@platfolio/cloudflare',
        releaseId: row.releaseId, bundleDigest: row.bundleDigest, state: 'authorization_required',
        credentialMode: 'hub_oauth_bootstrap', providerAccountId: row.accountId, zones: [row.zone],
      }));
    },
    async resolve(team: string, policy: Policy, challenge: string) {
      const row = select(team, policy);
      if (!row || !runnerDnsOwner.safeParse(challenge).success) return;
      const owner = row.delegatedOwners?.[challenge] ?? challenge;
      if (!owner.endsWith('.' + row.zone.name)) return;
      if (owner !== challenge) {
        const resolver = new Resolver({ timeout: 1500, tries: 2 });
        const aliases = await resolver.resolveCname(challenge).catch(() => []);
        if (aliases.length !== 1 || aliases[0]?.toLowerCase().replace(/\.$/, '') !== owner) return;
      }
      const collection = '/zones/' + row.zone.id + '/dns_records';
      const broker = (proof: DnsProofScope, token: () => string | undefined) =>
        scopedRunnerDns({ zone: row.zone.name, provider, collection, owner, proof, token }, request);
      const revoke = async (access: string) => {
        await request(oauth + '/oauth2/revoke', { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
          body: new URLSearchParams({ client_id: row.clientId, token: access, token_type_hint: 'access_token' }) }).catch(() => undefined);
      };
      return {
        owner, broker, revoke,
        authorize(state: string, challenge: string) {
          const url = new URL('/oauth2/auth', oauth);
          url.search = new URLSearchParams({ client_id: row.clientId, redirect_uri: redirect, response_type: 'code',
            scope: scopes.join(' '), state, code_challenge: challenge, code_challenge_method: 'S256' }).toString();
          return url.href;
        },
        async exchange(code: string, verifier: string) {
          const response = await request(oauth + '/oauth2/token', { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
            body: new URLSearchParams({ client_id: row.clientId, redirect_uri: redirect, grant_type: 'authorization_code', code,
              code_verifier: verifier }) });
          if (!response.ok) return;
          const raw: unknown = await response.json();
          const parsed = accessReply.safeParse(raw);
          if (!parsed.success) return;
          const grant = parsed.data;
          const granted = new Set(grant.scope.split(/\s+/).filter(Boolean));
          const expires = Date.now() + grant.expires_in * 1000;
          let usable = false;
          try {
            if (granted.size !== scopes.length || !scopes.every(scope => granted.has(scope)) ||
                raw && typeof raw === 'object' && 'refresh_token' in raw) return;
            const zone = await request(provider + '/zones/' + row.zone.id, { redirect: 'error', signal: AbortSignal.timeout(5000),
              headers: { authorization: 'Bearer ' + grant.access_token } });
            if (!zone.ok) return;
            const { result } = zoneReply.parse(await zone.json());
            if (result.id !== row.zone.id || result.name !== row.zone.name || result.account.id !== row.accountId) return;
            const records = await broker({}, () => grant.access_token).broker.request(collection + '?' + exactTxtQuery(owner));
            if (!recordsReply.parse(records).result.every(record => record.name.toLowerCase().replace(/\.$/, '') === owner)) return;
            usable = true;
            return { token: grant.access_token, expires };
          } catch {
            return;
          } finally {
            if (!usable) await revoke(grant.access_token);
          }
        },
      };
    },
  };
}
