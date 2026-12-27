import type { APIRoute } from 'astro';
import { current } from '../../../../../../../../../../../fixtures/runtime/session.ts';

export const GET: APIRoute = ({ params }) => {
  const { state } = current();
  const entry = state.triage.queue.find(item => item.report.id === params.reportId);
  if (params.teamSlug !== 'fractalsynapse' || params.projectId !== 'platfolio' || params.attachmentId !== 'note' ||
      !entry?.report.attachments?.length || !state.teams.some(t => t.id === params.teamSlug && t.role === 'owner'))
    return new Response(null, {status: 404});
  return new Response(state.triage.file, {headers: {'Content-Type': 'text/plain', 'Cache-Control': 'no-store'}});
};
