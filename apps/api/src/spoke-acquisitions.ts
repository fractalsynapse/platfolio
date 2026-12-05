import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { spokeAcquisitions } from '@platfolio/catalog';
import { customerLaunch, type BootConfig } from '@platfolio/control-plane';
import type { VerifyAcquisition } from '@platfolio/deployments/drafts';
import type { KernelContext } from '@platfolio/kernel';
import { bindOperatorReader } from './operator-reader.ts';
import type { RemoteCatalog } from './public-operations.ts';
import { bindProtectedOperation } from './protected-operation.ts';

export function bindSpokeAcquisitions(contract: ProductContract, context: KernelContext, config: BootConfig, request: typeof fetch) {
  const customer = config.role === 'private' ? config.customerLaunch : undefined;
  const worker = customer && customerLaunch(customer, request);
  const receipts = spokeAcquisitions(context.store, worker && ((teamId, input, requestKey) =>
    teamId === worker.teamId ? worker.call('marketplace-product-acquire', { ...input, requestKey }) :
      Promise.resolve({ ok: false, status: 404 })));
  const scope = (personId: string, teamId: unknown) => ({ personId, teamId: String(teamId) });
  const verify: VerifyAcquisition = async (target, app, receipt) => {
    if (!worker || worker.teamId !== target.teamId) return false;
    const result = await worker.call('marketplace-verify-receipt', {
      target: { ...app, teamId: target.teamId, provider: 'railway' }, receipt,
    });
    return Boolean(result.ok && (result.body as { verified?: unknown } | null)?.verified === true);
  };
  const browse: RemoteCatalog | undefined = worker && (async (path, query) => {
    const result = await worker.call('marketplace-product-browse', { path, query });
    if (result.ok && result.body && typeof result.body === 'object') return result.body;
    if (!result.ok && result.status === 404) return;
    throw new Error('The hub catalog is unavailable');
  });
  return {
    browse, verify,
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
