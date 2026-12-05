import { createProductClient } from '@platfolio/ui/sdk';

export function productClient(request: Request) {
  const origin = process.env.PLATFOLIO_INTERNAL_API_ORIGIN ?? process.env.PLATFOLIO_URL;
  if (!origin) throw new Error('Configure the Platfolio API origin for the web gateway');
  return createProductClient({
    baseUrl: new URL('/api/v2', origin).href,
    fetch: (input) => fetch(input, { signal: AbortSignal.any([request.signal, AbortSignal.timeout(5000)]) }),
  });
}
