import { Resolver } from 'node:dns/promises';
import { isIP } from 'node:net';
import { z } from 'zod';
import { runnerDnsOwner, runnerDnsZone, type RunnerDnsBroker, type RunnerDnsChallengeRecord } from '../../../packages/contracts/src/runner-dns-challenge.ts';
import type { RunnerSchemas as Model } from '../../../packages/workspaces/src/server-runner-wire.ts';

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/);
const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const endpoint = z.url().refine(value => {
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash;
});
const vaultConfig = z.strictObject({ origin: endpoint, token: z.string().min(1).max(1024) });
const grant = z.strictObject({
  id, releaseId: id, packageName: z.string().min(1).max(214), bundleDigest: digest, zone: runnerDnsZone,
  providerBase: endpoint, recordsPath: z.string().regex(/^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+$/),
  providerToken: z.string().min(1).max(1024),
  delegatedOwners: z.record(runnerDnsOwner, runnerDnsOwner).optional(),
});
const document = z.object({ data: z.object({ metadata: z.object({ version: z.number().int().positive() }),
  data: z.object({ grants: z.array(grant).max(100) }) }) });
type Policy = Extract<Model['ServerRunnerTlsPreference'], { mode: 'dns_01' }>;
export type DnsProofScope = { value?: string; record?: RunnerDnsChallengeRecord };

export function runnerDnsVault(config: string, request: typeof fetch = fetch) {
  const vault = vaultConfig.parse(JSON.parse(config));
  const origin = new URL(vault.origin);
  async function grants(scope: Model['ServerRunnerIssuerScope']) {
    const path = 'v1/customer-launch/data/server-runner-dns/' +
      [scope.installationRole, scope.installationId, scope.teamId].map(value => encodeURIComponent(id.parse(value))).join('/');
    const response = await request(new URL(origin.pathname.replace(/\/$/, '') + '/' + path, origin.origin), {
      headers: { 'X-Vault-Token': vault.token }, redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    if (response.status === 404) return { version: 0, grants: [] as Array<z.infer<typeof grant>> };
    if (!response.ok) throw new Error('The installation Vault rejected the runner DNS connection read');
    const { data } = document.parse(await response.json());
    return { version: data.metadata.version, grants: data.data.grants };
  }

  return {
    async choices(scope: Model['ServerRunnerIssuerScope']): Promise<Model['ServerRunnerDnsChoice'][]> {
      const found = await grants(scope);
      return found.grants.map(row => ({ connectionId: row.id, connectionRevision: found.version, releaseId: row.releaseId,
        packageName: row.packageName, bundleDigest: row.bundleDigest, state: 'available', zones: [row.zone] }));
    },
    async authorize(scope: Model['ServerRunnerIssuerScope'], preference: Policy, name: string, proof: DnsProofScope) {
      const snapshot = await grants(scope);
      const connection = snapshot.grants.find(row => row.id === preference.connectionId && row.releaseId === preference.dnsReleaseId &&
        row.bundleDigest === preference.bundleDigest && row.zone.id === preference.zoneId && row.zone.name === preference.zoneName);
      if (!connection || snapshot.version !== preference.connectionRevision) return;
      const owner = connection.delegatedOwners?.[name] ?? name;
      if (!owner.endsWith('.' + connection.zone.name) || proof.record && proof.record.owner !== owner) return;
      const resolver = new Resolver({ timeout: 1000, tries: 2 });
      if (name !== owner) {
        const aliases = await resolver.resolveCname(name);
        if (aliases.length !== 1 || aliases[0]?.toLowerCase().replace(/\.$/, '') !== owner) return;
      }
      const collection = connection.recordsPath;
      const provider = new URL(connection.providerBase);
      const records = collection + '?' + new URLSearchParams({ type: 'TXT', 'name.exact': owner, per_page: '100' });
      const broker: RunnerDnsBroker = {
        async request(path, action) {
          const list = !action && path === records;
          const present = action?.method === 'POST' && path === collection && Boolean(proof.value) &&
            action.body.type === 'TXT' && action.body.name === owner && action.body.content === proof.value &&
            Object.keys(action.body).every(field => ['type', 'name', 'content', 'ttl'].includes(field));
          const remove = action?.method === 'DELETE' && proof.record && /^[A-Za-z0-9_-]{1,128}$/.test(proof.record.id) &&
            path === collection + '/' + proof.record.id;
          if (!list && !present && !remove) throw new Error('The DNS request is outside the reviewed TXT challenge');
          const url = new URL(provider.pathname.replace(/\/$/, '') + path, provider.origin);
          const response = await request(url, { method: action?.method ?? 'GET', redirect: 'error', signal: AbortSignal.timeout(7000),
            headers: { authorization: 'Bearer ' + connection.providerToken, ...(action?.method === 'POST' ? { 'content-type': 'application/json' } : {}) },
            ...(action?.method === 'POST' ? { body: JSON.stringify(action.body) } : {}) });
          if (!response.ok) throw new Error('The DNS provider did not confirm the challenge');
          return response.json() as Promise<unknown>;
        },
      };
      return { owner, broker, async authoritative(record: RunnerDnsChallengeRecord) {
        if (record.owner !== owner) return false;
        const names = await resolver.resolveNs(connection.zone.name);
        const addresses = (await Promise.all(names.slice(0, 8).map(async server => await resolver.resolve4(server).catch(() => [])))).flat();
        const publicAddresses = addresses.filter(address => isIP(address) === 4 &&
          !/^(?:0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(address));
        if (!publicAddresses.length) return false;
        const matches = await Promise.all(publicAddresses.map(async address => {
          const authoritative = new Resolver({ timeout: 1000, tries: 2 });
          authoritative.setServers([address]);
          const values = await authoritative.resolveTxt(owner).catch(() => []);
          return values.some(parts => parts.join('') === record.value);
        }));
        return matches.every(Boolean);
      } };
    },
  };
}
