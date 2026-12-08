import { isDeepStrictEqual } from 'node:util';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { customerLaunch } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { AppAccessWorkerReadSchema } from '../../../packages/contracts/src/app-access-authority.ts';
import { bindingHostingTarget } from '../../../packages/deployments/src/service-binding-target.ts';
import { bindOperatorReader } from './operator-reader.ts';

export function bindAppAccess(contract: ProductContract, context: KernelContext, installationId: string,
  worker: ReturnType<typeof customerLaunch>) {
  const { store, identity } = context;
  return bindOperatorReader(contract, context, 'getAppAccess', async (personId, { path }) => {
    const scope = { installationId, teamId: String(path.teamId), appId: String(path.appId), environment: String(path.environment) };
    if (scope.teamId !== worker.teamId) return { status: 404 };
    const owner = await store.getTeamMember(scope.teamId, personId);
    if (!owner.ok) return { status: 404 };
    const app = await store.findAppDraft(scope.teamId, { id: scope.appId });
    if (!app || app.kind === 'shared_service' ||
        !(await store.listAppEnvironments(scope.teamId, scope.appId)).some(({ name }) => name === scope.environment)) return { status: 404 };
    if (owner.value.role !== 'owner') return { status: 403 };
    const unconfigured = { mode: 'closed', roles: [], scope, enrollment: 'unconfigured' } as const;
    if (scope.environment !== 'production' && scope.environment !== 'staging') return { status: 200, body: unconfigured };
    const environment = scope.environment;
    async function bound() {
      const [selection, requests] = await Promise.all([bindingHostingTarget(store, { ...scope, personId }),
        store.serviceRequests.list({ ...scope, direction: 'outgoing' })]);
      const active = requests.filter((row) => row.placement === 'placed');
      const [row] = active;
      const approval = row?.decision;
      if (!selection || active.length !== 1 || !row || row.consumerWork?.bind?.state !== 'succeeded' ||
          row.consumerWork.revoke || row.bindingCallback !== selection.callback || approval?.choice !== 'approve' || !approval.providerApiOrigin ||
          row.successorCutover && row.successorCutover.state !== 'succeeded') return;
      const { callback, target, deploymentId, revision } = selection;
      return { id: row.id, requestId: row.requestId, approvalId: approval.messageId, providerApiOrigin: approval.providerApiOrigin,
        callback, target, deploymentId, revision };
    }
    const selection = await bound();
    if (!selection) return { status: 200, body: unconfigured };
    const reply = await worker.call('read-app-access-authority', { target: selection.target, callback: selection.callback, environment,
      requestId: selection.requestId, approvalId: selection.approvalId, providerApiOrigin: selection.providerApiOrigin,
      operationKey: 'app-access-' + selection.id, installationId, controlPlaneIssuer: identity.config.issuer });
    const observed = reply.ok ? AppAccessWorkerReadSchema.safeParse(reply.body).data : undefined;
    if (!observed || !isDeepStrictEqual(await bound(), selection)) {
      return { status: 503, reason: 'Platfolio could not verify app access on the active deployment. Check Dependencies and try again.' };
    }
    const member = await store.getTeamMember(scope.teamId, personId);
    if (!member.ok || member.value.role !== 'owner') return { status: 404 };
    const { mode, roles, enrollment, defaultRole } = observed.state === 'observed' ? observed.policy :
      { mode: 'closed', roles: [], enrollment: 'unsupported', defaultRole: undefined } as const;
    const body: components['schemas']['AppAccess'] = { scope, mode, roles: [...roles], enrollment,
      ...(defaultRole === undefined ? {} : { defaultRole }), identityBindingId: selection.id,
      issuer: observed.issuer, callback: selection.callback,
      evidence: [{
        source: 'application', freshness: 'current', observedAt: new Date().toISOString(),
        result: enrollment === 'verified' ? 'verified' : 'unknown',
        reference: observed.state === 'unsupported' ? 'App access authority unavailable' : 'App access authority observed',
      }],
    };
    return { status: 200, body };
  });
}
