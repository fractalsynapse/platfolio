import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { CustomerHostingCommandSchema } from '@platfolio/contracts';
import { customerLaunch, privateSetupIdentity, type BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { bindProtectedOperation } from './protected-operation.ts';
import type { Operator } from './operator.ts';
import { setupDigest, type setupOperations } from './setup-operations.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { validateResponse } from '@platfolio/api-contract';
import { registryStorageState, type bindSpokeRegistry } from './spoke-registry.ts';

type VaultStatus = components['schemas']['VaultStatus'];
type Setup = components['schemas']['Setup'];
type MarketplaceConnection = components['schemas']['MarketplaceConnection'];

export function bindPrivateSetup(contract: ProductContract, context: KernelContext, config: BootConfig, siteOrigin: string,
  apiOrigin: string, request: typeof fetch, operations: ReturnType<typeof setupOperations>,
  registry?: NonNullable<ReturnType<typeof bindSpokeRegistry>>['status']) {
  const customer = config.customerLaunch;
  const owner = customer?.ownerSubject;
  const clientSecret = config.privateSetupKey;
  if (!customer || !owner || !clientSecret) return;
  const identity = privateSetupIdentity({ issuer: config.issuer, ownerSubject: owner, clientSecret }, request);
  const worker = customerLaunch(customer, request);
  const localOwner = async (operator: Operator) => {
    if (operator.claims.issuer !== config.issuer || operator.claims.subject !== owner) return false;
    const member = await context.store.getTeamMember(customer.teamId, operator.person.id);
    return member.ok && member.value.role === 'owner';
  };

  async function vault(actorId?: string, showWorkerKey = Boolean(actorId)): Promise<VaultStatus> {
    const result = await worker.call('setup', { vaultOnly: true });
    const value = result.ok ? result.body as { openBao?: string; openBaoAutoUnseal?: string; workerKey?: string } | null : undefined;
    const observed = value?.openBao;
    const state = observed === 'uninitialized' || observed === 'sealed' || observed === 'ready' ? observed : 'degraded';
    const initialized = actorId ? await context.store.latestSetupOperation(actorId, 'initialize_vault') : undefined;
    const autoUnseal = value?.openBaoAutoUnseal === 'configured';
    const reference = value?.openBaoAutoUnseal === 'migration-required' ? 'seal-migration' :
      state === 'degraded' ? observed === 'setup-required' ? 'vault-worker-access' : 'vault-unavailable' : undefined;
    const waiting = reference === 'vault-unavailable' || state === 'sealed' && autoUnseal;
    const workerPublicKey = !waiting && showWorkerKey && value?.workerKey;
    return { state, autoUnseal, ...(workerPublicKey ? { workerPublicKey } : {}),
      ...(reference ? { evidence: { source: 'worker', freshness: 'current', result: 'pending', reference } } : {}),
      ...(initialized && !waiting ? { recovery: { rel: 'download', href: new URL(contract.base + '/setup/vault/recovery/' + initialized.id, apiOrigin).href } } : {}) };
  }
  const teamId = customer.teamId;
  const marketplaceHref = new URL(contract.base + '/teams/' + encodeURIComponent(teamId) + '/marketplace-connection', apiOrigin).href;
  async function marketplace(): Promise<MarketplaceConnection> {
    const result = await worker.call('marketplace-managed-status');
    if (!result.ok || !validateResponse(contract.api, 'getMarketplaceConnection', 200, result.body).ok) return { state: 'failed' };
    return result.body as MarketplaceConnection;
  }

  async function readiness(actorId: string) {
    const status = await identity.status();
    const [storage, choice] = await Promise.all([vault(), context.store.readSetupPreference(actorId)]);
    const [connection, registryStatus] = storage.state === 'ready' ? await Promise.all([marketplace(), registry?.()]) : [];
    const revoked = connection?.state === 'revoked';
    let market: Setup['marketplace'] = connection?.state === 'revoked' ? 'unconnected' : connection?.state ?? 'unconnected';
    if (!revoked && choice?.marketplace && market === 'unconnected') {
      const latest = await context.store.latestSetupOperation(actorId, 'enroll_marketplace', true);
      if (latest?.state === 'applying' && Date.parse(latest.expiresAt) > Date.now()) market = 'connecting';
      else if (latest && latest.state !== 'succeeded') market = 'failed';
    }
    const chosen = revoked || market === 'connected' || choice?.marketplace === false;
    const currentStep = status.temporaryPasswordActive ? 'change_password' : !status.smtpConfigured ? 'verify_mail'
      : storage.state !== 'ready' ? 'prepare_vault' : chosen ? 'ready' : 'connect_services';
    const setup: Setup = { required: currentStep === 'change_password' || currentStep === 'verify_mail', currentStep,
      marketplace: market, vault: storage.state, mail: status.smtpConfigured ? 'ready' : 'unconfigured',
      ...(storage.state === 'ready' ? { registry: registryStorageState(registryStatus) } : {}),
      next: currentStep === 'connect_services' || currentStep === 'ready' ? { rel: 'marketplace-connection', href: marketplaceHref }
        : { rel: 'setup', href: new URL('/dashboard/setup', siteOrigin).href } };
    return { setup, registryMode: registryStatus?.mode ?? 'included' };
  }
  const setup = bindProtectedOperation(contract, context, 'getSetup', async ({ operator }) => {
    if (!await localOwner(operator)) return { status: 403 };
    return { status: 200, body: (await readiness(operator.person.id)).setup };
  });
  const choice = bindProtectedOperation(contract, context, 'setSetupChoice', async ({ operator, headers, body }) => {
    if (!await localOwner(operator)) return { status: 403 };
    const actorId = operator.person.id;
    const selected = body as components['schemas']['SetupChoice'];
    if (selected.registryConnectionId) {
      return { status: 422, reason: 'Choose a registry connection after completing workspace setup.' };
    }
    const current = await readiness(actorId);
    if (current.setup.required || current.setup.vault !== 'ready') return { status: 409, reason: 'Finish mail and secret storage setup first.' };
    if (selected.registry !== current.registryMode) return { status: 422, reason: 'Refresh setup and use the registry configured in this workspace.' };
    if (!await context.store.saveSetupPreference(actorId, setupDigest(headers.get('Idempotency-Key')!), selected)) {
      return { status: 409, reason: 'This request key was used for a different setup choice.' };
    }
    return { status: 200, body: (await readiness(actorId)).setup };
  });
  const getConnection = bindOperatorReader(contract, context, 'getMarketplaceConnection', async (personId, { path }) => {
    if (path.teamId !== teamId || !(await context.store.getTeamMember(teamId, personId)).ok) return { status: 404 };
    return { status: 200, body: await marketplace() };
  });
  const enroll = bindProtectedOperation(contract, context, 'enrollMarketplace', async ({ operator, path, body, headers }) => {
    if (path.teamId !== teamId || operator.claims.issuer !== config.issuer) return { status: 404 };
    const member = await context.store.getTeamMember(teamId, operator.person.id);
    if (!member.ok) return { status: 404 };
    if (member.value.role !== 'owner') return { status: 403 };
    if (!await identity.admitted() || (await vault()).state !== 'ready') return { status: 409, reason: 'Finish mail and secret storage setup first.' };
    const enrollment = body as components['schemas']['MarketplaceEnrollment'];
    const target = await marketplace();
    if (!target.hubTeamId || target.hubTeamId !== enrollment.hubTeamId) return { status: 422, reason: 'Choose the hub team that launched this workspace.' };
    if (target.state === 'revoked' && !enrollment.enrollmentIntentId) return { status: 409, reason: 'This grant was revoked. A new authorization from the hub team is required.' };
    const key = headers.get('Idempotency-Key')!;
    const command = { hubTeamId: enrollment.hubTeamId, requestKey: key,
      ...(enrollment.enrollmentIntentId ? { enrollmentIntentId: enrollment.enrollmentIntentId } : {}) };
    if (!CustomerHostingCommandSchema.safeParse({ action: 'marketplace-connect-managed', body: command }).success) {
      return { status: 422, reason: 'Open a fresh marketplace authorization on the hub.' };
    }
    return operations.submit(operator.person.id, 'enroll_marketplace', key, enrollment, async () => {
      const result = await worker.call('marketplace-connect-managed', command);
      if (!result.ok) return result.status === undefined ? 'uncertain' : 'failed';
      return result.body === 'enrolled' ? 'succeeded' : result.body === 'refused' ? 'failed' : 'uncertain';
    });
  });
  const pairing = bindProtectedOperation(contract, context, 'startMarketplacePairing', async ({ operator, path }) => {
    if (path.teamId !== teamId || !await localOwner(operator)) return { status: 404 };
    const workerResponse = await worker.call('marketplace-start-pairing');
    if (workerResponse.status === 409) return { status: 409, reason: 'Prepare Vault and verify the marketplace configuration.' };
    if (!workerResponse.ok || !validateResponse(contract.api, 'startMarketplacePairing', 201, workerResponse.body).ok) return { status: 503 };
    return { status: 201, body: workerResponse.body as components['schemas']['BrowserFlow'] };
  });
  const readVault = bindProtectedOperation(contract, context, 'getVault', async ({ operator }) => {
    if (operator.claims.issuer !== config.issuer) return { status: 403 };
    const member = await context.store.getTeamMember(teamId, operator.person.id);
    const ownsVault = member.ok && member.value.role === 'owner';
    return { status: 200, body: await vault(ownsVault && operator.claims.subject === owner ? operator.person.id : undefined, ownsVault) };
  });
  const recover = bindProtectedOperation(contract, context, 'runVaultRecovery', async ({ operator, body, headers }) => {
    if (!await localOwner(operator)) return { status: 403 };
    if (!await identity.admitted()) return { status: 409, reason: 'Verify the mail relay before preparing secret storage' };
    const envelope = body as components['schemas']['VaultRecovery'];
    if (!CustomerHostingCommandSchema.safeParse({ action: 'vault-recovery', body: envelope }).success) return { status: 400 };
    const action = envelope.action === 'initialize' ? 'initialize_vault' : envelope.action === 'unlock' ? 'unlock_vault' : 'migrate_vault_seal';
    return operations.submit(operator.person.id, action, headers.get('Idempotency-Key')!, envelope.encryptedHandoff, async () => {
      const result = await worker.call('vault-recovery', envelope);
      if (!result.ok) return result.status === undefined ? 'uncertain' : 'failed';
      return (result.body as { verified?: unknown } | null)?.verified === true ? 'succeeded' : 'uncertain';
    });
  });
  const download = bindProtectedOperation(contract, context, 'downloadVaultRecovery', async ({ operator, path }) => {
    if (!await localOwner(operator)) return { status: 403 };
    const operation = await context.store.readSetupOperation(String(path.operationId), operator.person.id);
    if (operation?.action !== 'initialize_vault') return { status: 404 };
    if (operation.state !== 'succeeded') return { status: 409, reason: 'Complete vault initialization before downloading the recovery file' };
    const result = await worker.call('vault-recovery-file');
    const artifact = result.ok ? (result.body as { encryptedRecovery?: unknown } | null)?.encryptedRecovery : undefined;
    if (typeof artifact !== 'string' || !/^[a-zA-Z0-9+/=]{512}$/.test(artifact)) return { status: 503 };
    return { status: 200, body: { encryptedRecovery: artifact } };
  });
  return { routes: [setup, choice, enroll, pairing, readVault, recover, download], readers: [getConnection],
    admitted: identity.admitted, invalidate: identity.invalidate, readMarketplace: marketplace };
}
