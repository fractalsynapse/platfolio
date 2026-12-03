import {
  IssuedPrivateRegistryKeySchema, IssuedSpokeCiRegistryKeySchema, MarketplaceCopyStatusSchema, MarketplaceInstallInputSchema,
  PrivateRegistryKeyInputSchema, PrivateRegistryKeySchema, PrivateRegistryReleaseStatusSchema,
  SpokeCiRegistryKeyInputSchema, SpokeCiRegistryKeySchema,
  VerifiedMarketplaceInstallSchema, matchesMarketplaceRelease, newId, type Instance, type Store,
} from '@platfolio/contracts';
import type { ExtensionDescriptor } from '@platfolio/kernel';
import type { scoped as scopedRoute } from './capabilities.ts';
import type { customerLaunch } from './customer-launch.ts';
import { badRequest, notFound, send } from './respond.ts';

const operation = 'preparePrivateMarketplaceInstall';
const unavailable = () => send(operation, 503, {
  error: 'marketplace-install-unavailable',
  message: 'Check the marketplace connection and whether the selected Git commit and images are accessible, then retry.',
});
const conflict = (message: string) => send(operation, 409, { error: 'conflict', message });

async function installedBundle(store: Pick<Store, 'getInstance' | 'getMarketplaceInstall'>, teamId: string, id: string) {
  const found = await store.getInstance(id);
  if (!found.ok || found.value.teamId !== teamId) return;
  const install = await store.getMarketplaceInstall(teamId, found.value.name);
  if (install?.instance.id === id && install.receipt.release.bundle) return install;
}

export function privateMarketplaceInstall(scoped: typeof scopedRoute, customer: ReturnType<typeof customerLaunch> | undefined): ExtensionDescriptor {
  const copy = (method: 'GET' | 'POST', registry = false) => {
    const start = method === 'POST';
    const id = registry ? (start ? 'syncPrivateRegistryRelease' : 'getPrivateRegistryRelease')
      : (start ? 'keepPrivateMarketplaceCopy' : 'getPrivateMarketplaceCopy');
    const path = registry ? 'registry-release' : 'marketplace-copy';
    return scoped(method, '/api/v1/instances/{instanceId}/' + path, id, 'marketplace.manage',
      async ({ context: { store }, teamId, personId }, _request, params) => {
        const absent = () => notFound('OCI release for this app', '');
        if (!customer || customer.teamId !== teamId) return absent();
        const install = await installedBundle(store, teamId, params.instanceId ?? '');
        if (!install) return absent();
        const command = registry ? (start ? 'registry-release-sync' : 'registry-release-status')
          : (start ? 'marketplace-copy-start' : 'marketplace-copy-status');
        const result = await customer.call(command, install.receipt);
        // Older workers reject the status command before dispatch.
        if (registry && !result.ok && result.status === 400 && !start) {
          return send(id, 200, { state: 'unconfigured' });
        }
        const schema = registry ? PrivateRegistryReleaseStatusSchema : MarketplaceCopyStatusSchema;
        const status = result.ok && schema.safeParse(result.body);
        if (!status || !status.success) return send(id, 503, registry ? { error: 'registry-sync-unavailable',
          message: 'Check the spoke worker and registry connection, then retry.' } : { error: 'copy-unavailable',
          message: 'The private worker could not check the copy. Check Secret storage and the marketplace connection, then retry.' });
        if (start && status.data.state === 'unconfigured') return send(id, 409, {
          error: 'registry-not-configured',
          message: 'Configure the spoke’s OCI registry before syncing this release.',
        });
        if (start) await store.appendAudit({ actorKind: 'user', actorRef: personId,
          action: registry ? 'marketplace.registry.sync' : 'marketplace.copy.request',
          target: install.instance.id, detail: { teamId } });
        return send(id, start ? 202 : 200, status.data);
      }, true);
  };
  const keys = (method: 'GET' | 'POST' | 'DELETE') => {
    const id = method === 'GET' ? 'listPrivateRegistryKeys' : method === 'POST' ? 'createPrivateRegistryKey' : 'revokePrivateRegistryKey';
    const path = '/api/v1/instances/{instanceId}/registry-keys' + (method === 'DELETE' ? '/{keyId}' : '');
    return scoped(method, path, id, 'marketplace.manage', async ({ context: { store }, teamId, personId }, request, params) => {
      const absent = () => notFound('registry key or OCI release', '');
      if (!customer || customer.teamId !== teamId) return absent();
      const install = await installedBundle(store, teamId, params.instanceId ?? '');
      if (!install) return absent();
      const receipt = install.receipt;
      let input;
      const keyId = params.keyId ?? '';
      if (method === 'POST') {
        const parsed = PrivateRegistryKeyInputSchema.safeParse(request.body);
        if (request.bodyError || !parsed.success) return badRequest('Enter a name for this pull key.');
        input = parsed.data;
      }
      if (method === 'DELETE' && !PrivateRegistryKeySchema.shape.id.safeParse(keyId).success) return absent();
      const result = input ? await customer.call('registry-key-create', { receipt, input })
        : method === 'DELETE' ? await customer.call('registry-key-revoke', { receipt, keyId })
          : await customer.call('registry-keys-list', receipt);
      if (!result.ok && (result.status === 400 || result.status === 409)) return send(id, 409, {
        error: 'registry-keys-unavailable', message: 'Configure the spoke OCI gateway and sync the release before creating a pull key.',
      });
      if (!result.ok && method === 'DELETE' && result.status === 404) return absent();
      const failure = () => send(id, 503, {
        error: 'registry-keys-unavailable', message: 'Check the spoke worker, then retry the registry operation.',
      });
      if (!result.ok) return failure();
      if (method === 'DELETE') {
        if (result.body !== true) return failure();
        await store.appendAudit({ actorKind: 'user', actorRef: personId, action: 'marketplace.registry.key.revoke',
          target: install.instance.id, detail: { teamId, registryEntryId: keyId } });
        return send(id, 204, undefined);
      }
      const key = (method === 'POST' ? IssuedPrivateRegistryKeySchema : PrivateRegistryKeySchema.array()).safeParse(result.body);
      if (!key.success) return failure();
      if (method === 'POST' && !Array.isArray(key.data)) {
        await store.appendAudit({ actorKind: 'user', actorRef: personId, action: 'marketplace.registry.key.create',
          target: install.instance.id, detail: { teamId, registryEntryId: key.data.id } });
      }
      return { ...send(id, method === 'POST' ? 201 : 200, key.data), headers: { 'cache-control': 'no-store' } };
    }, true);
  };
  const ciKeys = (method: 'GET' | 'POST' | 'DELETE') => {
    const id = method === 'GET' ? 'listSpokeCiRegistryKeys' : method === 'POST' ? 'createSpokeCiRegistryKey' : 'revokeSpokeCiRegistryKey';
    const path = '/api/v1/teams/{teamId}/registry-ci-keys' + (method === 'DELETE' ? '/{keyId}' : '');
    return scoped(method, path, id, 'marketplace.manage', async ({ context: { store }, teamId, personId }, request, params) => {
      const absent = () => notFound('private CI registry key', '');
      if (!customer || customer.teamId !== teamId) return absent();
      const keyId = params.keyId ?? '';
      let result;
      if (method === 'POST') {
        const input = SpokeCiRegistryKeyInputSchema.safeParse(request.body);
        if (request.bodyError || !input.success) return badRequest('Enter a key name and a lowercase image repository name.');
        result = await customer.call('registry-ci-key-create', input.data);
      } else if (method === 'DELETE') {
        if (!SpokeCiRegistryKeySchema.shape.id.safeParse(keyId).success) return absent();
        result = await customer.call('registry-ci-key-revoke', { keyId });
      } else result = await customer.call('registry-ci-keys-list');

      const unavailable = (status: 409 | 503, message: string) => send(id, status, { error: 'registry-ci-keys-unavailable', message });
      if (!result.ok) {
        if (result.status === 404) return absent();
        if (result.status === 400 || result.status === 409) return unavailable(409, 'Configure the spoke OCI registry and update the private worker.');
        return unavailable(503, 'Check the private worker, then retry the registry operation.');
      }
      const audit = (action: 'create' | 'revoke', registryEntryId: string) => store.appendAudit({
        actorKind: 'user', actorRef: personId, action: 'registry.ci.key.' + action,
        target: teamId, detail: { teamId, registryEntryId },
      });
      if (method === 'DELETE' && result.body === true) {
        await audit('revoke', keyId);
        return send(id, 204, undefined);
      }
      if (method === 'POST') {
        const key = IssuedSpokeCiRegistryKeySchema.safeParse(result.body);
        if (key.success) {
          await audit('create', key.data.id);
          return { ...send(id, 201, key.data), headers: { 'cache-control': 'no-store' } };
        }
      }
      if (method === 'GET') {
        const keys = SpokeCiRegistryKeySchema.array().safeParse(result.body);
        if (keys.success) return { ...send(id, 200, keys.data), headers: { 'cache-control': 'no-store' } };
      }
      return unavailable(503, 'The private worker returned an unexpected response. Check the worker and try again.');
    }, true);
  };
  return {
    id: 'private-marketplace-install',
    requires: ['store', 'identity', 'scm'],
    routes: [copy('GET'), copy('POST'), copy('GET', true), copy('POST', true), keys('GET'), keys('POST'), keys('DELETE'),
      ciKeys('GET'), ciKeys('POST'), ciKeys('DELETE'),
      scoped('POST', '/api/v1/teams/{teamId}/marketplace/installs', operation, 'marketplace.manage',
      async ({ context, teamId, personId }, request) => {
        if (!customer || customer.teamId !== teamId) return notFound('private marketplace', '');
        const input = MarketplaceInstallInputSchema.safeParse(request.body);
        if (request.bodyError || !input.success) return badRequest('Choose an instance name and an exact published release.');
        const { name, release, sourceRepository } = input.data;
        const { store, scm } = context;

        async function retained() {
          const existing = await store.getMarketplaceInstall(teamId, name);
          if (!existing) return undefined;
          const { instance, receipt } = existing;
          const retainedRepo = receipt.variant === 'starter-template' ? instance.templateRef?.repo : undefined;
          if (!matchesMarketplaceRelease(receipt.release, release) || retainedRepo !== sourceRepository) {
            return conflict('This name already has a different install. Use a new name to install a different release.');
          }
          return send(operation, 200, { instance, receiptId: receipt.id, release, variant: receipt.variant });
        }

        try {
          const existing = await retained();
          if (existing) return existing;
          const target = { id: newId('inst'), teamId, name, provider: 'railway' } as const;
          const response = await customer.call('marketplace-verify-install', { target, release });
          if (!response.ok && response.status === 409 && response.detail &&
              typeof response.detail === 'object' && 'error' in response.detail && response.detail.error === 'maintenance-required') {
            return send(operation, 409, { error: 'maintenance-required', message: 'Buy or renew maintenance on the hub to install this release.' });
          }
          if (!response.ok) return response.status === 409
            ? conflict('Connect the marketplace and select an available release with its exact published digest.')
            : unavailable();

          const verified = VerifiedMarketplaceInstallSchema.parse(response.body);
          const { receipt, plan } = verified;
          const { source, bundle } = receipt.release;
          const starter = receipt.variant === 'starter-template';
          if (!matchesMarketplaceRelease(receipt.release, release) || starter === Boolean(plan) || Boolean(source) === Boolean(bundle) ||
              (plan && (plan.instanceId !== target.id || plan.teamId !== teamId || plan.provider !== target.provider))) {
            return unavailable();
          }
          if (starter) {
            if (!source || !sourceRepository || sourceRepository.toLowerCase() === source.repo.toLowerCase()) {
              return badRequest('Import the selected starter commit into your own repository and supply that repository.');
            }
            try {
              await scm.readFile({ repo: sourceRepository, ref: source.revision, path: 'compose.yaml' });
            } catch {
              return badRequest('Give this installation read access to your repository and import the exact acquired commit before retrying.');
            }
          } else if (sourceRepository !== undefined) {
            return badRequest('Omit the source repository when installing a shared service or hosted application.');
          }

          const now = new Date().toISOString();
          const instance: Instance = {
            ...target, template: release.platformId, state: 'pending', createdAt: now, updatedAt: now,
            ...(source ? { templateRef: { repo: sourceRepository ?? source.repo, commitSha: source.revision } } : {}),
            ...(plan ? { desiredPlanHash: plan.planHash } : {}),
          };
          const recorded = await store.recordMarketplaceInstall(instance, verified);
          if (!recorded.ok) return recorded.code === 'conflict'
            ? await retained() ?? conflict('This name already belongs to an instance. Choose a new name.')
            : unavailable();
          await store.appendAudit({ actorKind: 'user', actorRef: personId, action: 'marketplace.install.prepare',
            target: instance.id, detail: { teamId } });
          return send(operation, 200, { instance: recorded.value, receiptId: receipt.id, release, variant: receipt.variant });
        } catch {
          return unavailable();
        }
      })],
  };
}
