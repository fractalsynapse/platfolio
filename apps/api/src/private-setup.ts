import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { CustomerHostingCommandSchema } from '@platfolio/contracts';
import { customerLaunch, privateSetupIdentity, type BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { bindProtectedOperation } from './protected-operation.ts';
import type { Operator } from './operator.ts';
import type { setupOperations } from './setup-operations.ts';

type VaultStatus = components['schemas']['VaultStatus'];
type Setup = components['schemas']['Setup'];

export function bindPrivateSetup(contract: ProductContract, context: KernelContext, config: BootConfig, siteOrigin: string,
  apiOrigin: string, request: typeof fetch, operations: ReturnType<typeof setupOperations>) {
  const customer = config.role === 'private' ? config.customerLaunch : undefined;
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

  async function vault(actorId?: string): Promise<VaultStatus> {
    const result = await worker.call('setup', { vaultOnly: true });
    const value = result.ok ? result.body as { openBao?: string; openBaoAutoUnseal?: string; workerKey?: string } | null : undefined;
    const observed = value?.openBao;
    const state = observed === 'uninitialized' || observed === 'sealed' || observed === 'ready' ? observed : 'degraded';
    const initialized = actorId ? await context.store.latestSetupOperation(actorId, 'initialize_vault') : undefined;
    const workerPublicKey = actorId && value?.workerKey;
    return { state, autoUnseal: value?.openBaoAutoUnseal === 'configured', ...(workerPublicKey ? { workerPublicKey } : {}),
      ...(value?.openBaoAutoUnseal === 'migration-required' ? { evidence: { source: 'worker', freshness: 'current', result: 'pending', reference: 'seal-migration' } } : {}),
      ...(initialized ? { recovery: { rel: 'download', href: new URL(contract.base + '/setup/vault/recovery/' + initialized.id, apiOrigin).href } } : {}) };
  }
  async function marketplace(): Promise<Setup['marketplace']> {
    const result = await worker.call('marketplace-status');
    if (!result.ok) return 'failed';
    const status = (result.body as { state?: string } | null)?.state;
    if (status === 'connected') return 'connected';
    if (status === 'unconfigured' || status === 'openbao-required' || status === 'disconnected') return 'unconnected';
    return 'failed';
  }

  const setup = bindProtectedOperation(contract, context, 'getSetup', async ({ operator }) => {
    if (!await localOwner(operator)) return { status: 403 };
    const status = await identity.status();
    const storage = await vault();
    const market = storage.state === 'ready' ? await marketplace() : 'unconnected';
    const currentStep = status.temporaryPasswordActive ? 'change_password' : !status.smtpConfigured ? 'verify_mail'
      : storage.state !== 'ready' ? 'prepare_vault' : 'connect_services';
    const body: Setup = { required: currentStep === 'change_password' || currentStep === 'verify_mail', currentStep,
      marketplace: market, vault: storage.state, mail: status.smtpConfigured ? 'ready' : 'unconfigured',
      next: { rel: 'setup', href: new URL('/dashboard/setup', siteOrigin).href } };
    return { status: 200, body };
  });
  const readVault = bindProtectedOperation(contract, context, 'getVault', async ({ operator }) => {
    if (operator.claims.issuer !== config.issuer) return { status: 403 };
    return { status: 200, body: await vault(await localOwner(operator) ? operator.person.id : undefined) };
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
  return { routes: [setup, readVault, recover, download], admitted: identity.admitted, invalidate: identity.invalidate };
}
