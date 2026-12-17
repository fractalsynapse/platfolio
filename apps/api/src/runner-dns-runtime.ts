import type { IntegrationState } from '../../../packages/contracts/src/integration-state.ts';
import type { RunnerDnsBinding, RunnerDnsBroker, RunnerDnsChallengeRecord } from '../../../packages/contracts/src/runner-dns-challenge.ts';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import type { RunnerSchemas as Model } from '../../../packages/workspaces/src/server-runner-wire.ts';
import type { OpenRunnerDns } from './managed-runner-dns.ts';

type DnsPreference = Extract<Model['ServerRunnerTlsPreference'], { mode: 'dns_01' }>;

export function runnerDnsRuntime(state: IntegrationState, runtime: ReturnType<typeof runtimeIntegrations>,
  authorize: (scope: Model['ServerRunnerIssuerScope'], preference: DnsPreference, owner: string) => Promise<{
    broker: RunnerDnsBroker;
    owner: string;
    authoritative(record: RunnerDnsChallengeRecord): Promise<boolean>;
  } | undefined>) {
  return async <T>(target: Model['ServerRunnerProfileTarget'], operation: (connection: OpenRunnerDns) => Promise<T>) => {
    const preference = target.tls;
    if (preference.mode !== 'dns_01' || !target.challengeOwner) return;
    const release = await state.release(preference.dnsReleaseId);
    if (!release || release.evidence.bundleDigest !== preference.bundleDigest) return;
    const { name, platfolioIntegration } = release.evidence.manifest;
    const dns = platfolioIntegration.capabilities.find(capability => capability.name === 'dns' &&
      capability.permissions.some(permission => permission.operation === 'manage-acme-challenge' &&
        permission.resource === 'dns-zone' && permission.access === 'write'));
    if (!dns) return;
    const process = target.scope.installationRole === 'hub' ? 'api' : 'installation-worker';
    if (!dns.targets.some(selection => selection.role === target.scope.installationRole && selection.process === process)) return;
    return runtime.use({ kind: 'team', teamId: target.scope.teamId }, name, process, 'dns', async (binding, active) => {
      if (active.releaseId !== preference.dnsReleaseId || active.bundleDigest !== preference.bundleDigest) return;
      const adapter = binding as Partial<RunnerDnsBinding>;
      if (typeof adapter.connectChallenge !== 'function') return;
      const grant = await authorize(target.scope, preference, target.challengeOwner!);
      if (!grant) return;
      return operation({ adapter: adapter.connectChallenge({ zone: { id: preference.zoneId, name: preference.zoneName },
        owner: grant.owner, broker: grant.broker }), authoritative: grant.authoritative });
    });
  };
}
