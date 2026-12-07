import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { customerLaunch } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { serviceBindingChanges } from '@platfolio/deployments/service-binding-changes';
import type { serviceRetirements } from '@platfolio/deployments/service-retirements';
import { ServiceBindingConsumerResultSchema } from '../../../packages/contracts/src/service-binding-peer.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { bindRecordTool } from './record-tool.ts';

export function bindServiceBindingChanges(contract: ProductContract, context: KernelContext, installationId: string, siteOrigin: string,
  worker: ReturnType<typeof customerLaunch>, retirement: ReturnType<typeof serviceRetirements>) {
  const changes = serviceBindingChanges(context.store, installationId, worker.teamId, siteOrigin, context.identity.config.issuer, async (command) => {
    const result = await worker.call('service-binding-consumer', command);
    return result.ok ? ServiceBindingConsumerResultSchema.safeParse(result.body).data : undefined;
  });
  const address = (personId: string, path: Record<string, unknown>) => ({ installationId, personId,
    teamId: String(path.teamId), appId: String(path.appId), environment: String(path.environment) });
  const plan = (personId: string, path: Record<string, unknown>, input: components['schemas']['BindingPlan'], key: string) =>
    input.action === 'retire_service' ? retirement.plan(address(personId, path), input.serviceId!, key)
      : changes.plan(address(personId, path), input, key);
  const timer = setInterval(() => {
    void changes.tick().catch(() => context.logger.warn('Could not reconcile pending consumer service bindings. Will retry.'));
  }, 5_000);
  timer.unref();
  return {
    ...changes,
    route: bindProtectedOperation(contract, context, 'planBindingChange', ({ operator, path, body, headers }) =>
      plan(operator.person.id, path, body as components['schemas']['BindingPlan'], headers.get('Idempotency-Key')!)),
    tool: bindRecordTool(contract, 'planBindingChange', (args, personId) =>
      plan(personId, args, args.input as components['schemas']['BindingPlan'], String(args.requestKey)), 'preview'),
    async close() { clearInterval(timer); await changes.close(); },
  };
}
