import { createHash } from 'node:crypto';
import { validateRequestBody, validateResponse } from '@platfolio/api-contract';
import { readBoundedBody } from '@platfolio/api-contract/avatars';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { customerLaunch } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { incomingServiceRequestId, ServiceBindingPeerIntentSchema, ServiceBindingPeerResultSchema,
  verifyServiceBindingPeer } from '../../../packages/contracts/src/service-binding-peer.ts';
import { productProblem } from './product-problem.ts';
import { declaredParameters, operationPath, validateParameters, type Groups } from './public-operations.ts';

export function bindServiceBindingPeer(contract: ProductContract, { store, identity }: KernelContext, installationId: string, apiOrigin: string,
  worker: ReturnType<typeof customerLaunch>) {
  const local = new URL(apiOrigin).hostname === '127.0.0.1';
  const name = 'reconcileServiceBindingPeer';
  const operation = contract.operations.get(name)!;
  if (operation.method !== 'POST' || operation.installation !== 'spoke' || !operation.security.includes('ServiceBindingPeer')) {
    throw new Error('The binding ingress requires a dedicated spoke worker proof.');
  }
  const parameters = declaredParameters(contract.api, operation).filter(({ in: where }) => where !== 'header');
  return {
    method: operation.method,
    path: operationPath(contract.base, operation),
    async request(request: Request, raw: Groups) {
      const proof = /^Bearer ([A-Za-z0-9_-]{86})$/.exec(request.headers.get('Authorization') ?? '')?.[1];
      if (!proof) return productProblem(401);
      const operationKey = request.headers.get('Idempotency-Key');
      const path = validateParameters(contract.api, parameters, raw);
      if (!path.valid || !operationKey || !/^[\x21-\x7e]{16,160}$/.test(operationKey)) return productProblem(400);
      const requestId = String(path.input.path.requestId);
      let body: unknown;
      try {
        const bytes = await readBoundedBody(request.body, 4096);
        body = bytes && JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      } catch { return productProblem(400); }
      const parsed = ServiceBindingPeerIntentSchema.safeParse(body);
      if (!parsed.success || !validateRequestBody(contract.api, name, body).ok) return productProblem(400);
      const intent = parsed.data;
      if (!local && !intent.callback.startsWith('https://')) return productProblem(400);
      const id = incomingServiceRequestId(installationId, intent.consumerInstallationId, requestId);
      const lookup = { installationId, id };
      try {
        const found = await store.serviceRequests.get(lookup);
        if (!found?.bindingAccess || !verifyServiceBindingPeer({ origin: apiOrigin, requestId, operationKey, intent }, proof, found.bindingAccess.publicKey)) {
          return productProblem(401);
        }
        return await store.withAppDeploymentExecution(found.scope.appId, async () => {
          const record = await store.serviceRequests.get(lookup);
          if (!record || record.direction !== 'incoming' || record.scope.teamId !== worker.teamId || !record.peerKey ||
              record.decision?.choice !== 'approve' || record.decision.messageId !== intent.approvalId || !record.receipt ||
              record.bindingAccess?.callback !== intent.callback || record.bindingAccess.publicKey !== found.bindingAccess!.publicKey) return productProblem(404);
          const { scope, consumer, decision } = record;
          const service = await store.serviceDrafts.publishedService(installationId, record.serviceId);
          if (!service || service.appId !== scope.appId || service.teamId !== scope.teamId || service.environment !== scope.environment ||
              service.input.availability !== 'connect_running' || service.input.version !== record.contractVersion ||
              !['identity', 'oidc'].includes(service.input.capability)) return productProblem(404);
          if ((scope.environment !== 'production' && scope.environment !== 'staging') ||
              (consumer.environment !== 'production' && consumer.environment !== 'staging')) return productProblem(409);
          if (intent.action !== 'revoke') {
            const applied = await store.latestAppDeployment(scope);
            if (service.retirement || record.placement === 'revoking' || record.placement === 'revoked' || !applied?.observed?.length ||
                applied.action === 'remove' || applied.action === 'stop_keep_data' ||
                applied.id !== decision.providerDeployment?.id || applied.revision !== decision.providerDeployment.revision ||
                await store.hasAppRemovalFence(scope.appId, scope.environment)) {
              return productProblem(409);
            }
          }
          const keyDigest = createHash('sha256').update(operationKey).digest('hex');
          const action = intent.action;
          if (action !== 'check' && (record.placementKeys?.[action] && record.placementKeys[action] !== keyDigest ||
              record.placementKeys?.[action === 'place' ? 'revoke' : 'place'] === keyDigest)) return productProblem(409);
          if (intent.action === 'revoke' && record.placement === 'revoked') return Response.json({ state: 'revoked' }, { headers: { 'Cache-Control': 'no-store' } });
          if (action !== 'check' && !await store.serviceRequests.update(lookup, undefined, (current) => ({
            ...current, placement: action === 'place' ? current.placement ?? 'placing' : 'revoking',
            placementKeys: { ...current.placementKeys, [action]: keyDigest },
          }))) return productProblem(409);
          const reply = await worker.call('service-binding-provider', {
            action: intent.action, teamId: scope.teamId, bindingId: id, requestId, approvalId: intent.approvalId,
            approvedAt: decision.at, providerAppId: scope.appId, providerEnvironment: scope.environment,
            consumerEnvironment: consumer.environment, callback: intent.callback, controlPlaneIssuer: identity.config.issuer,
            recipient: record.peerKey,
          });
          if (!reply.ok) return productProblem(reply.status === 409 ? 409 : 503);
          const result = ServiceBindingPeerResultSchema.safeParse(reply.body).data;
          if (!result || (Boolean(result.credentialEnvelope) !== (intent.action === 'place' && result.state === 'placed')) ||
              !validateResponse(contract.api, name, 200, result).ok) return productProblem(503);
          if (intent.action === 'place' && result.state === 'placed' || intent.action === 'revoke' && result.state === 'revoked') {
            const placement = result.state;
            if (!await store.serviceRequests.update(lookup, undefined, (current) => ({ ...current, placement }))) return productProblem(503);
          }
          if (intent.action === 'place' && result.state === 'unconfigured' && record.placement === undefined &&
              !await store.serviceRequests.update(lookup, undefined, ({ placement: _, ...current }) => current)) return productProblem(503);
          return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
        }) ?? productProblem(409);
      } catch { return productProblem(503); }
    },
  };
}
