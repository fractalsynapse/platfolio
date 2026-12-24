import type { ProductContract } from '@platfolio/api-contract/product';
import { validateResponse } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import { serviceDrafts } from '@platfolio/deployments/service-drafts';
import { servicePublications, type RemoteServiceDirectory } from '@platfolio/deployments/service-publications';
import { serviceRetirements } from '@platfolio/deployments/service-retirements';
import type { customerLaunch } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { bindRecordTool } from './record-tool.ts';
import { bindSpokeServiceRequests } from './spoke-service-requests.ts';
import { bindServiceBindingPeer } from './service-binding-peer.ts';
import { bindServiceBindingChanges } from './service-binding-changes.ts';
import { bindIdentityProviderSetup } from './service-identity-provider.ts';

export function bindServiceDrafts(contract: ProductContract, context: KernelContext, installationId: string, siteOrigin: string, apiOrigin: string, crossSpoke: boolean,
  installed?: { worker: ReturnType<typeof customerLaunch>; teamId: string; workspaceName: string }) {
  const drafts = serviceDrafts(context.store.serviceDrafts);
  const enabled = Boolean(installed) || crossSpoke;
  const remote: RemoteServiceDirectory | undefined = crossSpoke && installed ? {
    teamId: installed.teamId,
    async read(query) {
      const reply = await installed.worker.call('marketplace-shared-services', query);
      if (reply.status === 400 || reply.status === 404) return { status: reply.status };
      if (!reply.ok || !validateResponse(contract.api, 'discoverSpokeSharedServices', 200, reply.body).ok) return { status: 503 };
      return { status: 200, body: reply.body as components['schemas']['ServiceContractPage'] };
    },
    async target() {
      const reply = await installed.worker.call('marketplace-managed-status');
      if (!reply.ok || !validateResponse(contract.api, 'getMarketplaceConnection', 200, reply.body).ok) return;
      const { state, hubTeamId } = reply.body as components['schemas']['MarketplaceConnection'];
      if (state === 'connected' && hubTeamId && (await this.read({ limit: 1 })).status === 200) return hubTeamId;
    },
    async publish(hubTeamId, requestKey, advertisement) {
      const reply = await installed.worker.call('marketplace-publish-service', { hubTeamId, requestKey, advertisement });
      if (reply.ok && validateResponse(contract.api, 'receiveSharedService', 200, reply.body).ok) return reply.body;
    },
  } : undefined;
  const publication = enabled ? servicePublications(context.store, installationId, siteOrigin, Date.now, remote) : undefined;
  const retirement = enabled ? serviceRetirements(context.store, installationId, siteOrigin, crossSpoke && installed ? (async (teamId, serviceId, requestKey) => {
    if (teamId !== installed.teamId) return false;
    const reply = await installed.worker.call('marketplace-withdraw-service', { serviceId, requestKey });
    if (!reply.ok || !validateResponse(contract.api, 'withdrawSharedService', 200, reply.body).ok) return false;
    const result = reply.body as components['schemas']['ServiceContract'];
    return result.id === serviceId && result.publicationState === 'retired';
  }) : undefined) : undefined;
  const address = (personId: string, path: Record<string, unknown>) => ({ installationId, personId,
    teamId: String(path.teamId), appId: String(path.appId), environment: String(path.environment) });
  return {
    retirement,
    requests: enabled && installed ? bindSpokeServiceRequests(contract, context, installationId, siteOrigin, apiOrigin, installed, crossSpoke) : undefined,
    peer: crossSpoke && installed ? bindServiceBindingPeer(contract, context, installationId, apiOrigin, installed.worker) : undefined,
    placement: crossSpoke && retirement && publication && installed ? bindServiceBindingChanges(contract, context, installationId, siteOrigin, installed.worker, retirement,
      async (personId, serviceId) => {
        const service = await publication.read(personId, serviceId);
        return service.status === 200 ? service.body.name : undefined;
      }) : undefined,
    providerSetup: enabled && installed ? bindIdentityProviderSetup(contract, context, installationId, installed.worker) : [],
    reader: bindOperatorReader(contract, context, 'listProvidedServices', (personId, { path, query }) =>
      drafts.list(address(personId, path), Number(query.limit ?? 30), typeof query.cursor === 'string' ? query.cursor : undefined)),
    route: bindProtectedOperation(contract, context, 'draftService', ({ operator, path, body, headers }) =>
      drafts.save(address(operator.person.id, path), body as components['schemas']['ServiceWrite'], headers.get('Idempotency-Key')!)),
    publication: publication && {
      ...publication,
      readers: [bindOperatorReader(contract, context, 'discoverServices', (personId, { query }) => publication.discover(personId, query)),
        bindOperatorReader(contract, context, 'getService', (personId, { path }) => publication.read(personId, String(path.serviceId)))],
      route: bindProtectedOperation(contract, context, 'planServicePublication', ({ operator, path, body, headers }) =>
        publication.plan(address(operator.person.id, path), body as components['schemas']['ServicePublish'], headers.get('Idempotency-Key')!)),
      tool: bindRecordTool(contract, 'planServicePublication', (args, personId) =>
        publication.plan(address(personId, args), args.input as components['schemas']['ServicePublish'], String(args.requestKey)), 'preview'),
    },
  };
}
