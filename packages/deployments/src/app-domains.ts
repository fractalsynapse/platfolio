import { createHash, randomUUID } from 'node:crypto';
import { paginateById } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import type { CloudflareReview } from '../../contracts/src/cloudflare-domain-integration.ts';
import type { Store } from '@platfolio/contracts';
import type { AppDomainCommand as ProviderCommand, ObservedAppDomains } from '../../contracts/src/app-domain.ts';
import type { AppDomainTarget } from '../../contracts/src/customer-hosting-commands.ts';
import type { StoredWorkspaceReview } from '../../contracts/src/workspace-review.ts';
import { customHostname, presentDnsRecords } from '../../contracts/src/railway-domains.ts';
import type { DeploymentAddress, DeploymentReview, ReadConnection } from './deployment-reviews.ts';

type Domain = components['schemas']['Domain'];
type AppDomainCommand = Exclude<ProviderCommand, { action: 'health' }>;
type ActiveAddress = NonNullable<components['schemas']['DomainPage']['activeAddresses']>[number];
type ProviderAddress = NonNullable<components['schemas']['DomainPage']['providerAddresses']>[number];
type Plan = components['schemas']['Plan'];
type Operation = components['schemas']['Operation'];
type Target = Omit<AppDomainTarget, 'command'>;
type Worker = (input: AppDomainTarget) => Promise<ObservedAppDomains | undefined>;
type Failure = { status: 403 | 404 | 409 | 412 | 422 | 503; reason?: string };
type DomainStore = Pick<Store, 'getTeamMember' | 'findAppDraft' | 'listAppEnvironments' | 'latestAppDeployment' |
  'readAppDeploymentEvidence' | 'reserveWorkspaceReview' | 'readWorkspaceReview' | 'findWorkspaceReviewByRequest' |
  'recordAppDomainExecution' | 'withAppDeploymentExecution' | 'hasAppRemovalFence'>;
export interface ManagedDnsReview {
  changeId: string;
  bundleDigest: string;
  zone: CloudflareReview;
}
export interface ManagedAppDns {
  preview(target: Target, hostname: string): Promise<ManagedDnsReview | { blocker: string } | undefined>;
  apply(target: Target, hostname: string, review: ManagedDnsReview, attach: () => Promise<ObservedAppDomains | undefined>):
    Promise<{ result: ObservedAppDomains | undefined; managedDns?: 'verified' | 'pending' } | undefined>;
}
export type AppDomainReview = {
  kind: 'app-domain';
  command: AppDomainCommand;
  target: Target;
  journalDeploymentId?: string;
  managedDns?: ManagedDnsReview;
  plan: Plan;
  createdAt: string;
};
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const requestKey = (key: string) => hash(['app-domain', key]);
const unavailable = { status: 503, reason: 'Reconnect Railway or try checking the attached domain again.' } as const;

function targetKey({ target, projectId, environment, service }: Target) {
  return [target.teamId, target.id, target.name, target.provider, target.workspaceId,
    projectId, environment, service.service, service.deploymentId, service.digest, service.port, service.healthPath];
}
const intent = (installationId: string, target: Target, command: AppDomainCommand, domainId?: string) =>
  hash([installationId, targetKey(target), command, domainId]);

function withDeployment(target: Target, deploymentId: string): Target {
  return { ...target, service: { ...target.service, deploymentId } };
}

function domainView(domain: ObservedAppDomains['domains'][number], service: string, observedAt: string): Domain {
  const https = domain.certificateStatus === 'issued' ? 'ready' : domain.certificateStatus;
  return { id: domain.id, hostname: domain.host, service, dns: domain.dnsStatus, https, endpoint: domain.endpoint,
    records: presentDnsRecords(domain.records),
    evidence: [
      { source: 'provider', freshness: 'current', result: domain.dnsStatus, observedAt, reference: 'DNS records' },
      { source: 'provider', freshness: 'current', result: https === 'ready' ? 'verified' : https, observedAt, reference: 'HTTPS certificate' },
      { source: 'application', freshness: 'current', result: domain.endpoint, observedAt, reference: 'App endpoint' },
    ] };
}

export function appDomains(store: DomainStore, team: string, installationId: string, siteOrigin: string,
  connection: ReadConnection, worker: Worker, managedDns?: ManagedAppDns) {
  async function targets(address: DeploymentAddress, owner: boolean): Promise<Target[] | Failure> {
    const { teamId, appId, environment, personId } = address;
    if (teamId !== team || !['production', 'staging'].includes(environment)) return { status: 404 };
    const member = await store.getTeamMember(teamId, personId);
    if (!member.ok) return { status: 404 };
    if (owner && member.value.role !== 'owner') return { status: 403 };
    const app = await store.findAppDraft(teamId, { id: appId });
    if (!app || !(await store.listAppEnvironments(teamId, appId)).some(({ name }) => name === environment)) return { status: 404 };
    if (owner && await store.hasAppRemovalFence(appId, environment)) {
      return { status: 422, reason: 'Domain changes are unavailable for an environment being removed.' };
    }
    const applied = await store.latestAppDeployment(address);
    if (!applied?.projectId || !applied.observed) return [];
    const saved = await store.readAppDeploymentEvidence({ ...address, id: applied.id });
    const review = saved?.review as DeploymentReview | undefined;
    const plan = review?.providerPlan;
    const placement = plan?.environments.find(({ name }) => name === environment);
    if (review?.kind !== 'deployment' || !plan || !placement || !review.providerTarget) return [];
    const current = await connection(address);
    if (current?.status !== 'verified' || current.integrationId !== plan.provider ||
      current.id !== review.plan.targetConnection || !current.allowedResources?.includes(review.providerTarget)) return unavailable;
    const common = {
      target: { id: appId, name: app.slug, teamId, provider: plan.provider, workspaceId: review.providerTarget },
      projectId: applied.projectId, environment: environment as Target['environment'],
    };
    return applied.observed.flatMap((service) => {
      const port = placement.domains.find(({ service: name }) => name === service.service)?.port;
      const healthPath = placement.services.find(({ name }) => name === service.service)?.healthPath;
      return port ? [{ ...common, service: { ...service, port, ...(healthPath ? { healthPath } : {}) } }] : [];
    });
  }

  async function inspect(scope: Target[]) {
    const items: Domain[] = [];
    const providerAddresses: ProviderAddress[] = [];
    const activeAddresses: ActiveAddress[] = [];
    for (const target of scope) {
      const observed = await worker({ ...target, command: { action: 'list' } });
      if (observed?.outcome !== 'observed') return;
      const service = target.service.service;
      const serviceDomains = observed.domains.map((row) => domainView(row, service, observed.observedAt));
      items.push(...serviceDomains);
      if (observed.address) providerAddresses.push({ ...observed.address, service, observedAt: observed.observedAt });
      const verified = serviceDomains.filter((domain) => domain.dns === 'verified' && domain.https === 'ready' && domain.endpoint === 'verified');
      const active = verified.length === 1 ? verified[0] : undefined;
      if (active) activeAddresses.push({ service, url: 'https://' + active.hostname, source: 'custom' });
      else if (observed.address) activeAddresses.push({ service, url: observed.address.url, source: 'provider' });
    }
    return { items, providerAddresses, activeAddresses };
  }

  async function reserve(address: DeploymentAddress, journalTarget: Target, command: AppDomainCommand, key: string,
    activeDeploymentId = journalTarget.service.deploymentId, domainId?: string, dns?: ManagedDnsReview | { blocker: string }) {
    const { teamId, appId, environment, personId } = address;
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    const expiresAt = new Date(Date.parse(createdAt) + 30 * 60_000).toISOString();
    const intentDigest = intent(installationId, journalTarget, command, domainId);
    const target = withDeployment(journalTarget, activeDeploymentId);
    const digest = 'sha256:' + hash([intentDigest, activeDeploymentId, id, expiresAt, ...(dns ? [dns] : [])]);
    const scopedDns = dns && !('blocker' in dns) ? dns : undefined;
    const changes = command.action === 'list' ? [] : [
      `${command.action === 'attach' ? 'Attach' : 'Remove'} ${command.hostname} for ${target.service.service} in ${environment}.`,
      'Keep the Railway service address and the verified deployment.',
      ...(scopedDns ? ['Set the required routing and ownership records in ' + scopedDns.zone.zoneName + ' using the enabled Cloudflare integration.'] : []),
    ];
    const plan: Plan = { id, digest, expiresAt, scope: { installationId, teamId, appId, environment },
      action: (command.action === 'list' ? 'probe' : command.action) + '_app_domain', approval: 'human',
      blockers: dns && 'blocker' in dns ? [{ code: 'provider_authorization_required', message: dns.blocker }] : [],
      targetConnection: 'railway', changes,
      review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href } };
    const document: AppDomainReview = { kind: 'app-domain', plan, command, target, createdAt,
      journalDeploymentId: journalTarget.service.deploymentId, ...(scopedDns ? { managedDns: scopedDns } : {}) };
    return store.reserveWorkspaceReview({ id, teamId, actorId: personId, requestKey: requestKey(key),
      intentDigest, digest, expiresAt, document });
  }

  function planResult(saved: StoredWorkspaceReview | undefined, expected?: string) {
    if (!saved || expected && saved.intentDigest !== expected) {
      return { status: 409, reason: 'This request key already refers to a different domain review.' } as const;
    }
    const { plan } = saved.document as AppDomainReview;
    return { status: 201, body: plan, location: plan.review!.href } as const;
  }

  function operation(review: AppDomainReview, entry: StoredWorkspaceReview) {
    const saved = entry.appDomainExecution;
    if (!saved) return;
    const href = new URL('/dashboard/operations/' + entry.id, siteOrigin).href;
    const { outcome, observedAt } = saved;
    const state = outcome === 'observed' && saved.managedDns !== 'pending' ? 'succeeded' :
      outcome === 'unconfirmed' || saved.managedDns === 'pending' ? 'uncertain' : 'failed';
    const message = outcome === 'changed' ? 'The reviewed service or domain changed. Open Domains and request a fresh review.'
      : outcome === 'not-available' ? 'Railway could not attach this hostname. Check that it is available, then review the domain again.'
        : 'Railway did not confirm the change. Check the current records in Domains before retrying.';
    const body: Operation = { id: entry.id, scope: review.plan.scope, action: review.plan.action,
      state, createdAt: review.createdAt, updatedAt: observedAt, link: { rel: 'operation', href },
      ...(review.command.action !== 'list' ? { planId: entry.id } : {}),
      evidence: [{ source: 'provider', freshness: 'current', observedAt, result: outcome === 'observed' ? 'verified' : 'unknown',
        reference: review.command.action === 'list' ? 'Domain evidence checked' : review.command.hostname },
      ...(saved.managedDns ? [{ source: 'provider' as const, freshness: 'current' as const, observedAt,
        result: saved.managedDns === 'verified' ? 'verified' as const : 'unknown' as const, reference: 'Cloudflare DNS readback' }] : [])],
      blockers: saved.managedDns === 'pending' ? [{ code: 'provider_state_uncertain', message: 'Cloudflare did not verify the required DNS records. Check DNS and HTTPS independently in Domains.' }]
        : outcome === 'observed' ? [] : [{ code: 'precondition_failed', message }],
    };
    return { status: 202, body, location: href } as const;
  }

  async function run(review: AppDomainReview, entry: StoredWorkspaceReview, approvalId: string | undefined) {
    const { teamId, appId, environment } = review.plan.scope;
    if (teamId !== team || !appId || !environment) return { status: 404 } as const;
    return await store.withAppDeploymentExecution(appId, async () => {
      const current = await store.readWorkspaceReview(entry.id, entry.actorId);
      if (!current || current.approvalId !== approvalId) return { status: 404 } as const;
      const replay = operation(review, current);
      if (replay) return replay;
      if (Date.parse(current.expiresAt) <= Date.now()) return { status: 412, reason: 'Request a fresh domain review.' } as const;
      const scope = await targets({ teamId, appId, environment, personId: entry.actorId }, true);
      if ('status' in scope) return scope;
      const journalTarget = withDeployment(review.target, review.journalDeploymentId ?? review.target.service.deploymentId);
      if (!scope.some((target) => hash(targetKey(target)) === hash(targetKey(journalTarget)))) {
        return { status: 412, reason: 'The applied deployment changed. Open Domains and request a fresh review.' } as const;
      }
      if (review.plan.blockers.length) return { status: 422, reason: review.plan.blockers[0]!.message } as const;
      const attach = () => worker({ ...review.target, command: review.command }).catch(() => undefined);
      const execution = review.managedDns && review.command.action === 'attach'
        ? await managedDns?.apply(review.target, review.command.hostname, review.managedDns, attach)
        : { result: await attach() };
      if (!execution) return { status: 412, reason: 'The reviewed Cloudflare integration or zone changed. Request a fresh domain review.' } as const;
      const { result, managedDns: dns } = execution;
      const stored = await store.recordAppDomainExecution(entry.id, entry.actorId, approvalId, {
        outcome: result?.outcome ?? 'unconfirmed', observedAt: result?.observedAt ?? new Date().toISOString(),
        ...(dns ? { managedDns: dns } : {}),
      });
      return stored && operation(review, stored) || unavailable;
    }) ?? { status: 409, reason: 'Wait for the current app operation, then try again.' } as const;
  }

  return {
    async activeServiceAddress(address: DeploymentAddress, serviceName: string) {
      const scope = await targets(address, false);
      if ('status' in scope) return scope.status === 503 ? null : undefined;
      const service = scope.find(({ service }) => service.service === serviceName);
      if (!service) return;
      const evidence = await inspect([service]);
      if (!evidence) return null;
      const active = evidence.activeAddresses[0];
      if (active?.source === 'custom' || evidence.providerAddresses[0]?.https === 'ready') return active?.url;
    },
    async activeWebAddress(address: DeploymentAddress) {
      const scope = await targets(address, false);
      if ('status' in scope || scope.length !== 1) return;
      const draft = (await store.listAppEnvironments(address.teamId, address.appId)).find(({ name }) => name === address.environment);
      if (draft?.mappings.services.some(({ sharedIdentity }) => sharedIdentity)) return;
      const evidence = await inspect(scope);
      return evidence?.activeAddresses.find(({ source }) => source === 'custom')?.url;
    },
    async list(address: DeploymentAddress, limit: number, cursor?: string) {
      const scope = await targets(address, false);
      if ('status' in scope) return scope;
      const results = await inspect(scope);
      return results ? { status: 200, body: { ...paginateById(results.items, limit, cursor,
        ['app-domains', address.teamId, address.appId, address.environment, address.personId]),
        providerAddresses: results.providerAddresses, activeAddresses: results.activeAddresses } } as const : unavailable;
    },
    async plan(address: DeploymentAddress, input: components['schemas']['DomainPlan'], key: string) {
      const scope = await targets(address, true);
      if ('status' in scope) return scope;
      const target = scope.find(({ service }) => service.service === input.service);
      const hostname = customHostname(input.hostname);
      if (!target || !hostname) return { status: 422, reason: 'Enter a valid hostname and select a deployed public service.' } as const;
      const command: AppDomainCommand | undefined = input.action === 'attach' && !input.currentDomainId ? { action: 'attach', hostname }
        : input.action === 'detach' && input.currentDomainId ? { action: 'detach', hostname, domainId: input.currentDomainId } : undefined;
      if (!command) return { status: 422, reason: 'Choose the current hostname to remove.' } as const;
      const prior = await store.findWorkspaceReviewByRequest(address.teamId, address.personId, requestKey(key));
      if (prior) return planResult(prior, intent(installationId, target, command));
      const observed = await worker({ ...target, command: { action: 'list' } }).catch(() => undefined);
      if (observed?.outcome !== 'observed') return unavailable;
      if (!observed.activeDeploymentId) {
        return { status: 422, reason: 'Railway has not confirmed a running deployment on the applied image. Check the service before reviewing the domain.' } as const;
      }
      if (command.action === 'detach' && !observed.domains.some(({ id, host }) =>
        id === command.domainId && host === command.hostname)) return { status: 404 } as const;
      const dns = command.action === 'attach' ? await managedDns?.preview(target, command.hostname) : undefined;
      return planResult(await reserve(address, target, command, key, observed.activeDeploymentId, undefined, dns),
        intent(installationId, target, command));
    },
    async probe(address: DeploymentAddress, domainId: string, key: string) {
      const scope = await targets(address, true);
      if ('status' in scope) return scope;
      const results = await inspect(scope);
      if (!results) return unavailable;
      const domain = results.items.find(({ id }) => id === domainId);
      const target = domain && scope.find(({ service }) => service.service === domain.service);
      if (!target) return { status: 404 } as const;
      const saved = await reserve(address, target, { action: 'list' }, key, target.service.deploymentId, domainId);
      return saved ? run(saved.document as AppDomainReview, saved, undefined) : { status: 409 } as const;
    },
    apply: run,
    operation,
  };
}
