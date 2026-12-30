import type { APIRoute } from 'astro';
import { identityPage } from '../server/identity.ts';
import { current } from '../../../fixtures/runtime/session.ts';
export const GET: APIRoute = ({ url }) => {
  const { id, screen, state } = current();
  if (state.scenario==='identity-private' && !url.search)
    return new Response(null,{status:303,headers:{location:'/sign-in?step=private'}});
  return identityPage(
    '/sign-in',
    '/preview/' + id + '/' + screen,
    false,
    url.searchParams.get('step') ?? '',
    state.installation.role === 'spoke',
  );
};
