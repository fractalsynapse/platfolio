import type { APIRoute } from 'astro';
import { feedbackProject } from '../../server/feedback.ts';

export const GET: APIRoute = async ({ request, url, locals, redirect }) => {
  const origin = url.searchParams.get('host');
  const project = await feedbackProject(request);
  if (!origin || project?.role !== 'private' || project.intakeOrigin !== locals.browserOrigin ||
      !project.allowedOrigins.includes(origin)) return new Response(null, { status: 404 });
  const next = '/embed/support/' + encodeURIComponent(project.id) + '/submit?origin=' + encodeURIComponent(origin);
  return redirect(next, 307);
};
