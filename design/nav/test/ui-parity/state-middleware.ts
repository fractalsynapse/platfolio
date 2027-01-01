import {dnsPath} from '../../../fixtures/operations/dns-choice.ts';
import type { MiddlewareHandler } from 'astro';

// This integration runs after the real gateway. No request parameter or cookie
// selects the inputs. Only the lane's private, single-case fixture store can.
export const onRequest: MiddlewareHandler = async ({ locals, url, request }, next) => {
  const api = new URL(process.env.PLATFOLIO_INTERNAL_API_ORIGIN!);
  if (api.protocol !== 'http:' || api.hostname !== '127.0.0.1')
    throw Error('Expected loopback fixture store');
  if (request.method==='POST' && url.pathname===dnsPath && !url.search) {
    const body=await request.clone().text();
    if (new URLSearchParams(body).has('dns')) {
      if (request.headers.get('origin')!==url.origin) return new Response(null,{status:403});
      const result=await fetch(new URL('/dns-choice',api),{method:'POST',body,redirect:'error'});
      return new Response(null,result.ok?{status:303,headers:{location:dnsPath}}:{status:result.status});
    }
  }
  if (request.method === 'POST' && url.pathname.endsWith('/agent'))
    locals.pageInputs = { supportAuthorization: '/support-authorization' };
  if (request.method === 'GET' && request.headers.get('sec-fetch-dest') === 'document') {
    const response = await fetch(new URL('/inputs', api), {
      method: 'POST',
      body: url.pathname + url.search,
      redirect: 'error',
    });
    if (!response.ok) throw Error('Missing paired inputs for ' + url.pathname);
    const { pageInputs, workspaceOutcome } = await response.json();
    locals.pageInputs = pageInputs;
    locals.workspaceOutcome = workspaceOutcome;
    // Supply the second application registration through the normal layout
    // interface. The feedback frame, messages and tabs remain product code.
    const presentation = locals.presentation;
    locals.presentation = {
      ...presentation,
      async workspace(...args) {
        const data = await presentation.workspace(...args);
        return { ...data, applications: [{ id: 'chat', label: 'Chat', src: '/chat' }] };
      },
    };
  }
  return next();
};
