import { runnerIntegrationScope } from './server-native-release.ts';
import type { DnsProofScope } from './runner-dns-broker.ts';
import { effectiveIntegration, type IntegrationState } from '../../../packages/contracts/src/integration-state.ts';
import type { RunnerDnsBinding, RunnerDnsBroker, RunnerDnsChallengeRecord } from '../../../packages/contracts/src/runner-dns-challenge.ts';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import type { RunnerSchemas as Model } from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import type { OpenRunnerDns } from './managed-runner-dns.ts';

type DnsPreference = Extract<Model['ServerRunnerTlsPreference'], { mode: 'dns_01' }>;

type Authorize = (scope: Model['ServerRunnerIssuerScope'], preference: DnsPreference, owner: string, proof: DnsProofScope) => Promise<{
    broker: RunnerDnsBroker;
    owner: string;
    authoritative(record: RunnerDnsChallengeRecord): Promise<boolean>;
  } | undefined>;

export function runnerDnsRuntime(state: IntegrationState, runtime: ReturnType<typeof runtimeIntegrations>, authorize?: Authorize) {
  return async <T>(target: Model['ServerRunnerProfileTarget'], proof: DnsProofScope, operation: (connection: OpenRunnerDns) => Promise<T>, grantFor = authorize) => {
    const preference = target.tls;
    if (!grantFor || preference.mode !== 'dns_01' || !target.challengeOwner) return;
    const release = await state.release(preference.dnsReleaseId);
    if (!release || release.evidence.bundleDigest !== preference.bundleDigest) return;
    const { name, platfolioIntegration } = release.evidence.manifest;
    const dns = platfolioIntegration.capabilities.find(capability => capability.name === 'dns' &&
      capability.permissions.some(permission => permission.operation === 'manage-acme-challenge' &&
        permission.resource === 'dns-zone' && permission.access === 'write'));
    if (!dns) return;
    const process = 'api';
    if (!dns.targets.some(selection => selection.role === target.scope.installationRole && selection.process === process)) return;
    return runtime.use(runnerIntegrationScope(target.scope), name, process, 'dns', async (binding, active) => {
      if (active.releaseId !== preference.dnsReleaseId || active.bundleDigest !== preference.bundleDigest) return;
      const adapter = binding as Partial<RunnerDnsBinding>;
      if (typeof adapter.connectChallenge !== 'function') return;
      const grant = await grantFor(target.scope, preference, target.challengeOwner!, proof);
      if (!grant) return;
      return operation({ owner: grant.owner, adapter: adapter.connectChallenge({ zone: { id: preference.zoneId, name: preference.zoneName },
        owner: grant.owner, broker: grant.broker }), authoritative: grant.authoritative });
    });
  };
}

export function marketplaceDnsChoices(state: IntegrationState,
  configured: (scope: Model['ServerRunnerIssuerScope']) => Promise<Model['ServerRunnerDnsChoice'][]>) {
  return async (scope: Model['ServerRunnerIssuerScope']) => Promise.all((await configured(scope)).map(async choice => {
    const release = await state.release(choice.releaseId);
    if (!release || release.evidence.bundleDigest !== choice.bundleDigest || release.evidence.manifest.name !== choice.packageName ||
        !release.evidence.manifest.platfolioIntegration.capabilities.some(capability => capability.name === 'dns' &&
          capability.targets.some(target => target.process === 'api' && target.role === scope.installationRole) &&
          capability.permissions.some(permission => permission.operation === 'manage-acme-challenge' && permission.resource === 'dns-zone'))) {
      return { ...choice, state: 'incompatible' as const };
    }
    if (scope.installationRole === 'hub' && (await state.publication(choice.releaseId))?.placement !== 'hub_and_spokes') {
      return { ...choice, state: 'withdrawn' as const };
    }
    const active = await effectiveIntegration(state, runnerIntegrationScope(scope), choice.packageName);
    return active?.state === 'enabled' && active.releaseId === choice.releaseId && active.installationRole === scope.installationRole
      ? choice : { ...choice, state: 'activation_required' as const };
  }));
}

export function runnerTlsPreferenceAvailable(choices: Model['ServerRunnerDnsChoice'][], role: Model['ServerRunnerIssuerScope']['installationRole'],
  preference: Model['ServerRunnerTlsPreference']) {
  if (preference.mode === 'existing_certificate') return true;
  const hub = role === 'hub';
  if (hub !== (preference.credentialMode === 'hub_oauth_bootstrap')) return false;
  return choices.some(choice => choice.state === (hub ? 'authorization_required' : 'available') &&
    (hub ? choice.credentialMode === 'hub_oauth_bootstrap' && choice.providerAccountId === preference.providerAccountId :
      choice.credentialMode !== 'hub_oauth_bootstrap' && !preference.providerAccountId) && choice.connectionId === preference.connectionId &&
    choice.connectionRevision === preference.connectionRevision && choice.releaseId === preference.dnsReleaseId &&
    choice.bundleDigest === preference.bundleDigest && choice.zones?.some(zone => zone.id === preference.zoneId && zone.name === preference.zoneName));
}
