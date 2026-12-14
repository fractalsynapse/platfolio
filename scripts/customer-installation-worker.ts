import { installationWorkerReadiness, spokeRegistryPort } from '../packages/contracts/src/customer-installation-services.ts';
import { timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { customerLaunchRun } from './customer-launch-run.ts';
import { customerOpenBao } from './customer-openbao.ts';
import { customerIdentityCommands } from './customer-service-binding-provider.ts';
import { SharedIdentityWorkerError } from './customer-shared-identity.ts';
import { customerMarketplacePairing } from './customer-marketplace-pairing.ts';
import { customerMarketplaceConnection, privateMarketplaceOrigin } from './customer-marketplace-connection.ts';
import { spokeMarketplaceEnrollment } from '../packages/workspaces/src/marketplace-enrollment.ts';
import { customerPublicationImages } from './customer-publication-images.ts';
import { customerMarketplaceOperations } from './customer-marketplace-operations.ts';
import { customerMarketplaceCopy } from './customer-marketplace-copy.ts';
import { customerMarketplaceRetention, customerRegistryOrigin, verifyCustomerCopy } from './customer-marketplace-retention.ts';
import { customerBuildDeployments, verifyBuildImages } from './customer-build-images.ts';
import { customerSourceCommands } from './customer-source-commands.ts';
import { customerRegistryCommands } from './customer-registry-commands.ts';
import { customerDeploymentCommands } from './customer-deployment-commands.ts';
import { customerRegistryStatus, customerRegistryUpstream } from './customer-registry-upstream.ts';
import { customerRegistryKeys } from './customer-registry-keys.ts';
import { customerGithubConnection } from './customer-github-connection.ts';
import { customerRailwayOAuth } from './customer-railway-oauth.ts';
import { StarterBrandChangeSchema } from '../packages/contracts/src/starter-brand.ts';
import { railwayStarterWorkerHosting } from './launch-starter-worker.ts';
import { railwaySharedIdentityHosting } from './launch-shared-identity.ts';
import { railwayStarterHosting } from './launch-starter-app.ts';
import type { MarketplaceReleaseSelection } from '../packages/contracts/src/marketplace-release.ts';
import { CustomerHostingCommandSchema, type PrivateLaunchTemplate, type PrivateRegistryReleaseStatus } from '../packages/contracts/src/customer-hosting-commands.ts';
import { ReleaseSwitchBlocked } from '../packages/contracts/src/marketplace-release-update.ts';
import { MarketplaceRecoveryBlocked } from '../packages/contracts/src/marketplace-recovery.ts';
import { privateRailwayExecution, runPrivateImageChange } from '../apps/control-plane/src/private-railway-execution.ts';
import { createKernel } from '../packages/kernel/src/index.ts';
import { artifactImages, artifactNamespace, registryAuthorization } from '../apps/control-plane/src/marketplace-artifacts.ts';
import { createRegistryGateway } from '../apps/control-plane/src/artifact-gateway.ts';

const directory = process.env.PLATFOLIO_LAUNCH_STATE_DIR;
const workerKey = process.env.PLATFOLIO_LAUNCH_WORKER_KEY;
const team = process.env.PLATFOLIO_LAUNCH_TEAM;
const client = process.env.PLATFOLIO_RAILWAY_OAUTH_CLIENT;
const callback = process.env.PLATFOLIO_RAILWAY_OAUTH_CALLBACK;
const project = process.env.PLATFOLIO_LAUNCH_APP_PROJECT || undefined;
const workspace = process.env.RAILWAY_WORKSPACE_ID;
const baoSecret = process.env.PLATFOLIO_OPENBAO_WORKER_SECRET;
const baoOrigin = process.env.PLATFOLIO_OPENBAO_URL;
if (!directory || !workerKey || workerKey.length < 32 || !team || !callback || !workspace || !baoSecret || baoSecret.length < 32 || !baoOrigin) {
  throw new Error('Complete customer installation worker configuration before starting');
}
mkdirSync(directory, { recursive: true, mode: 0o700 });
const bao = customerOpenBao(baoOrigin, baoSecret, directory);
const upstreamRegistry = customerRegistryUpstream(bao.registry);
const github = customerGithubConnection(bao);
const registryOrigin = privateMarketplaceOrigin(process.env.PLATFOLIO_REGISTRY_ORIGIN);
const enrollmentPlacement = process.env.PLATFOLIO_MARKETPLACE_ENROLLMENT;
const managedEnrollment = registryOrigin && enrollmentPlacement ? spokeMarketplaceEnrollment(enrollmentPlacement, registryOrigin) : undefined;
const marketplaceCopy = customerMarketplaceCopy(directory);
const retainedRegistry = process.env.PLATFOLIO_RETAINED_REGISTRY;
const retainedUser = process.env.PLATFOLIO_RETAINED_REGISTRY_USER;
const retainedPassword = process.env.PLATFOLIO_RETAINED_REGISTRY_PASSWORD;
if (Boolean(retainedUser) !== Boolean(retainedPassword) || (!retainedRegistry && retainedUser) ||
    (retainedRegistry?.startsWith('https:') && !retainedUser)) {
  throw new Error('Configure the customer release registry and its dedicated credentials on the private worker');
}
const registryBackend = retainedRegistry && {
  origin: retainedRegistry,
  ...(retainedUser ? { authorization: 'Basic ' + Buffer.from(`${retainedUser}:${retainedPassword}`).toString('base64') } : {}),
};
const artifactOrigin = privateMarketplaceOrigin(process.env.PLATFOLIO_MARKETPLACE_ARTIFACT_ORIGIN);
const pairingSite = privateMarketplaceOrigin(process.env.PLATFOLIO_MARKETPLACE_PAIRING_SITE);
const pairingName = process.env.PLATFOLIO_MARKETPLACE_PAIRING_NAME;
const spokeId = process.env.RAILWAY_PROJECT_ID;
const pairing = !managedEnrollment && registryOrigin && pairingSite && pairingName && spokeId
  ? customerMarketplacePairing({ hub: registryOrigin, hubSite: pairingSite, spokeId, workspaceName: pairingName, vault: bao }) : undefined;
const marketplace = customerMarketplaceConnection(registryOrigin, bao, fetch, managedEnrollment,
  registryBackend && artifactOrigin ? customerPublicationImages(team, registryBackend, artifactOrigin) : undefined, pairing);
const registryRetention = registryBackend ? customerMarketplaceRetention(directory, team, registryBackend, marketplaceCopy.savedLayout) : undefined;
const gatewayUrl = process.env.PLATFOLIO_SPOKE_REGISTRY_ORIGIN;
const gatewayPort = Number(process.env.PLATFOLIO_SPOKE_REGISTRY_PORT ?? spokeRegistryPort);
const listenHost = process.env.HOST ?? '::';
const localGatewayHost = listenHost.includes(':') ? '[::1]' : '127.0.0.1';
const gatewayOrigin = gatewayUrl ? customerRegistryOrigin(gatewayUrl) : undefined;
if (gatewayOrigin && (!registryBackend || gatewayOrigin.origin === registryBackend.origin ||
    !Number.isInteger(gatewayPort) || gatewayPort < 1 || gatewayPort > 65535 || gatewayPort === Number(process.env.PORT ?? 8080))) {
  throw new Error('Configure a separate spoke registry origin and listener for the retained registry backend');
}
const imagePreparation = customerSourceCommands(github, team, upstreamRegistry.pullImage, registryBackend || undefined, gatewayOrigin);
const registryKeys = gatewayOrigin && registryRetention ? customerRegistryKeys(directory, team, registryRetention.status) : undefined;
const registryCommands = customerRegistryCommands(registryKeys, gatewayOrigin);

function registryAlias(origin: URL, retained: string) {
  return origin.host + retained.slice(retained.indexOf('/'));
}

function registryReleaseStatus(status: PrivateRegistryReleaseStatus | undefined): PrivateRegistryReleaseStatus {
  if (status?.state === 'ready' && gatewayOrigin) return {
    ...status, registry: gatewayOrigin.origin, images: status.images.map(({ published, retained }) => ({
      published, retained: registryAlias(gatewayOrigin, retained),
    })),
  };
  return status ?? { state: 'unconfigured' };
}
const marketplaceOperations = customerMarketplaceOperations(team, marketplace, registryRetention?.retain);
const oauth = customerRailwayOAuth({ callback, workspaceId: workspace, ...(client ? { clientId: client } : {}), ...(project ? { projectId: project } : {}) }, bao);
const sourceHosting = railwayStarterHosting(oauth.credential);
const launch = customerLaunchRun(team, join(directory, 'launch.json'), sourceHosting);
const privateProviders = {
  'shared-identity': railwaySharedIdentityHosting(oauth.credential),
  'starter-worker': railwayStarterWorkerHosting(oauth.credential),
} satisfies Record<PrivateLaunchTemplate, ReturnType<typeof railwayStarterWorkerHosting>>;
const privateRuns = new Map<PrivateLaunchTemplate, ReturnType<typeof customerLaunchRun>>();
function privateRun(template: PrivateLaunchTemplate) {
  const existing = privateRuns.get(template);
  if (existing) return existing;
  const initialized = customerLaunchRun(team!, join(directory!, template + '.json'), privateProviders[template]);
  privateRuns.set(template, initialized);
  return initialized;
}
const hosting = privateRailwayExecution(team, async () => {
  if (await bao.status() !== 'ready') throw new Error('Unlock OpenBao before managing a project');
  return oauth.credential();
}, {
  ...customerBuildDeployments(team, registryBackend || undefined, gatewayOrigin, registryKeys || undefined),
  appSecret: (appId, { environment, name, service }) => bao.appSecrets.read({ appId, environment, name }, service),
  upstream: upstreamRegistry,
  async retained(artifact, verify) {
    if (!gatewayOrigin || !registryRetention || !registryKeys) return;
    const copy = await (verify ? registryRetention.recoveryCopy(artifact) : registryRetention.deploymentCopy(artifact));
    if (!copy) return;
    return {
      images: new Map(copy.images.map(({ published, retained }) => [published, registryAlias(gatewayOrigin, retained)])),
      credential: () => registryKeys.deployment(copy.receipt),
    };
  },
  async published({ selection, images }, verify) {
    const ticket = await marketplace.pullGrant(selection);
    const namespace = artifactNamespace(selection.platformId, selection.version);
    if (namespace !== ticket.namespace) throw new Error('Registry grant did not match this release');
    const scoped = artifactImages({ origin: ticket.registry }, namespace, images);
    if (verify) {
      const deadline = AbortSignal.timeout(120_000);
      for (const image of scoped) await verifyCustomerCopy({ origin: ticket.registry, authorization: registryAuthorization(ticket) }, image, deadline);
    }
    return { username: ticket.username, password: ticket.password };
  },
}, undefined, workerKey);
const identityCommands = customerIdentityCommands(team, bao, marketplace, hosting);
const execution = await createKernel({ provider: 'railway', infrastructure: [hosting], requiredServices: ['infra'] });
const deploy = customerDeploymentCommands(team, hosting, (target) => execution.infra.forInstance(target), bao);
const expected = Buffer.from('Bearer ' + workerKey);
const replyError = { error: 'launcher-setup-unavailable', message: 'Check OpenBao and Railway connection, then try again.' };
let changingDomain = false;
async function selectedRelease(runner: ReturnType<typeof customerLaunchRun>, selection: MarketplaceReleaseSelection | undefined) {
  if (!runner.needsRelease()) return;
  if (!selection) return registryOrigin ? null : undefined;
  const template = runner.read().template;
  return (await marketplace.catalog()).find((release) => release.template === template && release.installable &&
    release.version === selection.version && release.revision === selection.revision) ?? null;
}

const server = createServer({ requestTimeout: 10000 }, (request, response) => {
  const reply = (status: number, body: unknown) => {
    response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    response.end(JSON.stringify(body));
  };
  if (request.method === 'GET' && request.url === installationWorkerReadiness) {
    void bao.status().then((state) => reply(state === 'unreachable' ? 503 : 200, { status: state }));
    return;
  }
  if (request.method === 'GET' && request.url === '/status') { reply(200, { status: 'ok' }); return; }
  const auth = Buffer.from(request.headers.authorization ?? '');
  if (request.method !== 'POST' || !['/launch', '/identity'].includes(request.url ?? '') || auth.length !== expected.length || !timingSafeEqual(auth, expected)) {
    reply(404, null);
    return;
  }
  void (async () => {
    let text = '';
    for await (const chunk of request) {
      text += String(chunk);
      if (text.length > 512 * 1024) { reply(400, null); return; }
    }
    const input: unknown = JSON.parse(text);
    if (request.url === '/identity') return identityCommands.direct(input, reply);
    const parsed = CustomerHostingCommandSchema.safeParse(input);
    if (!parsed.success) { reply(400, null); return; }
    const command = parsed.data;
    switch (command.action) {
      case 'github-connection-status': reply(200, await github.status()); return;
      case 'github-build-dispatch': reply(200, await github.builds.dispatch(command.body)); return;
      case 'github-build-observe': reply(200, await github.builds.observe(command.body)); return;
      case 'github-starter-inspect':
      case 'github-starter-publish': {
        const result = command.action === 'github-starter-inspect'
          ? await github.inspectStarter(command.body) : await github.publishStarter(command.body);
        reply(result ? 200 : 409, result ?? null);
        return;
      }
      case 'github-repository-tags':
      case 'github-compose-source':
      case 'github-compose-files':
      case 'github-public-tag':
      case 'github-release-image':
      case 'registry-check-public-image':
      case 'registry-resolve-source-image':
      case 'registry-collect-source-image':
        return imagePreparation(command, reply);
      case 'github-register': reply(200, await github.register(command.body)); return;
      case 'github-disconnect-target': {
        const target = await github.disconnectTarget();
        reply(target ? 200 : 409, target ?? null);
        return;
      }
      case 'github-disconnect': reply(200, await github.disconnect(command.body)); return;
      case 'marketplace-copy-status':
        reply(200, await marketplaceCopy.status(command.body));
        return;
      case 'marketplace-copy-start': {
        const { platformId, version, descriptorDigest } = command.body.release;
        reply(200, await marketplaceCopy.start(command.body, () => marketplace.pullGrant({ platformId, version, descriptorDigest })));
        return;
      }
      case 'registry-release-status':
        reply(200, registryReleaseStatus(await registryRetention?.status(command.body)));
        return;
      case 'registry-verify-build': {
        if (!registryBackend || !gatewayOrigin) { reply(503, null); return; }
        const verified = await verifyBuildImages(team!, registryBackend, gatewayOrigin, command.body).catch(() => undefined);
        reply(verified ? 200 : 409, verified ?? null);
        return;
      }
      case 'registry-status': {
        const mode = retainedUser ? 'existing' : 'included';
        reply(200, await customerRegistryStatus({ mode, ...(gatewayOrigin && registryBackend ? { gateway: gatewayOrigin } : {}),
          upstream: upstreamRegistry, storageHealth: `http://${localGatewayHost}:${gatewayPort}/status` }));
        return;
      }
      case 'registry-upstream-attach': {
        const attached = await upstreamRegistry.attach(command.body).catch(() => undefined);
        reply(attached ? 200 : 422, attached ?? null);
        return;
      }
      case 'registry-release-sync': {
        const { platformId, version, descriptorDigest } = command.body.release;
        const status = await registryRetention?.start(command.body, () => marketplace.pullGrant({ platformId, version, descriptorDigest }));
        reply(200, registryReleaseStatus(status));
        return;
      }
      case 'registry-keys-list':
      case 'registry-key-create':
      case 'registry-key-revoke':
      case 'registry-ci-keys-list':
      case 'registry-ci-key-create':
      case 'registry-ci-key-revoke':
      case 'registry-managed-keys':
      case 'registry-managed-key-issue':
      case 'registry-managed-key-revoke':
        return await registryCommands(command, reply);
      case 'marketplace-status':
      case 'marketplace-enroll':
      case 'marketplace-managed-status':
      case 'marketplace-start-pairing':
      case 'marketplace-disconnect-target':
      case 'marketplace-disconnect':
      case 'marketplace-connect-managed':
      case 'marketplace-catalog':
      case 'marketplace-public-catalog':
      case 'marketplace-platforms':
      case 'marketplace-platform-releases':
      case 'marketplace-purchase-options':
      case 'marketplace-product-browse':
      case 'marketplace-shared-services':
      case 'marketplace-publish-service':
      case 'marketplace-withdraw-service':
      case 'marketplace-prepare-service-message':
      case 'marketplace-send-service-message':
      case 'marketplace-read-service-messages':
      case 'marketplace-acknowledge-service-message':
      case 'marketplace-listing-decision':
      case 'marketplace-submit-release':
      case 'marketplace-product-acquire':
      case 'marketplace-verify-receipt':
      case 'marketplace-verify-install': {
        const result = await marketplaceOperations(command);
        reply(result.status, result.body ?? null);
        return;
      }
      case 'service-binding-provider': return identityCommands.peer(command.body, reply);
      case 'service-binding-consumer': return identityCommands.consume(command.body, reply);
      case 'service-binding-successor': return identityCommands.successor(command.body, reply);
      case 'read-app-access-authority': return identityCommands.appAccess(command.body, reply);
      case 'app-access-grants': return identityCommands.appAccessGrants(command.body, reply);
      case 'service-identity-provider': return identityCommands.setup(command.body, reply);
      case 'template-report': reply(200, privateRun(command.body.template).read()); return;
      case 'redeploy':
      case 'template-redeploy': {
        if (await bao.status() !== 'ready' || !await oauth.hasGrant()) { reply(503, replyError); return; }
        const extra = command.action === 'template-redeploy';
        if (extra ? project : changingDomain) { reply(409, null); return; }
        const runner = extra ? privateRun(command.body.template) : launch;
        const current = runner.read();
        if (current.projectId !== command.body.projectId || current.deploymentId !== command.body.deploymentId ||
            !['ready', 'running'].includes(current.state)) { reply(409, null); return; }
        reply(200, runner.redeploy());
        return;
      }
      case 'template-start':
      case 'template-restore':
      case 'template-remove': {
        if (project || await bao.status() !== 'ready' || !await oauth.hasGrant()) { reply(503, replyError); return; }
        const runner = privateRun(command.body.template);
        if (command.action === 'template-remove') { reply(200, runner.remove(command.body.data)); return; }
        const current = runner.read();
        if (command.action === 'template-restore') {
          if (current.state !== 'kept' || !current.projectId) { reply(400, null); return; }
          reply(200, runner.startWithRelease());
          return;
        }
        const pin = await selectedRelease(runner, command.body.release);
        if (pin === null || (pin && !runner.needsRelease() && runner.read().revision !== pin.revision)) { reply(409, null); return; }
        let bootstrap: string | undefined;
        if (command.body.template === 'shared-identity' && current.state !== 'kept') {
          bootstrap = command.body.bootstrap && bao.openEnvelope(command.body.bootstrap);
          if (!bootstrap || !/^[A-Za-z0-9_-]{32,64}$/.test(bootstrap)) { reply(400, null); return; }
        }
        reply(200, runner.startWithRelease(pin, bootstrap));
        return;
      }
      case 'report': reply(200, await launch.read()); return;
      case 'setup': {
        const openBao = await bao.status();
        const openBaoAutoUnseal = await bao.autoUnseal().catch(() => undefined);
        const access = !command.body?.vaultOnly && openBao === 'ready' ? await oauth.connectionDetails().catch(() => undefined) : undefined;
        const railway = command.body?.vaultOnly ? undefined : openBao === 'ready' ? await oauth.connection() : 'connect';
        const identityPolicyNeedsRecovery = command.body?.identityPolicy && openBao === 'ready' &&
          await bao.identityPolicyNeedsRecovery().catch(() => false);
        reply(200, { openBao, railway: railway === 'revoked' ? 'connect' : railway, workerKey: bao.publicKey, canWipeData: !project,
          ...(railway === 'revoked' ? { railwayDisconnected: true } : {}),
          ...(railway ? { railwayTarget: project ?? workspace } : {}),
          ...(access ? { railwayAccess: access.details } : {}),
          ...(access && 'access' in access ? { railwayTokenAccess: access.access } : {}),
          ...(openBaoAutoUnseal ? { openBaoAutoUnseal } : {}),
          ...(identityPolicyNeedsRecovery ? { identityPolicyNeedsRecovery } : {}) });
        return;
      }
      case 'initialize': reply(200, { recovery: await bao.initialize(command.body.publicKey) }); return;
      case 'unlock': await bao.unlock(command.body.recovery, command.body.migrate); reply(200, null); return;
      case 'vault-recovery': {
        await bao.recover(command.body.action, command.body.encryptedHandoff);
        reply(200, { verified: command.body.action === 'initialize' ? Boolean(bao.recoveryFile()) : await bao.status() === 'ready' });
        return;
      }
      case 'vault-recovery-file': {
        const encryptedRecovery = bao.recoveryFile();
        reply(encryptedRecovery ? 200 : 404, encryptedRecovery ? { encryptedRecovery } : null);
        return;
      }
      case 'authorize':
        if (await bao.status() !== 'ready') { reply(503, replyError); return; }
        reply(200, { authorizationUrl: await oauth.begin() }); return;
      case 'callback':
        reply(200, await oauth.complete(command.body));
        return;
      case 'railway-workspace-token': {
        if (await bao.status() !== 'ready') { reply(503, replyError); return; }
        const result = await oauth.setWorkspaceToken(team, command.body);
        reply(200, result);
        return;
      }
      case 'railway-disconnect-target': {
        const target = await oauth.disconnectTarget();
        reply(target ? 200 : 409, target ?? null);
        return;
      }
      case 'railway-disconnect':
        reply(200, await oauth.disconnect(command.body.revision, command.body.resource, command.body.planId));
        return;
      case 'brand-read': {
        const current = await launch.read();
        if (current.projectId !== command.body.projectId || current.deploymentId !== command.body.deploymentId || !current.origin ||
            !['running', 'ready', 'failed'].includes(current.state)) { reply(200, { outcome: 'conflict' }); return; }
        const value = await sourceHosting.publicLabel(current.origin);
        const latest = await launch.read();
        if (latest.deploymentId !== command.body.deploymentId || latest.origin !== current.origin ||
            !['running', 'ready', 'failed'].includes(latest.state)) { reply(200, { outcome: 'conflict' }); return; }
        reply(200, { outcome: 'read', configuration: { value, state: latest.state === 'running' ? 'deploying' : latest.state } });
        return;
      }
      case 'brand-apply': {
        const input = StarterBrandChangeSchema.safeParse({ value: command.body.value });
        if (!input.success) { reply(400, null); return; }
        if (await bao.status() !== 'ready' || !await oauth.hasGrant()) { reply(503, replyError); return; }
        const current = await launch.read();
        if (changingDomain || current.state !== 'ready' || !current.origin || !current.projectId || !current.deploymentId ||
            current.projectId !== command.body.projectId || current.deploymentId !== command.body.deploymentId) {
          reply(200, { outcome: 'conflict' });
          return;
        }
        launch.changeBrand(input.data.value);
        reply(200, { outcome: 'requested' });
        return;
      }
      case 'domains-list':
      case 'domain-attach':
      case 'domain-detach': {
        const current = await launch.read();
        if (current.state !== 'ready' || !current.projectId || !current.deploymentId || current.projectId !== command.body.projectId ||
            current.deploymentId !== command.body.deploymentId) { reply(200, { outcome: 'conflict' }); return; }
        const action = command.action === 'domains-list' ? 'list' : command.action === 'domain-attach' ? 'attach' : 'detach';
        if (changingDomain) { reply(200, { outcome: 'conflict' }); return; }
        if (action !== 'list') changingDomain = true;
        try {
          if (await bao.status() !== 'ready') { reply(503, replyError); return; }
          const result = await sourceHosting.domains(current.projectId, current.deploymentId, action, command.action === 'domains-list' ? undefined : command.body.hostname);
          reply(200, result);
        } finally { if (action !== 'list') changingDomain = false; }
        return;
      }
      case 'start':
      case 'remove':
        if (await bao.status() !== 'ready' || !await oauth.hasGrant()) { reply(503, replyError); return; }
        if (changingDomain) { reply(409, null); return; }
        if (command.action === 'start') {
          const pin = await selectedRelease(launch, command.body?.release);
          if (pin === null || (launch.needsRelease() && !await marketplace.canLaunchStarter()) ||
              (pin && !launch.needsRelease() && launch.read().revision !== pin.revision)) {
            reply(409, null);
            return;
          }
          reply(200, launch.startWithRelease(pin));
        }
        else if (command.body.data === 'keep' || !project) reply(200, await launch.remove(command.body.data));
        else reply(400, null);
        return;
      case 'hosting-staging-release': {
        const { target, plan, previous, bindingVariables, recovery, readOnly } = command.body;
        try { reply(200, await hosting.switchStagingRelease(target, plan, previous, bindingVariables, recovery, readOnly)); }
        catch (error) {
          if (!(error instanceof MarketplaceRecoveryBlocked || error instanceof ReleaseSwitchBlocked)) throw error;
          reply(409, { code: error.code });
        }
        return;
      }
      case 'hosting-rollback-images':
      case 'hosting-stage-build':
      case 'hosting-promote-build':
      case 'hosting-promote-release': {
        try { reply(200, await runPrivateImageChange(hosting, command)); }
        catch (error) {
          if (!(error instanceof ReleaseSwitchBlocked || error instanceof MarketplaceRecoveryBlocked)) throw error;
          reply(409, { code: error.code });
        }
        return;
      }
      case 'hosting-app-backups':
        try { reply(200, await hosting.backups(command.body)); }
        catch (error) {
          if (!(error instanceof MarketplaceRecoveryBlocked)) throw error;
          reply(409, { code: error.code });
        }
        return;
      case 'hosting-recovery-inventory': {
        const { target, plan, pin, verifyImages, probe } = command.body;
        try {
          const inventory = await hosting.readRecoveryInventory(target, plan, pin, async (artifact) => {
            if (!gatewayOrigin) return;
            const local = await (verifyImages ? registryRetention?.recoveryCopy(artifact) : registryRetention?.deploymentCopy(artifact));
            return local && new Map(local.images.map(({ published, retained }) => [published, registryAlias(gatewayOrigin, retained)]));
          }, probe);
          reply(200, inventory);
        } catch (error) {
          if (!(error instanceof MarketplaceRecoveryBlocked)) throw error;
          reply(409, { code: error.code });
        }
        return;
      }
      case 'hosting-recovery-apply':
        try {
          reply(200, await hosting.restoreRecovery(command.body, async (artifact) => Boolean(await registryRetention?.recoveryCopy(artifact))));
        } catch (error) {
          if (!(error instanceof MarketplaceRecoveryBlocked || error instanceof ReleaseSwitchBlocked)) throw error;
          reply(409, { code: error.code });
        }
        return;
      case 'hosting-redeploy-reviewed':
        reply(200, await hosting.redeployReviewed(command.body));
        return;
      case 'hosting-retained-lifecycle':
      case 'hosting-environment-removal':
        try {
          reply(200, await hosting.retainedLifecycle(command.body));
        } catch (error) {
          if (!(error instanceof MarketplaceRecoveryBlocked)) throw error;
          reply(409, { code: error.code });
        }
        return;
      case 'hosting-volume-check':
        reply(200, await hosting.verifyVolumes(command.body)); return;
      case 'hosting-volume-choices': {
        const choices = await hosting.listVolumes(command.body).catch(() => undefined);
        reply(choices ? 200 : 503, choices ?? null);
        return;
      }
      case 'hosting-apply':
      case 'hosting-observe':
      case 'hosting-app-domains':
      case 'hosting-remove':
      case 'hosting-redeploy':
      case 'hosting-secret-presence':
      case 'hosting-draft-secret-presence':
      case 'hosting-draft-secret-save':
      case 'hosting-secret-place': {
        const outcome = await deploy(command);
        reply(outcome.status, outcome.body);
        return;
      }
      default: reply(404, null);
    }
  })().catch((error: unknown) => reply(503, request.url === '/identity'
    ? { message: error instanceof SharedIdentityWorkerError ? error.message : 'The identity operation could not read or write OpenBao or Keycloak.' }
    : replyError));
});

// Railway private networking can be IPv6-only on existing environments.
server.listen(Number(process.env.PORT ?? 8080), listenHost, () => console.log('Customer installation worker ready'));
if (registryKeys && gatewayOrigin && registryBackend) {
  createRegistryGateway({
    origin: gatewayOrigin.origin,
    backend: registryBackend.origin,
    ...(registryBackend.authorization ? { backendAuthorization: registryBackend.authorization } : {}),
  }, registryKeys.authorize).listen(gatewayPort, listenHost, () => console.log('Spoke OCI gateway ready'));
}
