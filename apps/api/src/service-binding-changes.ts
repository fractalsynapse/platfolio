import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { customerLaunch } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { serviceBindingChanges, type ServiceBindingReview } from '@platfolio/deployments/service-binding-changes';
import { serviceBindingReplacements, type ServiceReplacementReview } from '@platfolio/deployments/service-binding-replacements';
import type { serviceRetirements } from '@platfolio/deployments/service-retirements';
import { ServiceBindingConsumerResultSchema, ServiceBindingSuccessorResultSchema } from '../../../packages/contracts/src/service-binding-peer.ts';
import type { StoredWorkspaceReview } from '../../../packages/contracts/src/workspace-review.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { bindRecordTool } from './record-tool.ts';

export function bindServiceBindingChanges(contract: ProductContract, context: KernelContext, installationId: string, siteOrigin: string,
  worker: ReturnType<typeof customerLaunch>, retirement: ReturnType<typeof serviceRetirements>,
  serviceName: (personId: string, serviceId: string) => Promise<string | undefined>) {
  const replacements = serviceBindingReplacements(context.store, installationId, worker.teamId, siteOrigin, context.identity.config.issuer, async (command) => {
    const result = await worker.call('service-binding-successor', command);
    return result.ok ? ServiceBindingSuccessorResultSchema.safeParse(result.body).data : undefined;
  }, serviceName);
  const changes = serviceBindingChanges(context.store, installationId, worker.teamId, siteOrigin, context.identity.config.issuer, async (command) => {
    const result = await worker.call('service-binding-consumer', command);
    return result.ok ? ServiceBindingConsumerResultSchema.safeParse(result.body).data : undefined;
  }, Date.now, replacements.execute);
  const address = (personId: string, path: Record<string, unknown>) => ({ installationId, personId,
    teamId: String(path.teamId), appId: String(path.appId), environment: String(path.environment) });
  const plan = (personId: string, path: Record<string, unknown>, input: components['schemas']['BindingPlan'], key: string) =>
    input.action === 'retire_service' ? retirement.plan(address(personId, path), input.serviceId!, key)
      : input.action === 'replace' ? replacements.plan(address(personId, path), input, key) : changes.plan(address(personId, path), input, key);
  const timer = setInterval(() => {
    void changes.tick().catch(() => context.logger.warn('Could not reconcile pending consumer service bindings. Will retry.'));
  }, 5_000);
  timer.unref();
  return {
    async cancel(review: ServiceReplacementReview, saved: StoredWorkspaceReview) {
      const result = await replacements.cancel(review, saved);
      if (result.status === 202) void changes.tick().catch(() => undefined);
      return result;
    },
    async apply(review: ServiceBindingReview | ServiceReplacementReview, saved: StoredWorkspaceReview, approvalId: string, retry = false) {
      if (review.intent !== 'replace') return changes.apply(review, saved, approvalId, retry);
      const result = await replacements.apply(review, saved, approvalId, retry);
      if (result.status === 202) void changes.tick().catch(() => undefined);
      return result;
    },
    operation(review: ServiceBindingReview | ServiceReplacementReview, saved: StoredWorkspaceReview) {
      return review.intent === 'replace' ? replacements.operation(review, saved) : changes.operation(review, saved);
    },
    route: bindProtectedOperation(contract, context, 'planBindingChange', ({ operator, path, body, headers }) =>
      plan(operator.person.id, path, body as components['schemas']['BindingPlan'], headers.get('Idempotency-Key')!)),
    tool: bindRecordTool(contract, 'planBindingChange', (args, personId) =>
      plan(personId, args, args.input as components['schemas']['BindingPlan'], String(args.requestKey)), 'preview'),
    async close() { clearInterval(timer); await changes.close(); },
  };
}
