import { Resolver } from 'node:dns/promises';
import { scopedRunnerDns, type DnsProofScope } from './runner-dns-broker.ts';
import { runnerDnsConnectionId, runnerDnsVaultConfig, runnerDnsVaultDocument, type RunnerDnsVaultGrant } from '../../../packages/contracts/src/runner-dns-challenge.ts';
import type { RunnerSchemas as Model } from '../../../integrations/server/src/fleet/server-runner-wire.ts';

type Policy = Extract<Model['ServerRunnerTlsPreference'], { mode: 'dns_01' }>;

export function runnerDnsVault(config: string, request: typeof fetch = fetch) {
  const vault = runnerDnsVaultConfig.parse(JSON.parse(config));
  const origin = new URL(vault.origin);
  async function grants(scope: Model['ServerRunnerIssuerScope']) {
    const path = 'v1/customer-launch/data/server-runner-dns/' +
      [scope.installationRole, scope.installationId, scope.teamId].map(value => encodeURIComponent(runnerDnsConnectionId.parse(value))).join('/');
    const response = await request(new URL(origin.pathname.replace(/\/$/, '') + '/' + path, origin.origin), {
      headers: { 'X-Vault-Token': vault.token }, redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    if (response.status === 404) return { version: 0, grants: [] as RunnerDnsVaultGrant[] };
    if (!response.ok) throw new Error('The installation Vault rejected the runner DNS connection read');
    const { data } = runnerDnsVaultDocument.parse(await response.json());
    return { version: data.metadata.version, grants: data.data.grants };
  }

  return {
    async choices(scope: Model['ServerRunnerIssuerScope']): Promise<Model['ServerRunnerDnsChoice'][]> {
      const found = await grants(scope);
      return found.grants.map(row => ({ connectionId: row.id, connectionRevision: found.version, releaseId: row.releaseId,
        packageName: row.packageName, bundleDigest: row.bundleDigest, state: 'available', zones: [row.zone] }));
    },
    async authorize(scope: Model['ServerRunnerIssuerScope'], preference: Policy, name: string, proof: DnsProofScope) {
      if (preference.credentialMode === 'hub_oauth_bootstrap') return;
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
      return scopedRunnerDns({ zone: connection.zone.name, provider: connection.providerBase, collection: connection.recordsPath,
        owner, proof, token: () => connection.providerToken }, request);
    },
  };
}
