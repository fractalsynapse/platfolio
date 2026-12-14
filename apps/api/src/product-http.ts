import type { ProductContract } from '@platfolio/api-contract/product';
import type { Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { productProblem } from './product-problem.ts';
import { operationPath, type Groups } from './public-operations.ts';

type Route = {
  method: string;
  path: string;
  request(request: Request, groups: Groups): Response | Promise<Response>;
};

export function productRouteRegistry(app: Hono, contract: ProductContract, permits: (scope: string) => boolean) {
  const scopes = new Map(Array.from(contract.operations.values(), (operation) =>
    [operation.method + ' ' + operationPath(contract.base, operation), operation.installation]));
  return (routes: readonly Route[], maxSize?: number) => {
    for (const route of routes) {
      const scope = scopes.get(route.method + ' ' + route.path);
      if (scope !== undefined && !permits(scope)) continue;
      const handle = ({ req }: Context) => route.request(req.raw, { path: req.param(), query: req.query() });
      if (maxSize === undefined) app.on(route.method, route.path, handle);
      else app.on(route.method, route.path, bodyLimit({ maxSize, onError: () => productProblem(400) }), handle);
    }
  };
}
