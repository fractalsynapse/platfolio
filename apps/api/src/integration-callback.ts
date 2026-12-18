import type { ProductContract } from '@platfolio/api-contract/product';
import { productProblem } from './product-problem.ts';
import { declaredParameters, operationPath, validateParameters } from './public-operations.ts';

type Consent = { code: string; state: string; issuer: string; error: string };

export function integrationCallback(contract: ProductContract, siteOrigin: string, provider: string, complete: (input: Consent, request: Request) => Promise<string | undefined>) {
  const operation = contract.operations.get('completeIntegration')!;
  const callbackPath = operationPath(contract.base, operation);
  const parameters = declaredParameters(contract.api, operation);
  const callback = async (input: Request, integrationId: string) => {
    if (integrationId !== provider) return productProblem(404);
    const query = new URL(input.url).searchParams;
    const keys = ['state', 'code', 'error', 'iss'];
    if (keys.some((key) => query.getAll(key).length > 1) || (query.get('iss')?.length ?? 0) > 1024) return productProblem(400);
    const checked = validateParameters(contract.api, parameters, { path: { integrationId }, query: Object.fromEntries(query) });
    if (!checked.valid) return productProblem(400);
    const destination = await complete({ state: String(checked.input.query.state), code: String(checked.input.query.code ?? ''),
      error: String(checked.input.query.error ?? ''), issuer: query.get('iss') ?? '' }, input);
    if (!destination) return productProblem(404);
    return new Response(null, { status: 303, headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
      Location: new URL(destination, siteOrigin).href } });
  };
  return { callbackPath, callback };
}
