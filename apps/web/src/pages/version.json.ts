import type { APIRoute } from 'astro';
import { domainSignInProbe, workspaceCommit } from '../server/domain-sign-in.ts';
import { verifiedWorkspaceDomain } from '../server/session.ts';

export const GET: APIRoute = async ({ request }) => {
  const commit = workspaceCommit();
  const headers = { 'Cache-Control': 'no-store' } as Record<string, string>;
  const binding = domainSignInProbe(request, commit);
  if (binding) {
    const verified = await verifiedWorkspaceDomain(binding).catch(() => false);
    headers['X-Platfolio-Workspace-Domain-Sign-In'] = verified ? 'verified' : 'pending';
  }
  return Response.json({ commit }, { headers });
};
