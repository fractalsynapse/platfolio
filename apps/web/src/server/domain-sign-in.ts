import { createHash } from 'node:crypto';
import { browserSiteOrigin } from './oidc.ts';

export function workspaceCommit() {
  return process.env.PLATFOLIO_COMMIT ?? '0000000000000000000000000000000000000000';
}

export function domainSignInBinding(origin: string, commit = workspaceCommit()): string | undefined {
  const domain = process.env.PLATFOLIO_ADDITIONAL_SITE_DOMAIN_ID;
  if (!domain || origin !== process.env.PLATFOLIO_ADDITIONAL_SITE_ORIGIN || process.env.PLATFOLIO_INSTALLATION_ROLE !== 'private') return;
  return createHash('sha256').update(JSON.stringify([domain, origin, commit])).digest('hex');
}

export function domainSignInProbe(request: Request, commit: string): string | undefined {
  const domain = request.headers.get('X-Platfolio-Workspace-Domain');
  if (!domain || domain !== process.env.PLATFOLIO_ADDITIONAL_SITE_DOMAIN_ID) return;
  const origin = browserSiteOrigin(request);
  if (origin) return domainSignInBinding(origin, commit);
}
