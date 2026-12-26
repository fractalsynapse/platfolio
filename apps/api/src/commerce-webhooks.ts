import type { ProductContract } from '@platfolio/api-contract/product';
import type { MarketplaceCheckoutProvider } from '@platfolio/contracts';
import type { KernelContext } from '@platfolio/kernel';
import { productProblem } from './product-problem.ts';
import { operationPath } from './public-operations.ts';

export function bindCommerceWebhooks(contract: ProductContract, context: KernelContext, platform?: MarketplaceCheckoutProvider,
  connected?: MarketplaceCheckoutProvider) {
  return ([['receiveStripeEvent', platform], ['receiveConnectEvent', connected]] as const).map(([name, provider]) => {
    const operation = contract.operations.get(name)!;
    return {
      method: operation.method, path: operationPath(contract.base, operation),
      async request(request: Request) {
        if (!provider) return productProblem(404);
        const signature = request.headers.get('stripe-signature');
        if (!signature) return productProblem(401);
        try {
          const body = new Uint8Array(await request.arrayBuffer());
          if (!body.length) return productProblem(400);
          const notice = await provider.verifyEvent(body, signature);
          if (notice === undefined || (notice && notice.scope !== provider.scope)) return productProblem(401);
          if (notice) await context.store.enqueueMarketplacePaymentEvent(notice);
          return Response.json({ accepted: true }, { headers: { 'Cache-Control': 'no-store' } });
        } catch {
          return productProblem(503);
        }
      },
    };
  });
}
