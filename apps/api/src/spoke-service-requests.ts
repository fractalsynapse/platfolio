import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { customerLaunch } from '@platfolio/control-plane';
import { serviceRequests } from '@platfolio/deployments/service-requests';
import type { KernelContext } from '@platfolio/kernel';
import { PreparedServiceRelaySchema, ReceivedServiceRelayPageSchema, ServiceRelayReceiptSchema } from '../../../packages/contracts/src/service-relay-crypto.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';

export function bindSpokeServiceRequests(contract: ProductContract, context: KernelContext, installationId: string, siteOrigin: string, apiOrigin: string,
  { teamId, workspaceName, worker }: { teamId: string; workspaceName: string; worker: ReturnType<typeof customerLaunch> }) {
  const service = serviceRequests(context.store, installationId, teamId, siteOrigin, apiOrigin, workspaceName, {
    async prepare(input) {
      const reply = await worker.call('marketplace-prepare-service-message', input);
      if (reply.ok) {
        const prepared = PreparedServiceRelaySchema.safeParse(reply.body).data;
        if (prepared) return { status: 200, prepared };
      }
      return { status: reply.status === 404 ? 404 : 503 };
    },
    async send(message) {
      const reply = await worker.call('marketplace-send-service-message', message);
      if (reply.ok) {
        const receipt = ServiceRelayReceiptSchema.safeParse(reply.body).data;
        if (receipt) return { status: 200, receipt };
      }
      return { status: reply.status === 422 ? 422 : 503 };
    },
    async read(cursor) {
      const reply = await worker.call('marketplace-read-service-messages', { limit: 30, ...(cursor ? { cursor } : {}) });
      if (reply.ok) return ReceivedServiceRelayPageSchema.safeParse(reply.body).data;
    },
    async acknowledge(id) { await worker.call('marketplace-acknowledge-service-message', { id }); },
  });
  const address = (personId: string, path: Record<string, unknown>) => ({ installationId, personId,
    teamId: String(path.teamId), appId: String(path.appId), environment: String(path.environment) });
  const poll = () => { void service.tick().catch(() => context.logger.warn('Could not reconcile service requests. Will retry.')); };
  const timer = setInterval(poll, 5_000);
  timer.unref();
  return {
    readers: [
      bindOperatorReader(contract, context, 'listBindings', (personId, { path, query }) =>
        service.listBindings(address(personId, path), Number(query.limit ?? 30), typeof query.cursor === 'string' ? query.cursor : undefined)),
      bindOperatorReader(contract, context, 'listServiceRequests', (personId, { path, query }) =>
        service.listRequests(address(personId, path), String(path.serviceId), Number(query.limit ?? 30), typeof query.cursor === 'string' ? query.cursor : undefined)),
    ],
    routes: [
      bindProtectedOperation(contract, context, 'requestBinding', ({ operator, path, body, headers }) =>
        service.request(address(operator.person.id, path), body as components['schemas']['BindingRequest'], headers.get('Idempotency-Key')!)),
      bindProtectedOperation(contract, context, 'decideBindingRequest', ({ operator, path, body }) =>
        service.decide(address(operator.person.id, path), String(path.serviceId), String(path.requestId), body as components['schemas']['BindingDecision'])),
    ],
    async close() { clearInterval(timer); await service.close(); },
  };
}
