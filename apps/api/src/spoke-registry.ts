import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { customerLaunch, type BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { bindOperatorReader } from './operator-reader.ts';

export function bindSpokeRegistry(contract: ProductContract, context: KernelContext, config: BootConfig, request: typeof fetch) {
  const customer = config.role === 'private' ? config.customerLaunch : undefined;
  if (!customer) return [];
  const worker = customerLaunch(customer, request);
  return [bindOperatorReader(contract, context, 'getRegistry', async (personId, { path }) => {
    if (path.teamId !== worker.teamId || !(await context.store.getTeamMember(worker.teamId, personId)).ok) return { status: 404 };
    const result = await worker.call('registry-status');
    return result.ok ? { status: 200, body: result.body as components['schemas']['Registry'] }
      : { status: 503, reason: 'The private registry status is unavailable. Check the workspace worker and retry.' };
  })];
}
