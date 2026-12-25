import type { APIRoute } from 'astro';
import { productClient } from '../../../../server/product.ts';
import { redirect, sessionUnavailable } from '../../../../server/session.ts';

export const GET: APIRoute = async ({ locals, params, request }) => {
  if (locals.gateway.role !== 'hub' || !params.teamId || !params.orderId) return new Response(null, { status: 404 });
  if (locals.identity.state !== 'authenticated') return sessionUnavailable();
  const client = productClient(request, locals.identity.access);
  const result = await client.GET('/teams/{teamId}', { params: { path: { teamId: params.teamId } } }).catch(() => undefined);
  if (result?.response.status === 404 || (result?.data && result.data.role !== 'owner')) return new Response(null, { status: 404 });
  if (!result?.data) return sessionUnavailable();
  return redirect('/dashboard/teams/' + encodeURIComponent(result.data.slug) + '/orders/' + encodeURIComponent(params.orderId));
};
