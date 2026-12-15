import { createProductClient } from '@platfolio/ui/sdk';

// These reads can wait for the private worker's bounded provider checks.
export const hostingReadTimeout = 18_000;

export function productApiOrigin() {
  const origin = process.env.PLATFOLIO_INTERNAL_API_ORIGIN ?? process.env.PLATFOLIO_URL;
  if (!origin) throw new Error('Configure the Platfolio API origin for the web gateway');
  return origin;
}

export function productClient(request: Request, access?: string, timeout = 5000) {
  return createProductClient({
    baseUrl: new URL('/api/v2', productApiOrigin()).href,
    ...(access ? { headers: { Authorization: 'Bearer ' + access } } : {}),
    fetch: (input) => fetch(input, { signal: AbortSignal.any([request.signal, AbortSignal.timeout(timeout)]) }),
  });
}
