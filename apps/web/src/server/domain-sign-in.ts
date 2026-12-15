import { createHash } from 'node:crypto';
import { webGateway } from './gateway.ts';
import { browserSiteOrigin } from './oidc.ts';

export function workspaceCommit() {
  return process.env.PLATFOLIO_COMMIT ?? '0000000000000000000000000000000000000000';
}

function signInAddress() {
  return process.env.PLATFOLIO_PRIMARY_SITE_DOMAIN_ID
    ? { id: process.env.PLATFOLIO_PRIMARY_SITE_DOMAIN_ID, origin: process.env.PLATFOLIO_SITE_ORIGIN }
    : { id: process.env.PLATFOLIO_ADDITIONAL_SITE_DOMAIN_ID, origin: process.env.PLATFOLIO_ADDITIONAL_SITE_ORIGIN };
}

export function domainSignInBinding(origin: string, commit = workspaceCommit()): string | undefined {
  const { id: domain, origin: expected } = signInAddress();
  if (!domain || origin !== expected || !webGateway().has('domain-sign-in')) return;
  return createHash('sha256').update(JSON.stringify([domain, origin, commit])).digest('hex');
}

export function domainSignInProbe(request: Request, commit: string): string | undefined {
  const domain = request.headers.get('X-Platfolio-Workspace-Domain');
  if (!domain || domain !== signInAddress().id) return;
  const origin = browserSiteOrigin(request);
  if (origin) return domainSignInBinding(origin, commit);
}
