import type { APIRoute } from 'astro';
import { productApiOrigin } from '../../../../../../../../../server/product.ts';
import { readTeamPage } from '../../../../../../../../../server/team.ts';

export const GET: APIRoute = async context => {
  const hidden = () => new Response(null, { status: 404 });
  if (context.locals.gateway.role !== 'spoke' || context.locals.identity.state !== 'authenticated') return hidden();
  const { projectId, reportId, attachmentId } = context.params;
  if (!projectId || !reportId || !attachmentId) return hidden();
  const team = await readTeamPage(context);
  if (team.state !== 'ready' || team.team.role !== 'owner') return hidden();
  const [teamPath, project, report, file] = [team.team.id, projectId, reportId, attachmentId].map(encodeURIComponent);
  const response = await fetch(new URL(`/api/v2/teams/${teamPath}/support/projects/${project}/reports/${report}/attachments/${file}`, productApiOrigin()), {
    headers: { Authorization: 'Bearer ' + context.locals.identity.access }, redirect: 'error',
    signal: AbortSignal.any([context.request.signal, AbortSignal.timeout(10_000)]),
  }).catch(() => undefined);
  if (response?.status !== 200 || !response.body) return hidden();
  return new Response(response.body, { headers: {
    'Cache-Control': 'private, no-store', 'Content-Type': 'application/octet-stream', 'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': response.headers.get('Content-Disposition') ?? 'attachment',
  } });
};
