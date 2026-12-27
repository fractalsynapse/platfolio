import type { APIRoute } from 'astro';
import { feedback } from '../../../../server/feedback.ts';
import { current } from '../../../../../../fixtures/runtime/session.ts';

export const POST: APIRoute = ({ request, url, params }) => {
  if (params.projectId && params.projectId !== 'platfolio') return new Response(null, {status: 404});
  return feedback(new Request(url, request), current().state);
};
