import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { installationDeploymentControlVariable } from '../src/installation-provider.ts';
import type { InstallationEnvironment, InstallationObserver, InstallationRecovery, InstallationTarget } from '../src/installation-provider.ts';
import { reconcileInstallation, type InstallationDeploymentPlan } from '../src/installation-deployment.ts';
import { inspectRailwayInstaller, railwayInstallationAccess, railwayInstallationProvider, replayRailwayInstaller } from '../src/railway-installation.ts';
import { spokeRegistryBackendName, spokeRegistryPort, workerStart } from '../src/customer-installation-services.ts';
import { railwayIssuer } from '../src/railway-oauth.ts';
import { railwayTemplateDigest, type RailwayTemplateConfig } from '../src/railway-template.ts';
import { RailwayAuthorizationDenied, type RailwayTransport } from '../src/railway-transport.ts';
import type { RailwayCustomDomain } from '../src/railway-domains.ts';
import { placeReviewedInstallationServices } from '../src/railway-installation-additions.ts';
import type { InstallationService } from '../src/railway-installation-inventory.ts';
import type { RailwayInstallationWriter } from '../src/railway-installation-write.ts';

const names = ['private-site', 'private-api', 'private-identity', 'private-db', 'openbao', 'installation-worker', 'spoke-registry-backend'];
const image = 'example.test/private-site-staging@sha256:' + 'c'.repeat(64);
const registryOrigin = 'https://registry.example.test';
const raw = { services: Object.fromEntries(names.map((name, index) => [index, {
  name: name + '-staging', source: { image: name === 'spoke-registry-backend' ? 'registry:3@sha256:' + '9'.repeat(64) : image },
  ...(index < 3 ? { networking: { serviceDomains: {}, targetPort: 4321 } } : {}),
  ...(name === 'installation-worker' ? { networking: { serviceDomains: { '<hasDomain>': { port: spokeRegistryPort } } } } : {}),
  variables: { ...(name === 'private-api' || name === 'installation-worker'
    ? { PLATFOLIO_MARKETPLACE_ARTIFACT_ORIGIN: { defaultValue: registryOrigin } } : {}), HOST_REFERENCE: { defaultValue: '${{private-db-staging.RAILWAY_PRIVATE_DOMAIN}}' },
    ...(name === 'private-api' ? { PLATFOLIO_CROSS_SPOKE_SERVICES: { defaultValue: 'on' },
      PLATFOLIO_API_ORIGIN: { defaultValue: 'https://${{private-api-staging.RAILWAY_PUBLIC_DOMAIN}}' },
      PLATFOLIO_WEB_SESSION_KEY: { defaultValue: '${{private-site-staging.PLATFOLIO_WEB_SESSION_KEY}}' } } : {}),
    ...(name === 'private-site' ? {
      PLATFOLIO_INTERNAL_API_ORIGIN: { defaultValue: 'http://${{private-api-staging.RAILWAY_PRIVATE_DOMAIN}}:8080' },
    } : {}) },
  deploy: name === 'installation-worker' ? { healthcheckPath: '/readyz', startCommand: workerStart } : {},
}])) };
const callback = 'https://api.example.test/api/v1/hosting/installation-authorization/callback';
const workspaceId = 'workspace-owned';
const projectId = 'project-owned';
const input = { workspaceId, name: 'platfolio', ownerEmail: 'owner@example.test', verifier: 'fixture-verifier', salt: 'fixture-salt' };

function fixture(change: 'none' | 'drift' | 'conflict' | 'public-vault' | 'after-submit' | 'after-project-create' = 'none',
  apiRole: 'hub' | 'private' | 'missing' = 'private') {
  const approved = [{ id: workspaceId, name: 'Owner workspace' }];
  const environments: { name: string; id: string }[] = [];
  const deployments = new Map<string, RailwayTemplateConfig>();
  const calls: string[] = [];
  let created: object | undefined;
  let projectVisible = true;
  let challenge = '';
  let projectScope = false;
  let returnedScope = 'openid email profile project:member';
  let returnedProjects = [{ id: projectId, name: input.name }];
  let interrupted = false;
  const revisions = new Map<string, number>();
  const namedDomains = new Map<string, string>();
  let customDomain: RailwayCustomDomain | undefined;
  const domainUpdates: string[] = [];
  const removalVolumes = [{ id: 'volume-owned', name: 'private-db-production-volume' }];
  let incompleteRemovalInventory = false;
  let offered: RailwayTemplateConfig = raw;
  const unrelatedProjects: object[] = [];
  const request: typeof fetch = async (url, options) => {
    if (url === railwayIssuer + '/oauth/token') {
      const body = new URLSearchParams(String(options?.body));
      assert.equal(body.get('redirect_uri'), callback);
      assert.equal(createHash('sha256').update(body.get('code_verifier') ?? '').digest('base64url'), challenge);
      return Response.json({ access_token: 'fixture-oauth-grant', expires_in: 3600,
        ...(projectScope ? { refresh_token: 'unsolicited-fixture-refresh' } : {}),
        scope: projectScope ? returnedScope : 'openid workspace:admin' });
    }
    if (String(url).endsWith('/sign-in') && namedDomains.size) {
      assert.equal(options?.redirect, 'manual');
      const authorization = new URL('https://platfolio-fractalsynapse-platfolio-identity-production.up.railway.app/realms/platfolio/protocol/openid-connect/auth');
      authorization.searchParams.set('client_id', 'platfolio-web');
      authorization.searchParams.set('redirect_uri', new URL('/callback', String(url)).href);
      authorization.searchParams.set('code_challenge_method', 'S256');
      return new Response(null, { status: 303, headers: { location: authorization.href } });
    }
    if (String(url).includes('/protocol/openid-connect/auth?') && namedDomains.size) {
      assert.equal(options?.redirect, 'manual');
      return new Response('Keycloak sign-in');
    }
    assert.match(String(url), /^https:\/\/[a-z-]+\.up\.railway\.app\/(status|readyz|version(?:\.json)?|realms\/platfolio\/\.well-known\/openid-configuration|v2\/)$/);
    assert.equal(options?.redirect, 'error');
    assert.equal(options?.headers, undefined);
    if (String(url).endsWith('/v2/')) return new Response(null, { status: 401, headers: {
      'docker-distribution-api-version': 'registry/2.0', 'www-authenticate': 'Basic realm="OCI"',
    } });
    if (/\/version(?:\.json)?$/.test(String(url))) {
      const installationRole = String(url).endsWith('/version') && apiRole !== 'missing' ? apiRole : undefined;
      return Response.json({ commit: 'a'.repeat(40), installationRole });
    }
    const endpoint = new URL(String(url));
    if (endpoint.pathname.endsWith('/openid-configuration')) {
      return Response.json({ issuer: endpoint.origin + '/realms/platfolio' });
    }
    if (endpoint.pathname === '/readyz') return Response.json({ status: 'ready',
      checks: [{ name: 'database', status: 'ok' }, { name: 'identity', status: 'ok' }] });
    return Response.json({ status: 'ok' });
  };
  const transport: RailwayTransport = {
    async graphql<T>({ operation, variables, credential }: Parameters<RailwayTransport['graphql']>[0]): Promise<T> {
      calls.push(operation);
      assert.deepEqual(credential, { kind: 'workspace', token: 'fixture-oauth-grant' });
      switch (operation) {
        case 'authorizedWorkspaces': return { me: { workspaces: approved } } as T;
        case 'authorizedInstallationProject':
          return { externalWorkspaces: [{ id: workspaceId, projects: returnedProjects }] } as T;
        case 'installationProject': {
          assert.equal(variables?.id, projectId);
          return { project: { ...created, workspaceId, environments: { edges: environments.map((node) => ({ node })),
            pageInfo: { hasNextPage: false } } } } as T;
        }
        case 'template': {
          const serializedConfig = change === 'drift' ? { services: {} } : offered;
          return { template: { id: 'pinned-template', serializedConfig } } as T;
        }
        case 'projects': {
          assert.equal(variables?.workspaceId, workspaceId);
          const placement = { ...(change === 'conflict' ? { id: 'foreign-project', name: input.name } : created),
            workspaceId, environments: { edges: environments.map((node) => ({ node })) } };
          const nodes = (projectVisible && created) || change === 'conflict' ? [placement, ...unrelatedProjects] : unrelatedProjects;
          return { projects: { edges: nodes.map((node) => ({ node })), pageInfo: { hasNextPage: false } } } as T;
        }
        case 'projectCreate': {
          const body = variables?.input as { defaultEnvironmentName: string; name: string; workspaceId: string; description: string };
          assert.equal(body.workspaceId, workspaceId);
          assert.equal(body.name, input.name);
          environments.push({ name: body.defaultEnvironmentName, id: 'env-' + body.defaultEnvironmentName });
          created = { id: projectId, name: body.name, description: body.description };
          if (change === 'after-project-create') {
            projectVisible = false;
            throw new Error('Connection lost after project creation');
          }
          return { projectCreate: { id: projectId } } as T;
        }
        case 'environmentCreate': {
          const body = variables?.input as { projectId: string; name: string; skipInitialDeploys: boolean };
          assert.equal(body.projectId, projectId);
          assert.equal(body.skipInitialDeploys, true);
          const node = { id: 'env-' + body.name, name: body.name };
          environments.push(node);
          return { environmentCreate: node } as T;
        }
        case 'templateDeployV2': {
          const body = variables?.input as { environmentId: string; workspaceId: string; projectId: string; serializedConfig: RailwayTemplateConfig };
          assert.equal(body.projectId, projectId);
          assert.equal(body.workspaceId, workspaceId);
          assert.ok(environments.some(({ id }) => id === body.environmentId));
          const existing = deployments.get(body.environmentId);
          deployments.set(body.environmentId, { services: { ...existing?.services, ...body.serializedConfig.services } });
          if (change === 'after-submit' && !interrupted) {
            interrupted = true;
            throw new Error('Connection lost after provider accepted the request');
          }
          return { templateDeployV2: { operationId: 'op-' + body.environmentId } } as T;
        }
        case 'serviceInstanceUpdate': {
          const config = deployments.get(String(variables?.environmentId));
          const service = Object.values(config?.services ?? {}).find(({ name }) => name === variables?.serviceId);
          assert.ok(service?.source);
          const { source, startCommand } = variables?.input as { source: { image: string }; startCommand?: string };
          Object.assign(service.source, source);
          if (startCommand) Object.assign(service.deploy as object, { startCommand });
          return { serviceInstanceUpdate: true } as T;
        }
        case 'variableCollectionUpsert': {
          const update = variables?.input as { serviceId: string; projectId: string; environmentId: string;
            replace: boolean; skipDeploys: boolean; variables: Record<string, string> };
          assert.equal(update.projectId, projectId);
          if (update.environmentId === 'env-staging') {
            assert.ok(['private-api-staging', 'installation-worker-staging', 'private-site-staging', 'private-identity-staging'].includes(update.serviceId));
            assert.equal(update.replace, false);
            assert.equal(update.skipDeploys, true);
            assert.equal(revisions.has(update.serviceId), false);
            const service = Object.values(deployments.get('env-staging')?.services ?? {}).find(({ name }) => name === update.serviceId)!;
            const placed = Object.fromEntries(Object.entries(update.variables).map(([name, value]) => [name, { defaultValue: value }]));
            Object.assign(service.variables!, placed);
            return { variableCollectionUpsert: true } as T;
          }
          assert.equal(update.environmentId, 'env-production');
          assert.equal(update.replace, false);
          assert.equal(update.skipDeploys, true);
          for (const [key, value] of Object.entries(update.variables)) domainUpdates.push([update.serviceId, key, value].join(' '));
          return { variableCollectionUpsert: true } as T;
        }
        case 'environment.config': {
          assert.equal(variables?.projectId, projectId);
          const environment = environments.find(({ id }) => id === variables?.environmentId);
          assert.ok(environment);
          const siteName = 'private-site-' + environment.name;
          const site = Object.values(deployments.get(environment.id)?.services ?? {}).find(({ name }) => name === siteName)!;
          const names = Object.keys(site.variables ?? {});
          return { environment: { config: { services: {
            [siteName]: { variables: Object.fromEntries(names.map((name) => [name, { value: null }])) },
          } } } } as T;
        }
        case 'variableDelete': {
          assert.deepEqual(variables?.input, { projectId, environmentId: 'env-staging', serviceId: 'private-site-staging', name: 'PLATFOLIO_DB_URL' });
          assert.equal(revisions.get('private-site-staging'), 1);
          const site = Object.values(deployments.get('env-staging')?.services ?? {}).find(({ name }) => name === 'private-site-staging')!;
          delete (site.variables as Record<string, unknown>).PLATFOLIO_DB_URL;
          return { variableDelete: true } as T;
        }
        case 'serviceInstanceDeploy': {
          const name = String(variables?.serviceId);
          if (name.endsWith('-production') && domainUpdates.length) domainUpdates.push('deploy ' + name);
          revisions.set(name, (revisions.get(name) ?? 0) + 1);
          return { serviceInstanceDeploy: true } as T;
        }
        case 'projectDelete': {
          assert.equal(variables?.id, projectId);
          created = undefined;
          return { projectDelete: true } as T;
        }
        case 'installation removal inventory': {
          assert.deepEqual(variables, { projectId });
          const page = (values: object[]) => ({ edges: values.map((node) => ({ node })), pageInfo: { hasNextPage: false } });
          const services = [...deployments.values()].flatMap((environment) => Object.values(environment.services ?? {})
            .map(({ name }) => ({ id: name, name })));
          return { project: created && { ...created, workspaceId, environments: page(environments), services: page(services),
            buckets: page([]), volumes: { ...page(removalVolumes), pageInfo: { hasNextPage: incompleteRemovalInventory } },
          } } as T;
        }
        case 'serviceDomainUpdate': {
          const { domain, serviceId, serviceDomainId, environmentId } = variables?.input as Record<string, string>;
          assert.equal(environmentId, 'env-production');
          assert.equal(serviceDomainId, 'domain-' + serviceId);
          assert.match(domain!, /^platfolio-fractalsynapse-platfolio(?:-api|-identity|-registry)?-production\.up\.railway\.app$/);
          namedDomains.set(serviceId!, domain!);
          return { serviceDomainUpdate: true } as T;
        }
        case 'environment.volumeInstances':
          return { environment: { volumeInstances: { edges: [], pageInfo: { hasNextPage: false } } } } as T;
        case 'installationServices': {
          assert.equal(variables?.projectId, projectId);
          const config = deployments.get(String(variables?.environmentId));
          const edges = Object.values(config?.services ?? {}).map((service) => ({ node: {
            serviceId: service.name, serviceName: service.name, source: service.source, activeDeployments: [{ status: 'SUCCESS' }],
            latestDeployment: { id: service.name + '-' + (revisions.get(String(service.name)) ?? 0), status: 'SUCCESS' },
            domains: { customDomains: [], serviceDomains: service.networking || change === 'public-vault' && String(service.name).startsWith('openbao')
              ? [{ id: 'domain-' + service.name,
                domain: namedDomains.get(String(service.name)) ?? service.name + '.up.railway.app', syncStatus: 'ACTIVE',
                targetPort: String(service.name).startsWith('installation-worker') ? spokeRegistryPort
                  : (service.networking as { targetPort?: number } | undefined)?.targetPort }] : [] },
          } }));
          return { environment: { id: variables?.environmentId, projectId, serviceInstances: { edges, pageInfo: { hasNextPage: false } } } } as T;
        }
        case 'installationTcpIngress': return { tcpProxies: [] } as T;
        case 'workspace custom domain status': {
          assert.deepEqual(variables, { projectId, environmentId: 'env-production' });
          return { environment: { serviceInstances: { pageInfo: { hasNextPage: false }, edges: [{ node: {
            serviceId: 'private-site-production', domains: { customDomains: customDomain ? [customDomain] : [] },
          } }] } } } as T;
        }
        case 'attach workspace custom domain': {
          assert.deepEqual(variables?.input, { projectId, environmentId: 'env-production', serviceId: 'private-site-production',
            domain: 'workspace.example.com', targetPort: 4321 });
          customDomain = { id: 'domain-owned', domain: 'workspace.example.com', status: {
            verified: true, certificateStatus: 'CERTIFICATE_STATUS_TYPE_ISSUE_FAILED',
            dnsRecords: [{ fqdn: 'workspace.example.com', zone: 'example.com', recordType: 'DNS_RECORD_TYPE_CNAME',
              requiredValue: 'target.up.railway.app', status: 'DNS_RECORD_STATUS_PROPAGATED' }],
          } };
          throw new Error('Mutation accepted before the response was lost');
        }
        case 'detach workspace custom domain': {
          assert.deepEqual(variables, { id: 'domain-owned' });
          domainUpdates.push('detach');
          customDomain = undefined;
          return { customDomainDelete: true } as T;
        }
        default: throw new Error('Unexpected Railway operation ' + operation);
      }
    },
  };
  const plans: InstallationDeploymentPlan[] = [];
  const connect = (installer: RailwayTemplateConfig, target?: InstallationTarget) => {
    offered = installer;
    const provider = railwayInstallationProvider({ clientId: 'fixture-client', templateCode: 'pinned-template', templateDigest: railwayTemplateDigest(installer),
      revision: 'a'.repeat(40), callback, ...(target ? { installer } : {}),
      async verifyServiceAddress(role, ingress, selected, siteDomainId) {
        assert.equal(role, 'site');
        assert.equal(ingress, 'https://private-site-production.up.railway.app');
        assert.equal(siteDomainId, 'domain-owned');
        return selected === ingress || selected === 'https://workspace.example.com';
      },
    }, request, transport, async () => undefined, {
      run(plan, operation) {
        plans.push(plan);
        return reconcileInstallation.run(plan, operation);
      },
    });
    projectScope = Boolean(target);
    const auth = target ? provider.authorizeProject!(target) : provider.authorize();
    const consent = new URL(auth.url);
    assert.equal(consent.searchParams.get('scope'), 'openid email profile ' + (target ? 'project:member' : 'workspace:admin'));
    assert.equal(consent.searchParams.get('prompt'), 'consent');
    assert.ok(!consent.searchParams.get('scope')?.includes('offline_access'));
    challenge = consent.searchParams.get('code_challenge')!;
    return auth.complete({ code: 'one-use', state: auth.state, issuer: railwayIssuer, error: '' });
  };
  const grant = connect(raw);
  const completed: string[] = [];
  const observer: InstallationObserver = {
    step() {}, project: (value) => assert.equal(value, projectId), environment: (name) => { completed.push(name); },
  };
  return { grant, connect, plans, calls, deployments, environments, observer, completed, domainUpdates, removalVolumes, unrelatedProjects,
    setProjectGrant(scope: string, projects: typeof returnedProjects) { returnedScope = scope; returnedProjects = projects; },
    revealCreatedProject() { projectVisible = true; },
    setIncompleteRemovalInventory(value: boolean) { incompleteRemovalInventory = value; },
    issueDomainCertificate() { customDomain!.status!.certificateStatus = 'CERTIFICATE_STATUS_TYPE_VALID'; } };
}

for (const environments of [['staging'], ['production'], ['staging', 'production']] satisfies InstallationEnvironment[][]) {
  test('browser install creates only the requested environments: ' + environments.join(', '), async () => {
    const run = fixture();
    await (await run.grant).launch({ ...input, environments }, run.observer);
    assert.deepEqual(run.environments.map(({ name }) => name), environments);
    assert.deepEqual(run.completed, environments);
    assert.equal(run.calls.filter((operation) => operation === 'projectCreate').length, 1);
    for (const name of environments) {
      const services = Object.values(run.deployments.get('env-' + name)?.services ?? {});
      assert.deepEqual(services.map((service) => service.name), names.map((logical) => logical + '-' + name));
      assert.ok(services.every((service) => (service.source as { image: string }).image ===
        (service.name === spokeRegistryBackendName(name) ? 'registry:3@sha256:' + '9'.repeat(64) : image)));
      const identity = services.find((service) => service.name === 'private-identity-' + name);
      assert.match(JSON.stringify(identity), new RegExp('private-db-' + name));
      assert.match(JSON.stringify(identity), /fixture-verifier/);
      assert.doesNotMatch(JSON.stringify(identity), /PLATFOLIO_INSTALL_OWNER_PASSWORD/);
      const worker = services.find((service) => service.name === 'installation-worker-' + name);
      assert.match(JSON.stringify(worker), /workspace-owned/);
      assert.deepEqual(worker?.networking, { serviceDomains: { '<hasDomain>': { port: spokeRegistryPort } } });
    }
  });
}

for (const apiRole of ['hub', 'missing'] as const) {
  test(`installer refuses an API reporting a ${apiRole} role at first launch`, async () => {
    const run = fixture('none', apiRole);
    const grant = await run.grant;
    await assert.rejects(grant.launch({ ...input, environments: ['production'] }, run.observer), /did not become ready/);
    assert.deepEqual(run.completed, []);
  });
}

test('browser install refuses unapproved workspaces, changed templates and pre-existing projects', async () => {
  const run = fixture();
  await assert.rejects((await run.grant).launch({ ...input, workspaceId: 'other', environments: ['staging'] }, run.observer), /not authorized/);
  assert.deepEqual(run.calls, ['authorizedWorkspaces']);
  for (const issue of ['drift', 'conflict'] as const) {
    const unsafe = fixture(issue);
    await assert.rejects((await unsafe.grant).launch({ ...input, environments: ['staging'] }, unsafe.observer), /changed|could not be verified/);
    assert.ok(!unsafe.calls.includes('projectCreate'));
  }
});

test('a lost project creation reply never creates a second project while the original is unconfirmed', async () => {
  const run = fixture('after-project-create');
  const grant = await run.grant;
  assert.ok(grant.recover);
  let submitted = false;
  const recovery = {
    id: 'reviewed-launch', verified: [], submitted: [],
    async beforeWrite() {},
    async beforeProjectCreate() { submitted = true; },
  };
  const launch = { ...input, environments: ['production'] as const };
  const request = { ...launch, environments: [...launch.environments] };
  const observe = { async step() {},
    async project(id: string) { run.observer.project(id); },
    async environment(name: InstallationEnvironment, origin: string) { run.observer.environment(name, origin); },
  };
  await assert.rejects(grant.recover(request, observe, recovery), /Connection lost/);
  assert.equal(submitted, true);
  const saved = { ...recovery, projectCreateSubmitted: submitted };
  await assert.rejects(grant.recover(request, observe, saved), /original project creation is still unconfirmed/);
  assert.equal(run.calls.filter((operation) => operation === 'projectCreate').length, 1);
  run.revealCreatedProject();
  await grant.recover(request, observe, saved);
  assert.deepEqual(run.completed, ['production']);
  assert.equal(run.calls.filter((operation) => operation === 'projectCreate').length, 1);
});

test('a reviewed private workload addition resumes on the original services after a lost template reply', async () => {
  const observation = (serviceName: string, serviceId: string): InstallationService => ({
    serviceName, serviceId, source: { image }, activeDeployments: [{ status: 'SUCCESS' }],
    domains: { serviceDomains: [], customDomains: [] },
  });
  const site = observation('private-site-production', 'original-site');
  const added = observation('auxiliary-worker-production', 'new-worker');
  let inventory = [site];
  let submitted = false;
  let attempts = 0;
  const write: RailwayInstallationWriter = async (_access, scope, command, hooks) => {
    assert.equal(scope.projectId, projectId);
    assert.equal(scope.environmentId, 'env-production');
    assert.equal(command.kind, 'place');
    if (command.kind !== 'place') return;
    assert.deepEqual(command.retained, [{ name: site.serviceName, id: site.serviceId }]);
    assert.deepEqual(Object.values(command.template.services!), [{ name: added.serviceName, source: { image } }]);
    await hooks.checkpointBeforePlacement?.();
    assert.ok(submitted);
    attempts++;
    inventory = [site, added];
    throw new Error('Placement reply lost');
  };
  const fixture = {
    access: { credential: { kind: 'workspace' as const, token: 'fixture' }, transport: {
      async graphql(): Promise<never> { throw new Error('The test must use the scoped writer'); },
    } },
    scope: { projectId, environmentId: 'env-production', workspaceId }, templateId: 'template',
    template: { services: {
      site: { name: site.serviceName, source: { image } },
      worker: { name: added.serviceName, source: { image } },
    } },
    approved: new Set([added.serviceName]), initial: inventory,
    async checkpointAddition() { submitted = true; },
    async read() { return inventory; }, write, async sleep() {},
  };
  await assert.rejects(placeReviewedInstallationServices({ ...fixture, submitted }), /reply lost/);
  await assert.rejects(placeReviewedInstallationServices({ ...fixture, submitted: false, initial: inventory }), /outside the saved operation/);
  assert.deepEqual(await placeReviewedInstallationServices({ ...fixture, submitted }), [site, added]);
  assert.equal(attempts, 1);
  inventory = [observation(site.serviceName, 'different-site'), added];
  await assert.rejects(placeReviewedInstallationServices({ ...fixture, submitted }), /changed a retained installation service/);
});

test('an approved spoke update places only the new private workload through the Railway writer', async () => {
  const run = fixture();
  const id = 'reviewed-topology';
  const target = { id, projectId, workspaceId, name: input.name, requested: ['production'] as const, deploymentControl: 'hub_managed' as const };
  const observe = {
    async step() {}, async project(value: string) { run.observer.project(value); }, async environment() {},
  };
  const grant = await run.grant;
  await grant.recover!({ ...input, environments: ['production'] }, observe,
    { id, deploymentControl: 'hub_managed', verified: [], submitted: [], async beforeWrite() {} });
  const api = Object.values(run.deployments.get('env-production')?.services ?? {}).find(({ name }) => name === 'private-api-production');
  const apiVariables = api?.variables as Record<string, unknown> | undefined;
  assert.deepEqual(apiVariables?.[installationDeploymentControlVariable], { defaultValue: 'hub_managed' });
  const installer = { services: { ...raw.services, extra: { name: 'auxiliary-worker-staging', source: { image } } } };
  const next = await run.connect(installer);
  assert.ok(next.maintain);
  const update = { action: 'update', environment: 'production' } as const;
  await assert.rejects(next.maintain(target, update, observe, async () => {}), /different service layout/);
  assert.equal(run.calls.filter((operation) => operation === 'templateDeployV2').length, 1);
  let checkpointed = false;
  await next.maintain(target, { ...update, addServices: ['auxiliary-worker'],
    async checkpointAddition() { checkpointed = true; } }, observe, async () => {});
  assert.ok(checkpointed);
  assert.ok(run.domainUpdates.includes('private-api-production ' + installationDeploymentControlVariable + ' hub_managed'));
  assert.equal(run.calls.filter((operation) => operation === 'projectCreate').length, 1);
  assert.equal(run.calls.filter((operation) => operation === 'templateDeployV2').length, 2);
  const services = Object.values(run.deployments.get('env-production')?.services ?? {});
  assert.equal(services.length, names.length + 1);
  assert.equal(services.find(({ name }) => name === 'auxiliary-worker-production')?.networking, undefined);
  assert.deepEqual(run.plans.at(-1)?.workloads.filter(({ name }) => name !== 'auxiliary-worker-production').map(({ id }) => id),
    names.map((name) => name + '-production'));
});

test('a reviewed installation removal rejects incomplete inventory and a changed volume, then reconciles exact absence', async () => {
  const run = fixture();
  const grant = await run.grant;
  assert.ok(grant.recover && grant.maintain && grant.inspectRemoval);
  run.unrelatedProjects.push({ id: 'other-project', name: 'retained-app', workspaceId: null });
  const steps: string[] = [];
  const observe = { async step(label: string) { steps.push(label); }, async project() {}, async environment() {} };
  const target = { id: 'reviewed-launch', projectId, workspaceId, name: input.name, requested: ['production'] as const };
  await grant.recover({ ...input, environments: ['production'] }, observe,
    { id: target.id, verified: [], submitted: [], async beforeWrite() {} });
  run.setIncompleteRemovalInventory(true);
  await assert.rejects(grant.inspectRemoval(target), /full installation removal inventory/);
  run.setIncompleteRemovalInventory(false);
  await assert.rejects(grant.inspectRemoval({ ...target, id: 'other-installation' }), /original project/);
  const reviewed = await grant.inspectRemoval(target);
  assert.equal(reviewed.services.length, names.length);
  assert.deepEqual(reviewed.volumes, ['private-db-production-volume']);
  assert.ok(!run.calls.includes('projectDelete'));
  const action = { action: 'wipe', inventoryDigest: reviewed.digest } as const;
  run.removalVolumes.push({ id: 'another-disk', name: 'Unreviewed volume' });
  await assert.rejects(grant.maintain(target, action, observe, async () => assert.fail('Scope drift reached the write fence')), /inventory changed/);
  assert.ok(!run.calls.includes('projectDelete'));
  run.removalVolumes.pop();
  let admissions = 0;
  await grant.maintain(target, action, observe, async () => { admissions++; });
  await grant.maintain(target, action, observe, async () => assert.fail('Absence reconciliation must not write'));
  assert.equal(admissions, 1);
  assert.equal(run.calls.filter((name) => name === 'projectDelete').length, 1);
  assert.equal(steps.at(-1), 'Verify the hosting project is gone');
});

test('domain writes are fenced to the owned production web service and settle by readback', async () => {
  const run = fixture();
  const grant = await run.grant;
  assert.ok(grant.recover && grant.domains);
  const id = 'marked-launch';
  await grant.recover({ ...input, environments: ['production'] }, {
    async step() {}, async project() {}, async environment() {},
  }, { id, submitted: [], verified: [], async beforeWrite() {},
    marketplaceEnrollment(actual) { assert.equal(actual, projectId); return 'fixture-enrollment'; } });
  const services = Object.values(run.deployments.get('env-production')?.services ?? {});
  const enrollment = services.flatMap(({ name, variables }) => {
    const value = (variables as Record<string, unknown> | undefined)?.PLATFOLIO_MARKETPLACE_ENROLLMENT;
    return value ? [[name, value]] : [];
  });
  assert.deepEqual(enrollment, [
    ['installation-worker-production', { defaultValue: 'fixture-enrollment' }],
  ]);
  const target = { id, name: input.name, projectId, workspaceId, requested: ['production'] as const,
    siteOrigin: 'https://private-site-production.up.railway.app' };
  const command = { action: 'attach', hostname: 'workspace.example.com' } as const;
  let writes = 0;
  const fence = async () => { writes++; };
  await assert.rejects(grant.domains({ ...target, projectId: 'other' }, command, fence), /original project/);
  await assert.rejects(grant.domains({ ...target, siteOrigin: 'https://private-api-production.up.railway.app' }, command, fence), /original public service/);
  assert.equal(writes, 0);
  const [domain] = await grant.domains(target, command, fence);
  assert.equal(domain?.dnsStatus, 'verified');
  assert.equal(domain?.certificateStatus, 'failed');
  assert.equal(domain?.records[0]?.value, 'target.up.railway.app');
  await grant.domains(target, command, fence);
  assert.equal(writes, 1);
  const activate = { ...command, action: 'activate', domainId: domain!.id } as const;
  await assert.rejects(grant.domains(target, activate, fence), /not verified ownership and HTTPS/);
  assert.equal(writes, 1);
  run.issueDomainCertificate();
  await grant.domains(target, activate, fence);
  assert.equal(writes, 7);
  assert.ok(run.domainUpdates.includes('private-site-production PLATFOLIO_PRIMARY_SITE_DOMAIN_ID domain-owned'));
  assert.deepEqual(run.domainUpdates.filter((entry) => entry.startsWith('private-api-production PLATFOLIO_ALLOWED_ORIGINS ')),
    ['private-api-production PLATFOLIO_ALLOWED_ORIGINS https://workspace.example.com']);
  for (const service of ['site', 'identity', 'api']) {
    assert.ok(run.domainUpdates.includes('private-' + service + '-production PLATFOLIO_SITE_ORIGIN https://workspace.example.com'));
    assert.ok(run.domainUpdates.includes('deploy private-' + service + '-production'));
  }
  await assert.rejects(grant.domains(target, { ...command, action: 'detach', domainId: 'moved' }, fence), /changed after review/);
  assert.deepEqual(await grant.domains(target, { ...command, action: 'detach', domainId: domain!.id, revokeIdentity: true }, fence), []);
  assert.equal(writes, 14);
  for (const service of ['site', 'identity', 'api']) {
    assert.ok(run.domainUpdates.includes('private-' + service + '-production PLATFOLIO_SITE_ORIGIN ' + target.siteOrigin));
  }
  assert.equal(run.domainUpdates.filter((entry) => entry.startsWith('private-api-production PLATFOLIO_ALLOWED_ORIGINS ')).at(-1),
    'private-api-production PLATFOLIO_ALLOWED_ORIGINS ' + target.siteOrigin);
  assert.equal(run.domainUpdates.at(-1), 'detach');
  assert.ok(!run.calls.includes('serviceInstanceUpdate'));
  assert.equal(run.calls.filter((operation) => operation === 'templateDeployV2').length, 1);
});

test('browser install refuses readiness if Railway exposes OpenBao publicly', async () => {
  const run = fixture('public-vault');
  await assert.rejects((await run.grant).launch({ ...input, environments: ['staging'] }, run.observer), /public ingress/);
  assert.deepEqual(run.completed, []);
});

test('a reviewed workspace uses team and app names on all four public Railway services', async () => {
  const run = fixture();
  const grant = await run.grant;
  const origins: string[] = [];
  await grant.recover!({ ...input, environments: ['production'] }, {
    async step() {}, async project(id) { run.observer.project(id); },
    async environment(_name, origin) { origins.push(origin); },
  }, { id: 'named-launch', teamSlug: 'fractalsynapse', submitted: [], verified: [],
    async beforeWrite() {}, observeApiOrigin: (_name, origin) => { origins.push(origin); },
  });
  assert.deepEqual(origins, [
    'https://platfolio-fractalsynapse-platfolio-api-production.up.railway.app',
    'https://platfolio-fractalsynapse-platfolio-production.up.railway.app',
  ]);
  const api = Object.values(run.deployments.get('env-production')?.services ?? {})
    .find(({ name }) => name === 'private-api-production');
  assert.deepEqual((api?.variables as Record<string, unknown> | undefined)?.PLATFOLIO_API_ORIGIN, {
    defaultValue: 'https://platfolio-fractalsynapse-platfolio-api-production.up.railway.app',
  });
  assert.ok(!run.calls.includes('serviceDomainAvailable'));
  assert.equal(run.calls.filter((operation) => operation === 'serviceDomainUpdate').length, 4);
});

test('a hub upgrade can restore only an installer matching the approved recipe digest', () => {
  const prior = { clientId: 'fixture-client', callback, templateCode: 'pinned-template', installer: raw,
    revision: 'a'.repeat(40), templateDigest: railwayTemplateDigest(raw) };
  const images = inspectRailwayInstaller(prior)!;
  const pin = { revision: prior.revision, templateDigest: prior.templateDigest, images };
  const newer = structuredClone(raw);
  newer.services[0]!.source.image = 'example.test/new-site@sha256:' + 'd'.repeat(64);
  const current = { ...prior, installer: newer, revision: 'd'.repeat(40), templateDigest: railwayTemplateDigest(newer) };
  assert.deepEqual(replayRailwayInstaller(current, pin), prior);
  const expanded = { services: { ...newer.services, extra: { name: 'auxiliary-worker-staging', source: { image } } } };
  assert.deepEqual(replayRailwayInstaller({ ...current, installer: expanded, templateDigest: railwayTemplateDigest(expanded) }, pin), prior);
  assert.equal(replayRailwayInstaller(current, { ...pin, templateDigest: current.templateDigest }), undefined);
  newer.services[0]!.variables.HOST_REFERENCE.defaultValue = 'changed-host-setting';
  assert.equal(replayRailwayInstaller({ ...current, templateDigest: railwayTemplateDigest(newer) }, pin), undefined);
  assert.equal(replayRailwayInstaller(current, { ...pin, images: images.map((image) => ({ ...image, service: 'site' })) }), undefined);
});

test('recovery observes the existing deployment and expansion deploys only the new environment', async () => {
  const run = fixture('after-submit');
  const grant = await run.grant;
  assert.ok(grant.recover);
  const observe = {
    async step() {},
    async project(id: string) { run.observer.project(id); },
    async environment(name: InstallationEnvironment, origin: string) { run.observer.environment(name, origin); },
  };
  const initial: InstallationRecovery = {
    id: 'marked-launch', verified: [], submitted: [],
    hubSignInRegistration: (environment) => 'fixture-registration-' + environment,
    async beforeWrite(name) { if (name) assert.equal(name, 'staging'); },
  };
  await assert.rejects(grant.recover({ ...input, environments: ['staging'] }, observe, initial), /Resume the saved installation/);
  assert.equal(run.calls.filter((operation) => operation === 'templateDeployV2').length, 1);

  const resumed = { ...initial, projectId, submitted: ['staging'] as const,
    async beforeWrite() { throw new Error('Recovery must not replay a write'); } };
  await grant.recover({ ...input, environments: ['staging'] }, observe, resumed);
  const staging = run.deployments.get('env-staging');
  assert.ok(staging);
  const grantedServices = Object.values(staging.services ?? {}).filter((service) => Object.hasOwn(service.variables ?? {}, 'PLATFOLIO_HUB_SIGN_IN_REGISTRATION'));
  assert.deepEqual(grantedServices.map(({ name }) => name), ['private-api-staging']);
  const grantedVariables = grantedServices[0]?.variables as Record<string, unknown> | undefined;
  assert.deepEqual(grantedVariables?.PLATFOLIO_HUB_SIGN_IN_REGISTRATION, { defaultValue: 'fixture-registration-staging' });
  assert.equal(run.calls.filter((operation) => operation === 'templateDeployV2').length, 1);

  const expanded = { ...resumed, verified: ['staging'] as const,
    async beforeWrite(name?: InstallationEnvironment) { if (name) assert.equal(name, 'production'); } };
  await grant.recover({ ...input, environments: ['staging', 'production'] }, observe, expanded);
  assert.deepEqual(run.completed, ['staging', 'production']);
  assert.equal(run.deployments.get('env-staging'), staging);
  assert.equal(run.calls.filter((operation) => operation === 'templateDeployV2').length, 2);
  assert.equal(run.calls.filter((operation) => operation === 'projectCreate').length, 1);
});


test('Railway project consent updates the original production environment and rejects broader or moved targets', async () => {
  const run = fixture();
  const launch = await run.grant;
  const observe = {
    async step() {},
    async project(id: string) { run.observer.project(id); },
    async environment(name: InstallationEnvironment, origin: string) { run.observer.environment(name, origin); },
  };
  const target = { id: 'marked-launch', projectId, workspaceId, name: input.name, requested: ['production'] as const };
  await launch.recover!({ ...input, environments: ['production'] }, observe,
    { id: target.id, verified: [], submitted: [], async beforeWrite() {} });
  const exact = { id: projectId, name: input.name };
  const scope = 'openid email profile project:member';
  run.setProjectGrant(scope + ' workspace:admin', [exact]);
  await assert.rejects(run.connect(raw, target), /did not authorize deployment/);
  run.setProjectGrant(scope + ' offline_access', [exact]);
  await assert.rejects(run.connect(raw, target), /did not authorize deployment/);
  run.setProjectGrant(scope, [exact, { id: 'another-project', name: 'another' }]);
  await assert.rejects(run.connect(raw, target), /only the original Railway project/);
  run.setProjectGrant(scope, [{ id: 'another-project', name: input.name }]);
  await assert.rejects(run.connect(raw, target), /only the original Railway project/);
  run.setProjectGrant(scope, [exact]);
  const start = run.calls.length;
  const grant = await run.connect(raw, target);
  assert.deepEqual(grant.project, { ...exact, workspaceId, spokeId: target.id });
  assert.deepEqual(grant.workspaces, []);
  assert.equal(grant.domains, undefined);
  assert.equal(grant.recover, undefined);
  assert.equal(grant.inspectRemoval, undefined);
  const noWrites = async () => assert.fail('Mismatched placement reached the provider write fence');
  await assert.rejects(grant.maintain!(target, { action: 'wipe' }, observe, noWrites), /limited to updating/);
  await assert.rejects(grant.maintain!({ ...target, projectId: 'another-project' },
    { action: 'update', environment: 'production' }, observe, noWrites), /limited to updating/);
  await assert.rejects(grant.maintain!(target, { action: 'update', environment: 'staging' }, observe, noWrites), /limited to updating/);
  await grant.maintain!(target, { action: 'update', environment: 'production' }, observe, async () => {});
  assert.equal(run.plans.at(-1)?.projectId, projectId);
  assert.ok(run.calls.slice(start).includes('serviceInstanceDeploy'));
  assert.ok(!run.calls.slice(start).some(name => ['projects', 'authorizedWorkspaces', 'template', 'projectDelete'].includes(name)));
  run.environments[0]!.id = 'another-production-environment';
  await assert.rejects(grant.maintain!(target, { action: 'update', environment: 'production' }, observe, noWrites), /environment changed/);
});

test('maintenance updates the installed environment in place and wipes only the verified project', async () => {
  const run = fixture();
  const grant = await run.grant;
  assert.ok(grant.recover && grant.maintain);
  const observe = {
    async step() {},
    async project(id: string) { run.observer.project(id); },
    async environment(name: InstallationEnvironment, origin: string) { run.observer.environment(name, origin); },
  };
  await grant.recover({ ...input, environments: ['staging', 'production'] }, observe,
    { id: 'marked-launch', verified: [], submitted: [], async beforeWrite() {} });
  const staging = run.deployments.get('env-staging');
  const production = structuredClone(run.deployments.get('env-production'));
  const site = Object.values(staging?.services ?? {}).find(({ name }) => name === 'private-site-staging');
  assert.ok(site?.source);
  assert.equal(Object.hasOwn(site.variables ?? {}, 'PLATFOLIO_DEPLOY_PROFILE'), false);
  const siteVariables = site.variables as Record<string, unknown>;
  delete siteVariables.PLATFOLIO_INTERNAL_API_ORIGIN;
  siteVariables.PLATFOLIO_DB_URL = { defaultValue: '${{private-db-staging.DATABASE_URL}}' };
  const installedSource = site.source as { image: string };
  installedSource.image = 'example.test/prior@sha256:' + 'a'.repeat(64);
  const existingVault = structuredClone(Object.values(staging?.services ?? {}).find(({ name }) => name === 'openbao-staging'));
  const target = { id: 'marked-launch', projectId, workspaceId, name: input.name, requested: ['staging', 'production'] as const };
  await assert.rejects(grant.maintain({ ...target, id: 'another-launch' }, { action: 'wipe' }, observe, async () => {}), /not be verified/);
  assert.ok(staging?.services);
  const stagingServices: NonNullable<RailwayTemplateConfig['services']> = staging.services;
  const legacyDatabase = Object.values(stagingServices).find(({ name }) => name === 'private-db-staging');
  assert.ok(legacyDatabase);
  legacyDatabase.source = { image: 'postgres:17@sha256:' + 'a'.repeat(64) };
  const preservedDatabase = structuredClone(legacyDatabase);
  stagingServices.unmanaged = { name: 'unmanaged', source: { image } };
  await assert.rejects(grant.maintain(target, { action: 'wipe' }, observe, async () => {}), /unexpected service/);
  delete stagingServices.unmanaged;
  assert.ok(!run.calls.includes('projectDelete'));
  const getStorage = () => Object.values(stagingServices).find(({ name }) => name === spokeRegistryBackendName('staging'));
  const registry = structuredClone(getStorage());
  assert.ok(registry);
  const supportWorker = { name: 'support-worker-staging',
    source: { image: image.split('@')[0] + ':support-sha-' + 'b'.repeat(40) + '@sha256:' + 'e'.repeat(64) } };
  const update = { action: 'update', environment: 'staging' } as const;
  stagingServices.supportWorker = { ...supportWorker, source: { image: supportWorker.source.image.replace('private-site-staging:', 'untrusted:') } };
  await assert.rejects(grant.maintain(target, update, observe, async () => {}), /different service layout/);
  stagingServices.supportWorker = { ...supportWorker, networking: { serviceDomains: {} } };
  await assert.rejects(grant.maintain(target, update, observe, async () => {}), /different service layout/);
  stagingServices.supportWorker = structuredClone(supportWorker);
  const worker = Object.values(stagingServices).find(({ name }) => name === 'installation-worker-staging');
  assert.ok(worker);
  const api = Object.values(stagingServices).find(({ name }) => name === 'private-api-staging');
  const apiVariables = api?.variables as Record<string, unknown>;
  assert.deepEqual(apiVariables.PLATFOLIO_CROSS_SPOKE_SERVICES, { defaultValue: 'on' });
  delete apiVariables.PLATFOLIO_CROSS_SPOKE_SERVICES;
  delete apiVariables.PLATFOLIO_WEB_SESSION_KEY;
  const workerVariables = worker.variables as Record<string, unknown>;
  const installedWorkerSettings = worker.deploy as { startCommand: string };
  installedWorkerSettings.startCommand = 'node /app/scripts/previous-worker.ts';
  delete apiVariables.PLATFOLIO_MARKETPLACE_ARTIFACT_ORIGIN;
  delete workerVariables.PLATFOLIO_MARKETPLACE_ARTIFACT_ORIGIN;
  await grant.maintain({ ...target, hubSignInRegistration: 'fixture-upgrade-registration' }, update, observe, async () => {});
  assert.deepEqual(run.plans.map(({ environment }) => environment), ['staging', 'production', 'staging']);
  const [first, , upgraded] = run.plans;
  assert.equal(first!.recipeDigest, railwayTemplateDigest(raw));
  assert.equal(first!.workloads.some(({ id }) => Boolean(id)), false);
  assert.equal(upgraded!.projectId, projectId);
  assert.equal(upgraded!.workloads.length, names.length);
  assert.ok(upgraded!.workloads.every(({ id: serviceId }) => serviceId));
  assert.deepEqual(legacyDatabase, preservedDatabase);
  assert.deepEqual(getStorage(), registry);
  assert.deepEqual(stagingServices.supportWorker, supportWorker);
  assert.equal(installedWorkerSettings.startCommand, workerStart);
  assert.equal(installedSource.image, image);
  assert.deepEqual(site.variables, { HOST_REFERENCE: { defaultValue: '${{private-db-staging.RAILWAY_PRIVATE_DOMAIN}}' },
    PLATFOLIO_DEPLOY_PROFILE: { defaultValue: 'spoke' },
    PLATFOLIO_INTERNAL_API_ORIGIN: { defaultValue: 'http://${{private-api-staging.RAILWAY_PRIVATE_DOMAIN}}:8080' } });
  assert.deepEqual(apiVariables.PLATFOLIO_WEB_SESSION_KEY, { defaultValue: '${{private-site-staging.PLATFOLIO_WEB_SESSION_KEY}}' });
  assert.deepEqual(apiVariables.PLATFOLIO_DEPLOY_PROFILE, { defaultValue: 'spoke' });
  const identity = Object.values(stagingServices).find(({ name }) => name === 'private-identity-staging');
  assert.deepEqual((identity?.variables as Record<string, unknown>).PLATFOLIO_DEPLOY_PROFILE, { defaultValue: 'spoke' });
  assert.equal(run.calls.filter((name) => name === 'variableCollectionUpsert').length, 4);
  assert.equal(run.calls.filter((name) => name === 'variableDelete').length, 1);
  assert.deepEqual(apiVariables.PLATFOLIO_CROSS_SPOKE_SERVICES, { defaultValue: 'on' });
  assert.deepEqual(apiVariables.PLATFOLIO_MARKETPLACE_ARTIFACT_ORIGIN, { defaultValue: registryOrigin });
  assert.deepEqual(workerVariables.PLATFOLIO_MARKETPLACE_ARTIFACT_ORIGIN, { defaultValue: registryOrigin });
  assert.deepEqual(run.deployments.get('env-production'), production);
  assert.deepEqual(Object.values(staging?.services ?? {}).find(({ name }) => name === 'openbao-staging'), existingVault);
  assert.equal(run.calls.filter((name) => name === 'templateDeployV2').length, 2);
  await assert.rejects(grant.maintain(target, { action: 'wipe' }, observe, async () => {}), /unexpected service/);
  delete stagingServices.supportWorker;
  await grant.maintain(target, { action: 'wipe' }, observe, async () => {});
  await grant.maintain(target, { action: 'wipe' }, observe, async () => { throw new Error('Already removed'); });
  assert.equal(run.calls.filter((name) => name === 'projectDelete').length, 1);
});


test('CI binds only a scoped workspace token without requiring an OAuth account', async () => {
  const selected = 'fixture-workspace';
  const bind = railwayInstallationAccess({ clientId: '', callback: '', revision: '0'.repeat(40),
    templateCode: 'fixture-template', templateDigest: '1'.repeat(64) }, fetch, {
    async graphql({ operation, variables, credential }) {
      if (operation === 'verifyWorkspaceToken') {
        const scope = credential.token === 'different-workspace-token' ? 'another-workspace' : selected;
        return { workspace: { id: variables?.workspaceId }, apiToken: { workspaces: [{ id: scope }] } } as never;
      }
      if (operation === 'excludeAccountToken') {
        if (credential.token === 'workspace-token') throw new RailwayAuthorizationDenied(operation);
        return { me: { id: 'fixture-account' } } as never;
      }
      throw new Error('Unexpected Railway request ' + operation);
    },
  });
  assert.deepEqual((await bind('workspace-token', undefined, selected)).workspaces, [{ id: selected, name: selected }]);
  assert.deepEqual((await bind('different-workspace-token', undefined, selected)).workspaces, []);
  assert.deepEqual((await bind('personal-token', undefined, selected)).workspaces, []);
});
