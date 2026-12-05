import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { spokeAcquisitions } from '@platfolio/catalog';
import { customerLaunch, type BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';

export function bindSpokeAcquisitions(contract: ProductContract, context: KernelContext, config: BootConfig, request: typeof fetch) {
  const customer = config.role === 'private' ? config.customerLaunch : undefined;
  const worker = customer && customerLaunch(customer, request);
  const receipts = spokeAcquisitions(context.store, worker && ((teamId, input, requestKey) =>
    teamId === worker.teamId ? worker.call('marketplace-product-acquire', { ...input, requestKey }) :
      Promise.resolve({ ok: false, status: 404 })));
  const scope = (personId: string, teamId: unknown) => ({ personId, teamId: String(teamId) });
  return {
    readers: [
      bindOperatorReader(contract, context, 'listReceipts', async (personId, { path, query }) => {
        const body = await receipts.list(scope(personId, path.teamId), typeof query.limit === 'number' ? query.limit : 30,
          typeof query.cursor === 'string' ? query.cursor : undefined);
        return body ? { status: 200, body } : { status: 404 };
      }),
      bindOperatorReader(contract, context, 'getReceipt', async (personId, { path }) => {
        const body = await receipts.read(scope(personId, path.teamId), String(path.receiptId));
        return body ? { status: 200, body } : { status: 404 };
      }),
    ],
    acquire: bindProtectedOperation(contract, context, 'acquireRelease', ({ operator, path, body, headers }) =>
      receipts.acquire(scope(operator.person.id, path.teamId), body as components['schemas']['Acquire'],
        headers.get('Idempotency-Key')!)),
  };
}
