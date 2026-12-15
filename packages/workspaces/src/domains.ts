import { createHash } from 'node:crypto';
import { get } from 'node:https';
import type { components } from '@platfolio/api-contract/product-types';
import type { InstallationDomainEvidence, InstallationJournal } from '../../contracts/src/installation-journal.ts';
import type { InstallationDomain, InstallationDomainCommand, InstallationDomainTarget, InstallationPublicService } from '../../contracts/src/installation-provider.ts';
import { presentDnsRecords } from '../../contracts/src/railway-domains.ts';
export { observePublishedDomain } from './public-domain-evidence.ts';

export const railwayDomainAuthorization = 'Reconnect Railway to finish provider verification';

type Domain = components['schemas']['Domain'];
type Plan = components['schemas']['Plan'];
export type DomainCommand = Exclude<InstallationDomainCommand, { action: 'list' }> | { action: 'probe'; hostname: string; domainId: string; service?: InstallationPublicService };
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

export function workspaceDomainIsActive(domain: InstallationDomainEvidence) {
  return domain.canonical === true || (domain.service ?? 'site') === 'site' && domain.dnsStatus === 'verified' &&
    domain.certificateStatus === 'issued' && domain.endpoint === 'verified' && domain.identityVerified === true;
}

/** Resolve public links from verified placement evidence, while keeping the provider ingress for probes. */
export function workspaceServiceAddress(row: InstallationJournal, service: InstallationPublicService) {
  const domains = row.domains?.filter((domain) => (domain.service ?? 'site') === service);
  const active = domains?.find(workspaceDomainIsActive);
  if (active) return { url: 'https://' + active.host, source: 'custom' } as const;
  const production = row.environments.find(({ name }) => name === 'production');
  const defaultOrigin = service === 'site' ? production?.origin : service === 'api' ? production?.apiOrigin : undefined;
  const url = production?.providerOrigins?.[service] ?? defaultOrigin ?? domains?.find(({ ingressOrigin }) => ingressOrigin)?.ingressOrigin;
  return url ? { url, source: 'provider' } as const : undefined;
}

export function domainAction(command: DomainCommand) {
  return `${command.action}_workspace_domain`;
}

export function presentDomainReview(review: DomainReview, siteOrigin: string): Plan {
  const { id, digest, command, target, teamId, installationId, expiresAt } = review;
  const changes = command.action === 'attach' ? [`Add ${command.hostname} for the ${command.service ?? 'site'} service of ${target.name}.`]
    : command.action === 'activate' && command.service ? [`Use ${command.hostname} for ${command.service}.`,
      'Apply the related settings to the installed images and verify the new address.']
    : command.action === 'activate' ? [`Enable sign-in at ${command.hostname}.`, 'Apply the exact callback to Site and Keycloak using the installed images.']
    : [`Remove ${command.hostname} from ${target.name}.`, ...(command.action === 'detach' && command.revokeIdentity
      ? ['Revoke the custom callback before removing the hostname.'] : []),
    ...(command.action === 'detach' && command.restoreProviderOrigin ? ['Verify the starting address before removing the hostname.'] : [])];
  return { id, digest, scope: { installationId, teamId, spokeId: target.id, environment: 'production' },
    action: domainAction(command), approval: 'human', expiresAt, blockers: [], targetConnection: review.hostingConnectionId,
    changes: [...changes, `Keep the workspace available at ${target.siteOrigin}.`],
    review: { rel: 'review', href: new URL('/dashboard/changes/' + encodeURIComponent(id), siteOrigin).href } };
}

export function presentWorkspaceDomain(domain: InstallationDomainEvidence): Domain {
  const https = domain.certificateStatus === 'issued' ? 'ready' : domain.certificateStatus;
  return { id: domain.id, hostname: domain.host, service: domain.service ?? 'site', dns: domain.dnsStatus, https, endpoint: domain.endpoint,
    identityVerified: domain.identityVerified === true, records: presentDnsRecords(domain.records),
    evidence: [
      { source: 'provider', freshness: 'current', observedAt: domain.observedAt, result: domain.dnsStatus, reference: 'DNS records' },
      { source: 'provider', freshness: 'current', observedAt: domain.observedAt, result: https === 'ready' ? 'verified' : https, reference: 'HTTPS certificate' },
      { source: 'application', freshness: 'current', observedAt: domain.observedAt, result: domain.endpoint, reference: 'Workspace version' },
      { source: 'application', freshness: 'current', observedAt: domain.observedAt,
        result: domain.identityConfigured ? 'verified' : 'pending', reference: 'Workspace sign-in configuration' },
    ] };
}

/** Check the custom TLS name and HTTP routing through the workspace's verified Railway ingress. */
type WorkspaceEndpoint = { reachable: boolean; tls?: true; signIn?: 'pending' | 'verified' };
const endpointPaths = {
  site: '/version.json', api: '/version', identity: '/realms/platfolio/.well-known/openid-configuration', registry: '/v2/',
} as const;

export function probeWorkspaceEndpoint(host: string, siteOrigin: string, revision: string, domainId: string,
  service: InstallationPublicService = 'site'): Promise<WorkspaceEndpoint> {
  const unavailable = { reachable: false };
  const tlsOnly = { reachable: false, tls: true } as const;
  const ingress = new URL(siteOrigin);
  if (!/^https:\/\/[a-z0-9-]+\.up\.railway\.app$/.test(ingress.origin) || ingress.origin !== siteOrigin ||
      !/^[a-zA-Z0-9_-]{1,160}$/.test(domainId)) return Promise.resolve(unavailable);
  return new Promise((resolve) => {
    get(new URL(endpointPaths[service], ingress), { servername: host, headers: { Host: host, 'X-Platfolio-Workspace-Domain': domainId },
      signal: AbortSignal.timeout(5000), agent: false }, (response) => {
      if (service === 'registry') {
        const reachable = response.statusCode === 401 && response.headers['docker-distribution-api-version'] === 'registry/2.0' &&
          response.headers['www-authenticate']?.startsWith('Basic ') === true;
        response.destroy();
        resolve({ reachable, tls: true });
        return;
      }
      if (response.statusCode !== 200) { response.destroy(); resolve(tlsOnly); return; }
      let body = '';
      response.setEncoding('utf8').on('data', (chunk: string) => {
        body += chunk;
        if (body.length > 8192) { response.destroy(); resolve(tlsOnly); }
      }).once('error', () => resolve(tlsOnly)).once('close', () => resolve(tlsOnly)).once('end', () => {
        try {
          const signIn = response.headers['x-platfolio-workspace-domain-sign-in'];
          const evidence = JSON.parse(body);
          const matching = service === 'identity'
            ? typeof evidence.issuer === 'string' && evidence.issuer.endsWith('/realms/platfolio')
            : evidence.commit === revision;
          resolve(!matching ? tlsOnly : { reachable: true, tls: true,
            ...(service === 'site' && (signIn === 'verified' || signIn === 'pending') ? { signIn } : {}) });
        } catch { resolve(tlsOnly); }
      });
    }).once('error', () => resolve(unavailable));
  });
}

export async function observeWorkspaceDomains(domains: InstallationDomain[], target: InstallationDomainTarget, revision: string,
  probe: typeof probeWorkspaceEndpoint = probeWorkspaceEndpoint): Promise<InstallationDomainEvidence[]> {
  const observedAt = new Date().toISOString();
  return Promise.all(domains.map(async (domain) => {
    const observation = domain.dnsStatus === 'verified' && domain.certificateStatus === 'issued'
      ? await probe(domain.host, domain.ingressOrigin ?? target.siteOrigin, revision, domain.id, domain.service) : undefined;
    return { ...domain, observedAt, endpoint: !observation ? 'pending' : observation.reachable ? 'verified' : 'failed',
      identityConfigured: observation?.reachable === true && Boolean(observation.signIn),
      identityVerified: observation?.reachable === true && observation.signIn === 'verified' };
  }));
}
