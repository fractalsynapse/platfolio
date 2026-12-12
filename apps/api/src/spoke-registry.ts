import { portablePublicationInstaller } from '../../../packages/contracts/src/marketplace-publication.ts';
import { createHash } from 'node:crypto';
import { paginateById } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { customerLaunch, type BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { marketplaceRetainedNamespace, marketplaceRetainedUpstreamRepository } from '../../../scripts/customer-marketplace-copy.ts';
import { ManagedRegistryCredentialSchema, ManagedRegistryKeyInputSchema, ManagedRegistryKeySchema, RegistryUpstreamAttachSchema,
  RegistryUpstreamSchema, registryTeamNamespace }
  from '../../../packages/contracts/src/spoke-registry-key.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import type { setupOperations } from './setup-operations.ts';

type Registry = components['schemas']['Registry'];
export function registryStorageState(registry: Registry | undefined): NonNullable<components['schemas']['Setup']['registry']> {
  if (!registry || registry.status === 'failed' || registry.status === 'degraded') return 'failed';
  return registry.origin ? 'ready' : 'unconfigured';
}

export function bindSpokeRegistry(contract: ProductContract, context: KernelContext, config: BootConfig, request: typeof fetch,
  operations: ReturnType<typeof setupOperations>) {
  const customer = config.role === 'private' ? config.customerLaunch : undefined;
  if (!customer) return;
  const worker = customerLaunch(customer, request);
  const membership = async (teamId: unknown, personId: string) => {
    if (teamId !== worker.teamId) return;
    const member = await context.store.getTeamMember(worker.teamId, personId);
    return member.ok ? member.value : undefined;
  };
  const status = async () => {
    const result = await worker.call('registry-status');
    return result.ok ? result.body as Registry : undefined;
  };
  const getRegistry = bindOperatorReader(contract, context, 'getRegistry', async (personId, { path }) => {
    if (!await membership(path.teamId, personId)) return { status: 404 };
    const registry = await status();
    return registry ? { status: 200, body: registry }
      : { status: 503, reason: 'The private registry status is unavailable. Check the workspace worker and retry.' };
  });
  const provision = bindProtectedOperation(contract, context, 'provisionIncludedRegistry', async ({ operator, path, headers }) => {
    const member = await membership(path.teamId, operator.person.id);
    if (!member) return { status: 404 };
    if (member.role !== 'owner') return { status: 403 };
    return operations.submit(operator.person.id, 'provision_registry', headers.get('Idempotency-Key')!, ['included', worker.teamId], async () => {
      const observed = await status();
      if (!observed) return 'uncertain';
      return observed.mode === 'included' && registryStorageState(observed) === 'ready' ? 'succeeded' : 'failed';
    });
  });
  const attach = bindProtectedOperation(contract, context, 'attachExistingRegistry', async ({ operator, path, headers, body }) => {
    const member = await membership(path.teamId, operator.person.id);
    if (!member) return { status: 404 };
    if (member.role !== 'owner' || operator.claims.issuer !== config.issuer) return { status: 403 };
    const parsed = RegistryUpstreamAttachSchema.safeParse(body);
    if (!parsed.success) return { status: 422, reason: 'Enter an HTTPS registry origin, repository, and exact image digest.' };
    const input = parsed.data;
    return operations.submit(operator.person.id, 'attach_registry', headers.get('Idempotency-Key')!, input, async () => {
      const result = await worker.call('registry-upstream-attach', input);
      if (!result.ok) return result.status === undefined ? 'uncertain' : 'failed';
      const observed = RegistryUpstreamSchema.safeParse(result.body);
      return observed.success && observed.data.origin === input.origin && observed.data.repository === input.repository &&
        observed.data.digest === input.digest ? 'succeeded' : 'uncertain';
    });
  });
  const listKeys = bindOperatorReader(contract, context, 'listRegistryKeys', async (personId, { path, query }) => {
    const member = await membership(path.teamId, personId);
    if (!member) return { status: 404 };
    if (member.role !== 'owner') return { status: 403 };
    const keys = await worker.call('registry-managed-keys');
    const parsed = keys.ok && ManagedRegistryKeySchema.array().parse(keys.body);
    if (!parsed) return { status: 503, reason: 'The spoke registry cannot list keys right now.' };
    return { status: 200, body: paginateById(parsed, typeof query.limit === 'number' ? query.limit : 30,
      typeof query.cursor === 'string' ? query.cursor : undefined, [worker.teamId, personId, 'registry-keys']) };
  });
  const issue = bindProtectedOperation(contract, context, 'issueRegistryKey', async ({ operator, path, body, headers }) => {
    const member = await membership(path.teamId, operator.person.id);
    if (!member) return { status: 404 };
    if (member.role !== 'owner') return { status: 403 };
    const parsed = ManagedRegistryKeyInputSchema.safeParse(body);
    if (!parsed.success || Date.parse(parsed.data.expiresAt) <= Date.now()) {
      return { status: 422, reason: 'Use a valid image repository and a future expiry date.' };
    }
    const intent = parsed.data;
    const namespace = registryTeamNamespace(worker.teamId) + '/';
    const retained = ['releases/', 'upstream/'].some((prefix) => intent.repository.startsWith(namespace + prefix));
    if (retained && intent.access !== 'pull') return { status: 422, reason: 'Retained releases permit pull access.' };
    const candidates = retained ? (await context.store.listSpokeAcquisitions(worker.teamId))
      .filter(({ acquisition: { release }, receipt }) => receipt.pin.kind === 'release' &&
        (portablePublicationInstaller(release.installer)
          ? release.images.some((image) => intent.repository === namespace + marketplaceRetainedUpstreamRepository(release, image))
          : intent.repository.startsWith(namespace + marketplaceRetainedNamespace(release) + '/')))
      .map(({ acquisition }) => acquisition) : [undefined];
    if (!candidates.length) return { status: 404 };
    const requestDigest = createHash('sha256').update(JSON.stringify([operator.person.id, headers.get('Idempotency-Key')])).digest('hex');
    for (const receipt of candidates) {
      const saved = await worker.call('registry-managed-key-issue', { intent, requestDigest, ...(receipt ? { receipt } : {}) });
      if (saved.ok) return { status: 200, body: ManagedRegistryCredentialSchema.parse(saved.body) };
      if (saved.status === 409) return { status: 409, reason: 'The request was already used or the registry is unavailable. Check your key list.' };
      if (saved.status !== 422) return { status: 503 };
      // Several releases can reference the same upstream digest. Another receipt may have a verified local copy.
    }
    return { status: 422, reason: 'Choose a private build repository or a verified retained image.' };
  });
  const revoke = bindProtectedOperation(contract, context, 'revokeRegistryKey', async ({ operator, path }) => {
    const member = await membership(path.teamId, operator.person.id);
    if (!member) return { status: 404 };
    if (member.role !== 'owner') return { status: 403 };
    if (!ManagedRegistryKeySchema.shape.id.safeParse(path.registryKeyId).success) return { status: 404 };
    const result = await worker.call('registry-managed-key-revoke', { id: path.registryKeyId });
    if (result.ok) return { status: 204 };
    return result.status === 404 ? { status: 404 } : { status: 503 };
  });
  return { readers: [getRegistry, listKeys], routes: [provision, attach, issue, revoke], status };
}
