import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { appDomains } from '@platfolio/deployments/domains';
import type { KernelContext } from '@platfolio/kernel';
import type { customerLaunch } from '@platfolio/control-plane';
import type { ReadConnection } from '@platfolio/deployments/reviews';
import { ObservedAppDomainsSchema } from '../../../packages/contracts/src/app-domain.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { bindRecordTool } from './record-tool.ts';

export function bindAppDomains(contract: ProductContract, context: KernelContext, worker: ReturnType<typeof customerLaunch>,
  installationId: string, siteOrigin: string, hosting: ReadConnection) {
  const domain = appDomains(context.store, worker.teamId, installationId, siteOrigin, hosting, async (input) => {
    const result = await worker.call('hosting-app-domains', input);
    return result.ok ? ObservedAppDomainsSchema.safeParse(result.body).data : undefined;
  });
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
