import type { APIRoute } from 'astro';
import { productClient } from '../../server/product.ts';

export const GET: APIRoute = async ({ locals, request, url }) => {
  if (locals.identity.state !== 'authenticated') return new Response(null, { status: 401 });
  const q = url.searchParams.get('q') ?? '';
  const scope = url.searchParams.get('scope');
  if (scope !== 'team' && scope !== 'installation' && scope !== 'marketplace') return new Response(null, { status: 400 });
  const teamId = url.searchParams.get('teamId');
  const cursor = url.searchParams.get('cursor');
  try {
    const { data, response } = await productClient(request, locals.identity.access).GET('/search', { params: { query: {
      q, scope, ...(teamId ? { teamId } : {}), ...(cursor ? { cursor } : {}),
    } } });
    if (data) return Response.json(data);
    return new Response(null, { status: response.status });
  } catch {
    return new Response(null, { status: 503 });
  }
};
