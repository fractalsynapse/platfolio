import type { APIRoute } from 'astro';
import { feedbackProject, feedbackResponse, retainedFeedback } from '../server/feedback.ts';

export const POST: APIRoute = async ({ locals, request }) => {
  if (locals.identity.state !== 'authenticated') return new Response(null, { status: 401 });
  const project = await feedbackProject(request);
  if (!project?.allowedOrigins.includes(locals.browserOrigin)) return new Response(null, { status: 404 });
  const response = await retainedFeedback(request, 'handoffs', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + locals.identity.access },
    body: JSON.stringify({ origin: locals.browserOrigin, projectId: project.id }),
  }).catch(() => undefined);
  return response ? feedbackResponse(response) : new Response(null, { status: 503 });
};
