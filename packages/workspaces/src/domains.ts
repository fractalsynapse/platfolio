import { createHash } from 'node:crypto';
import { get } from 'node:https';
import type { components } from '@platfolio/api-contract/product-types';
import type { InstallationDomainEvidence, InstallationJournal } from '../../contracts/src/installation-journal.ts';
import type { InstallationDomain, InstallationDomainCommand, InstallationDomainTarget } from '../../contracts/src/installation-provider.ts';
import { presentDnsRecords } from '../../contracts/src/railway-domains.ts';

type Domain = components['schemas']['Domain'];
type Plan = components['schemas']['Plan'];
export type DomainCommand = Exclude<InstallationDomainCommand, { action: 'list' }> | { action: 'probe'; hostname: string; domainId: string };
type DomainReviewInput = {
  id: string; actorId: string; teamId: string; installationId: string; createdAt: string;
  command: DomainCommand; target: InstallationDomainTarget; hostingConnectionId: string; expectedReleaseId: string; revision: string;
};
export type DomainReview = DomainReviewInput & { kind: 'domain'; digest: string; expiresAt: string };

export function reviewWorkspaceDomain(input: DomainReviewInput): DomainReview {
  const expiresAt = new Date(Date.parse(input.createdAt) + 30 * 60_000).toISOString();
  const digest = 'sha256:' + createHash('sha256').update(JSON.stringify([input, expiresAt])).digest('hex');
  return { ...input, kind: 'domain', digest, expiresAt };
}

export function workspaceDomainTarget(row: InstallationJournal) {
  const production = row.environments.find(({ name }) => name === 'production');
  if (!row.projectId || !production?.revision || !row.packageReleaseId || row.requested.length !== 1 || row.requested[0] !== 'production') return;
  const { id, projectId, name, workspaceId, requested } = row;
  return { target: { id, projectId, name, workspaceId, requested, siteOrigin: production.origin },
    expectedReleaseId: row.packageReleaseId, revision: production.revision };
}

export function domainAction(command: DomainCommand) {
  return `${command.action}_workspace_domain`;
}

export function presentDomainReview(review: DomainReview, siteOrigin: string): Plan {
  const { id, digest, command, target, teamId, installationId, expiresAt } = review;
  const verb = command.action === 'attach' ? 'Add' : 'Remove';
  return { id, digest, scope: { installationId, teamId, spokeId: target.id, environment: 'production' },
    action: domainAction(command), approval: 'human', expiresAt, blockers: [], targetConnection: review.hostingConnectionId,
    changes: [`${verb} ${command.hostname} for ${target.name}.`, `Keep the workspace available at ${target.siteOrigin}.`],
    review: { rel: 'review', href: new URL('/dashboard/changes/' + encodeURIComponent(id), siteOrigin).href } };
}

export function presentWorkspaceDomain(domain: InstallationDomainEvidence): Domain {
  const https = domain.certificateStatus === 'issued' ? 'ready' : domain.certificateStatus;
  return { id: domain.id, hostname: domain.host, service: 'site', dns: domain.dnsStatus, https, endpoint: domain.endpoint,
    identityVerified: false, records: presentDnsRecords(domain.records),
    evidence: [
      { source: 'provider', freshness: 'current', observedAt: domain.observedAt, result: domain.dnsStatus, reference: 'DNS records' },
      { source: 'provider', freshness: 'current', observedAt: domain.observedAt, result: https === 'ready' ? 'verified' : https, reference: 'HTTPS certificate' },
      { source: 'application', freshness: 'current', observedAt: domain.observedAt, result: domain.endpoint, reference: 'Workspace version' },
    ] };
}

/** Check the custom TLS name and HTTP routing through the workspace's verified Railway ingress. */
export function probeWorkspaceEndpoint(host: string, siteOrigin: string, revision: string): Promise<boolean> {
  const ingress = new URL(siteOrigin);
  if (!/^https:\/\/[a-z0-9-]+\.up\.railway\.app$/.test(ingress.origin) || ingress.origin !== siteOrigin) return Promise.resolve(false);
  return new Promise((resolve) => {
    get(new URL('/version.json', ingress), { servername: host, headers: { Host: host },
      signal: AbortSignal.timeout(5000), agent: false }, (response) => {
      if (response.statusCode !== 200) { response.destroy(); resolve(false); return; }
      let body = '';
      response.setEncoding('utf8').on('data', (chunk: string) => {
        body += chunk;
        if (body.length > 8192) { response.destroy(); resolve(false); }
      }).once('error', () => resolve(false)).once('close', () => resolve(false)).once('end', () => {
        try { resolve(JSON.parse(body)?.commit === revision); } catch { resolve(false); }
      });
    }).once('error', () => resolve(false));
  });
}

export async function observeWorkspaceDomains(domains: InstallationDomain[], target: InstallationDomainTarget, revision: string,
  probe: typeof probeWorkspaceEndpoint = probeWorkspaceEndpoint): Promise<InstallationDomainEvidence[]> {
  const observedAt = new Date().toISOString();
  return Promise.all(domains.map(async (domain) => ({ ...domain, observedAt,
    endpoint: domain.dnsStatus !== 'verified' || domain.certificateStatus !== 'issued' ? 'pending'
      : await probe(domain.host, target.siteOrigin, revision) ? 'verified' : 'failed' })));
}
