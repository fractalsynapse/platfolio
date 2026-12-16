import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import type { customerLaunch } from '@platfolio/control-plane';
import { appHealth, type CheckServerHealth } from '@platfolio/deployments/health';
import type { ReadConnection } from '@platfolio/deployments/reviews';
import { ObservedAppDomainsSchema } from '../../../packages/contracts/src/app-domain.ts';
import { bindProtectedOperation } from './protected-operation.ts';

export function bindAppHealth(contract: ProductContract, context: KernelContext, worker: ReturnType<typeof customerLaunch>,
  installationId: string, siteOrigin: string, hosting: ReadConnection, checkServer?: CheckServerHealth) {
  const health = appHealth(context.store, installationId, siteOrigin, worker.teamId, hosting, async (input) => {
    const result = await worker.call('hosting-app-domains', input);
    return result.ok ? ObservedAppDomainsSchema.safeParse(result.body).data : undefined;
  }, Date.now, checkServer);
  const request = bindProtectedOperation(contract, context, 'checkEnvironment', ({ operator, path, body, headers }) =>
    health.request({ personId: operator.person.id, teamId: String(path.teamId), appId: String(path.appId), environment: String(path.environment) },
      (body as components['schemas']['AppProbe']).kind, headers.get('Idempotency-Key')!));
  return { read: health.read, request };
}
