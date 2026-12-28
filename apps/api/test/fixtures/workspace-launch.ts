import { customSpokePackageFixture } from './custom-spoke-package.ts';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { setTimeout as wait } from 'node:timers/promises';
import { boot, configFromEnv, installationAuthorizationCallback } from '@platfolio/control-plane';
import { customerInstallationNames, installationWorkerReadiness, spokeRegistryPort } from '../../../../packages/contracts/src/customer-installation-services.ts';
import type { InstallationAuthorizationRequest, InstallationTarget } from '../../../../packages/contracts/src/installation-provider.ts';
import { railwayTemplateDigest } from '../../../../packages/contracts/src/railway-template.ts';
import { productGateway } from '../../src/product.ts';

const [certificate, key, candidate] = process.argv.slice(2);
const database = process.env.PLATFOLIO_DB_URL && new URL(process.env.PLATFOLIO_DB_URL);
if (!certificate || !key || !database || database.hostname !== '127.0.0.1' ||
    !/^platfolio_p3_[a-z0-9_]+$/.test(process.env.PLATFOLIO_DB_SCHEMA ?? '')) {
  throw new Error('Supply a TLS certificate, key, and a disposable platfolio_p3_ schema on local PostgreSQL');
}
const site = 'http://localhost:5173';
const api = 'http://127.0.0.1:37882';
const provider = 'https://127.0.0.1:37883';
const issuer = 'http://localhost:8081/realms/platfolio';
const environment = {
  PLATFOLIO_SITE_ORIGIN: site, PLATFOLIO_API_ORIGIN: api,
  PLATFOLIO_INSTALLATION_ID: 'hub-local-workspace-fixture', PLATFOLIO_DEPLOY_PROFILE: 'hub',
  PLATFOLIO_IDENTITY_ISSUER: issuer, PLATFOLIO_IDENTITY_AUDIENCE: 'platfolio-api',
  PLATFOLIO_IDENTITY_JWKS_URI: issuer + '/protocol/openid-connect/certs',
  PLATFOLIO_DB_URL: process.env.PLATFOLIO_DB_URL,
  PLATFOLIO_DB_SCHEMA: process.env.PLATFOLIO_DB_SCHEMA,
  PLATFOLIO_WEB_SESSION_KEY: process.env.PLATFOLIO_WEB_SESSION_KEY,
  HOST: '127.0.0.1', PORT: '37882',
};
const config = configFromEnv(environment);
const revision = (candidate === 'next' ? 'b' : 'a').repeat(40);
const installer = { services: Object.fromEntries(Object.entries(customerInstallationNames('staging')).map(([role, name]) => [name, {
  name, source: { image: (role === 'registry' ? 'registry:3' : 'example.test/' + role) + '@sha256:' + (candidate === 'next' && !['database', 'vault', 'registry'].includes(role) ? 'd' : 'c').repeat(64) },
  ...(['api', 'site', 'identity'].includes(role) ? { networking: { serviceDomains: {} } } : {}),
      ...(role === 'worker' ? { networking: { serviceDomains: { '<hasDomain>': { port: spokeRegistryPort } } } } : {}),
  ...(role === 'worker' ? { deploy: { healthcheckPath: installationWorkerReadiness } } : {}),
}])) };
const callback = api + installationAuthorizationCallback;
const spokeOrigins = {
  site: 'https://staged-fixture-site.up.railway.app',
  api: 'https://staged-fixture-api.up.railway.app',
  identity: 'https://staged-fixture-identity.up.railway.app',
  registry: 'https://staged-fixture-registry.up.railway.app',
};
const domains = new Map<string, { hostname: string; checked: boolean; activationChecks?: number; endpointChecked?: boolean; providerDenied?: boolean; canonical?: boolean }>();
const domainReconnect = candidate === 'domain-reconnect';
const domainSignIn = candidate === 'domain-sign-in' || domainReconnect;
const removed = new Set<string>();
const interruptedUpdates = new Set<string>();
const removalDigest = 'sha256:' + 'f'.repeat(64);
const fixtureProjectId = (id: string) => candidate === 'removal' ? id : 'fixture-' + id;
config.installation = { returnTo: site, configuration: { installer, revision, templateDigest: railwayTemplateDigest(installer),
  clientId: 'browser-fixture', templateCode: 'browser-fixture', callback } };
config.hubBootstrapKey = 'h'.repeat(43);
function authorizeFixture(target?: InstallationTarget): InstallationAuthorizationRequest {
  const state = randomUUID();
  return { state, url: provider + '/authorize?state=' + state, async complete(input) {
    if (input.state !== state || input.code !== 'local-fixture-approval' || input.issuer !== provider) {
      throw new Error('Unrecognized local fixture response');
    }
    const expiredDomainReads = new Set<string>();
    return { expires: Date.now() + 600_000, workspaces: target ? [] : [{ id: 'local-workspace', name: 'Local rehearsal' }],
      ...(target ? { project: { id: target.projectId, workspaceId: target.workspaceId, name: target.name, spokeId: target.id } } : {}),
      async launch() { throw new Error('The fixture requires a journal checkpoint'); },
      async recover(input, observe, recovery) {
        if (input.environments.join(',') !== 'production' || !recovery.firstSignIn) throw new Error('Unreviewed fixture input');
        if (candidate === 'custom' && recovery.recipe?.profileDigest !== customSpokePackageFixture(1).recipe.profileDigest) {
          throw new Error('The reviewed custom profile changed');
        }
        await recovery.beforeWrite();
        if (!recovery.projectId) {
          await observe.step('Create the hosting project', 'WORKING');
          await wait(3_500);
          await observe.project(fixtureProjectId(recovery.id));
          await observe.step('Verify the hosting project', 'READY');
          await observe.step('Deploy and check production', 'WORKING');
          await wait(3_500);
          await recovery.beforeWrite('production');
          throw new Error('The provider interrupted the first launch');
        }
        if (recovery.projectId !== fixtureProjectId(recovery.id) || !recovery.submitted.includes('production')) {
          throw new Error('Wrong launch checkpoint');
        }
        await observe.step('Check the earlier deployment of production', 'WORKING');
        await wait(3_500);
        await observe.step('Check the earlier deployment of production', 'READY');
        recovery.observeApiOrigin?.('production', spokeOrigins.api);
        await observe.environment('production', spokeOrigins.site);
        await observe.addresses?.('production', spokeOrigins);
      },
      async maintain(target, action, observe, beforeWrite) {
        if (candidate === 'removal' && action.action === 'wipe') {
          if (action.inventoryDigest !== removalDigest || target.projectId !== fixtureProjectId(target.id) || target.workspaceId !== 'local-workspace' ||
              target.requested.join(',') !== 'production') throw new Error('Wrong removal placement');
          if (!removed.has(target.projectId)) {
            await observe.step('Remove the hosting project and its storage', 'WORKING');
            await beforeWrite();
            removed.add(target.projectId);
            throw new Error('Lost the removal response');
          }
          await observe.step('Verify the hosting project is gone', 'READY');
          return;
        }
        if (!['next', 'custom'].includes(candidate ?? '') || action.action !== 'update' || action.environment !== 'production' || target.projectId !== 'fixture-' + target.id ||
            target.workspaceId !== 'local-workspace' || target.requested.join(',') !== 'production') throw new Error('Wrong update placement');
        if (candidate === 'custom' && action.recipe?.profileDigest !== customSpokePackageFixture(2).recipe.profileDigest) {
          throw new Error('The reviewed successor profile changed');
        }
        await beforeWrite();
        await observe.step('Update private-identity-production', 'WORKING');
        if (!interruptedUpdates.has(target.projectId)) {
          interruptedUpdates.add(target.projectId);
          throw new Error('The provider interrupted the first update');
        }
        await observe.step('Update private-identity-production', 'READY');
        await observe.step('Update private-site-production', 'WORKING');
        await wait(4_000);
        await observe.step('Update private-site-production', 'READY');
        await wait(4_000);
        await observe.environment('production', spokeOrigins.site);
        await observe.addresses?.('production', spokeOrigins);
      },
      async inspectRemoval(target) {
        if (candidate !== 'removal' || target.projectId !== fixtureProjectId(target.id) || target.workspaceId !== 'local-workspace' ||
            target.requested.join(',') !== 'production' || removed.has(target.projectId)) throw new Error('Wrong removal review');
        return { digest: removalDigest, services: ['private-site-production'], volumes: ['workspace-database'], domains: [] };
      },
      async domains(target, command, beforeWrite) {
        if (target.projectId !== 'fixture-' + target.id || target.workspaceId !== 'local-workspace' ||
          target.siteOrigin !== 'https://staged-fixture-site.up.railway.app') throw new Error('Wrong web service');
        const service = command.service ?? 'site';
        const id = service === 'site' ? target.id : target.id + '-' + service;
        if (command.action !== 'list') await beforeWrite();
        if (command.action === 'attach') domains.set(id, { hostname: command.hostname, checked: false });
        if (command.action === 'detach') domains.delete(id);
        const current = domains.get(id);
        if (!current) return [];
        if (command.action === 'activate' && domainSignIn && current.checked) {
          if (service === 'site') current.activationChecks = 0;
          else current.canonical = true;
        }
        if (command.action === 'list') {
          if (domainReconnect && service === 'registry' && !current.providerDenied) {
            current.providerDenied = true;
            expiredDomainReads.add(id);
          }
          if (domainReconnect && (expiredDomainReads.has(id) || service === 'site' && current.activationChecks === 1)) {
            throw new Error('The fixture Railway grant expired');
          }
          current.checked = true;
        }
        return [{ id, host: current.hostname, ...(service === 'site' ? {} : {
          service, canonical: Boolean(current.canonical), ingressOrigin: 'https://staged-fixture-' + service + '.up.railway.app',
        }), dnsStatus: current.checked ? 'verified' : 'pending',
          certificateStatus: current.checked ? domainSignIn ? 'issued' : 'failed' : 'pending', records: [
            { type: 'CNAME', host: 'workspace', fqdn: current.hostname, zone: 'example.com', value: 'target.up.railway.app',
              status: current.checked ? 'propagated' : 'requires-update', purpose: 'traffic' },
          ] }];
      },
    };
  } };
}
config.installationProvider = { returnTo: site, provider: { id: 'railway', revision,
  authorize: () => authorizeFixture(), authorizeProject: authorizeFixture } };

const consent = createServer({ key: readFileSync(key), cert: readFileSync(certificate) }, (request, response) => {
  const address = new URL(request.url ?? '/', provider);
  if (address.pathname !== '/authorize') { response.writeHead(404).end(); return; }
  const target = new URL(callback);
  target.search = new URLSearchParams({ state: address.searchParams.get('state') ?? '', code: 'local-fixture-approval', iss: provider }).toString();
  response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
    .end('<a href="' + target.href.replaceAll('&', '&amp;') + '">Authorize local workspace</a>');
});

const fixtureRequest: typeof fetch = async (url, options) => {
  switch (String(url)) {
    case spokeOrigins.api + '/api/v1/setup':
      return Response.json({ smtpRequired: true, smtpConfigured: candidate === 'completed', temporaryPasswordActive: candidate !== 'completed' });
    case spokeOrigins.site + '/status':
      return Response.json({ status: 'ok' });
    case spokeOrigins.site + '/version.json':
      return Response.json({ commit: revision });
    case spokeOrigins.api + '/version':
      return Response.json({ commit: revision, installationRole: 'private' });
    case spokeOrigins.api + '/readyz':
      return Response.json({ status: 'ready', checks: [{ name: 'database', status: 'ok' }, { name: 'identity', status: 'ok' }] });
    case spokeOrigins.identity + '/realms/platfolio/.well-known/openid-configuration':
      return Response.json({ issuer: spokeOrigins.identity + '/realms/platfolio' });
    default:
      return fetch(url, options);
  }
};
const running = await boot(config, fetch, [productGateway(config, environment, fixtureRequest, domainSignIn ? { endpoint: async (_host, _origin, _pin, id, service) => {
  const domain = domains.get(id);
  if (!domain?.checked) return { reachable: false };
  if (service === 'registry' && !domain.endpointChecked) {
    domain.endpointChecked = true;
    return { reachable: false };
  }
  const checks = domain.activationChecks;
  if (checks === undefined) return { reachable: true };
  domain.activationChecks = checks + 1;
  return { reachable: true, signIn: checks ? 'verified' : 'pending' };
}, dns: async (record) => Array.from(domains.values()).some(({ hostname, checked }) => checked && hostname === record.fqdn)
  ? [record.value] : [] } : undefined)]);
consent.listen(37883, '127.0.0.1');
async function stop() {
  consent.close();
  await running.stop();
}
process.once('SIGINT', () => void stop());
process.once('SIGTERM', () => void stop());
