import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { serviceDrafts } from '@platfolio/deployments/service-drafts';
import type { KernelContext } from '@platfolio/kernel';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';

export function bindServiceDrafts(contract: ProductContract, context: KernelContext, installationId: string) {
  const drafts = serviceDrafts(context.store.serviceDrafts);
  const address = (personId: string, path: Record<string, unknown>) => ({ installationId, personId,
    teamId: String(path.teamId), appId: String(path.appId), environment: String(path.environment) });
  return {
    reader: bindOperatorReader(contract, context, 'listProvidedServices', (personId, { path, query }) =>
      drafts.list(address(personId, path), Number(query.limit ?? 30), typeof query.cursor === 'string' ? query.cursor : undefined)),
    route: bindProtectedOperation(contract, context, 'draftService', ({ operator, path, body, headers }) =>
      drafts.save(address(operator.person.id, path), body as components['schemas']['ServiceWrite'], headers.get('Idempotency-Key')!)),
  };
}
