import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import type { CloudflareTarget } from '../../../packages/contracts/src/cloudflare-domain-integration.ts';
import { effectiveIntegration } from '../../../packages/contracts/src/integration-state.ts';
import type { CloudflareDnsBinding } from './installation-integration-driver.ts';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { appDomains, type ManagedAppDns } from '@platfolio/deployments/domains';
import type { KernelContext } from '@platfolio/kernel';
import type { customerLaunch } from '@platfolio/control-plane';
import type { ReadConnection } from '@platfolio/deployments/reviews';
import { ObservedAppDomainsSchema } from '../../../packages/contracts/src/app-domain.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { bindRecordTool } from './record-tool.ts';

export function bindAppDomains(contract: ProductContract, context: KernelContext, worker: ReturnType<typeof customerLaunch>,
  installationId: string, siteOrigin: string, hosting: ReadConnection, runtime?: ReturnType<typeof runtimeIntegrations>) {
  const dns = runtime && managedCloudflare(context, runtime);
  const domain = appDomains(context.store, worker.teamId, installationId, siteOrigin, hosting, async (input) => {
    const result = await worker.call('hosting-app-domains', input);
    return result.ok ? ObservedAppDomainsSchema.safeParse(result.body).data : undefined;
  }, dns);
  const address = (personId: string, raw: Record<string, unknown>) => ({
    personId, teamId: String(raw.teamId), appId: String(raw.appId), environment: String(raw.environment),
  });
  const plan = 'planDomain';
  return {
    ...domain,
    reader: bindOperatorReader(contract, context, 'listDomains', (personId, { path, query }) =>
      domain.list(address(personId, path), typeof query.limit === 'number' ? query.limit : 30,
        typeof query.cursor === 'string' ? query.cursor : undefined)),
    routes: [
      bindProtectedOperation(contract, context, plan, ({ operator, path, body, headers }) =>
        domain.plan(address(operator.person.id, path), body as components['schemas']['DomainPlan'], headers.get('Idempotency-Key')!)),
      bindProtectedOperation(contract, context, 'probeDomain', ({ operator, path, body, headers }) =>
        domain.probe(address(operator.person.id, path), (body as components['schemas']['DomainRefresh']).domainId, headers.get('Idempotency-Key')!)),
    ],
    tool: bindRecordTool(contract, plan, (args, personId) =>
      domain.plan(address(personId, args), args.input as components['schemas']['DomainPlan'], String(args.requestKey)), 'preview'),
  };
}


function managedCloudflare(context: KernelContext, runtime: ReturnType<typeof runtimeIntegrations>): ManagedAppDns {
  const name = '@platfolio/cloudflare';
  const scope = ({ teamId, appId }: CloudflareTarget) => ({ kind: 'platform' as const, teamId, platformId: appId });
  const address = (target: Parameters<ManagedAppDns['preview']>[0], hostname: string): CloudflareTarget => ({
    teamId: target.target.teamId, appId: target.target.id, environment: target.environment, hostname,
  });
  return {
    async preview(target, hostname) {
      const selected = address(target, hostname);
      const active = await effectiveIntegration(context.store.runtimeIntegrations, scope(selected), name);
      if (active?.state === 'disabled') return { blocker: 'Enable Cloudflare for this platform to manage its DNS records.' };
      if (!active) return;
      const result = await runtime.use(scope(selected), name, 'installation-worker', 'dns', async (binding, pin) => {
        const zone = await (binding as CloudflareDnsBinding).preview(selected);
        return 'blocker' in zone ? zone : { changeId: pin.changeId, bundleDigest: pin.bundleDigest, zone };
      }).catch(() => undefined);
      return result ?? { blocker: 'The installation worker could not verify the active Cloudflare connection.' };
    },
    async apply(target, hostname, review, attach) {
      const selected = address(target, hostname);
      return runtime.use(scope(selected), name, 'installation-worker', 'dns', async (binding, pin) => {
        if (pin.changeId !== review.changeId || pin.bundleDigest !== review.bundleDigest) return;
        const dns = binding as CloudflareDnsBinding;
        const current = await dns.preview(selected);
        if ('blocker' in current || current.zoneId !== review.zone.zoneId || current.zoneName !== review.zone.zoneName ||
            current.vaultRevision !== review.zone.vaultRevision || current.recordId !== review.zone.recordId ||
            current.recordTarget !== review.zone.recordTarget) return;
        const result = await attach();
        if (result?.outcome !== 'observed') return { result };
        const actual = result.domains.find(({ host }) => host === hostname);
        const records = actual?.records.filter(record => record.type === 'CNAME' &&
          record.fqdn.toLowerCase().replace(/\.$/, '') === hostname);
        if (records?.length !== 1) return { result, managedDns: 'pending' as const };
        const canonicalTarget = records[0]!.value.toLowerCase().replace(/\.$/, '');
        const verificationName = '_railway-verify.' + hostname;
        const ownership = actual?.records.filter(record => record.type === 'TXT' &&
          record.fqdn.toLowerCase().replace(/\.$/, '') === verificationName && record.purpose === 'ownership').map(record => record.value) ?? [];
        const verified = await dns.apply(selected, current, canonicalTarget, ownership).catch(() => false);
        return { result, managedDns: verified ? 'verified' as const : 'pending' as const };
      }).catch(() => undefined);
    },
  };
}
