import type { APIRoute } from 'astro';
import { current } from '../../../../../../../../../../../fixtures/runtime/session.ts';
import { dispatch } from '../../../../../../../../../../../fixtures/operations/product.ts';

export const GET: APIRoute = async ({ locals }) => {
  const {state}=current();
  // Use the product address preserved across the preview route rewrite.
  const url=locals.productUrl;
  const match=url && /^\/dashboard\/teams\/([a-z0-9-]+)\/support\/([a-z0-9-]+)\/feedback\/([a-z0-9-]+)\/files\/([a-z0-9-]+)$/.exec(url.pathname);
  if (!match || url?.search || locals.identity.state!=='authenticated' || locals.gateway.role!=='spoke')
    return new Response(null,{status:404});
  const [,team,project,report,file]=match;
  const result=await dispatch(state,new Request('https://design.invalid/api/v2/teams/'+team+
    '/support/projects/'+project+'/reports/'+report+'/attachments/'+file));
  if (result.status!==200 || !result.body) return new Response(null,{status:404});
  return new Response(result.body,{headers:{
    'Cache-Control':'private, no-store','Content-Type':'application/octet-stream','X-Content-Type-Options':'nosniff',
    'Content-Disposition':result.headers.get('Content-Disposition')??'attachment',
  }});
};
