import type { APIRoute } from 'astro';
import { avatarAssetPrefix } from '@platfolio/api-contract/avatars';
import { productApiOrigin } from '../../../server/product.ts';

export const GET: APIRoute = async ({ request, params, locals }) => {
  const id = params.id ?? '';
  const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
  if (!/^[a-f0-9]{64}$/.test(id)) return new Response(null, { status: 404, headers });
  try {
    const identity = locals.identity;
    const asset = await fetch(new URL(avatarAssetPrefix + '/' + id, productApiOrigin()), {
      redirect: 'error',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(5000)]),
      headers: identity.state === 'authenticated' ? { Authorization: 'Bearer ' + identity.access } : {},
    });
    if (asset.ok && asset.headers.get('Content-Type') === 'image/webp') {
      return new Response(asset.body, { headers: { ...headers, 'Content-Type': 'image/webp' } });
    }
    return new Response(null, { status: asset.status === 404 ? 404 : 503, headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
};
