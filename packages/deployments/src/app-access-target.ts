import { isDeepStrictEqual } from 'node:util';
import type { Store } from '@platfolio/contracts';
import type { AppAccessWorkerCommand, ProvisionedAppAccessWorker } from '../../contracts/src/customer-hosting-commands.ts';
import { bindingHostingTarget, provisionedAppAccessTarget } from './service-binding-target.ts';

export type AppAccessPlacement = { deploymentId: string; revision: number; id: string; command: AppAccessWorkerCommand | ProvisionedAppAccessWorker };

type AppAccessStore = Pick<Store, 'getTeamMember' | 'listAppEnvironments' | 'serviceRequests'> & Parameters<typeof bindingHostingTarget>[0];

export function appAccessTarget(store: AppAccessStore, installationId: string, localTeamId: string, controlPlaneIssuer: string) {
  return async function authorize(personId: string, path: Record<string, unknown>) {
    const scope = { installationId, teamId: String(path.teamId), appId: String(path.appId), environment: String(path.environment) };
    if (scope.teamId !== localTeamId) return { status: 404 } as const;
    const owner = await store.getTeamMember(scope.teamId, personId);
    if (!owner.ok) return { status: 404 } as const;
    const app = await store.findAppDraft(scope.teamId, { id: scope.appId });
    if (!app || app.kind === 'shared_service' ||
        !(await store.listAppEnvironments(scope.teamId, scope.appId)).some(({ name }) => name === scope.environment)) return { status: 404 } as const;
    if (owner.value.role !== 'owner') return { status: 403 } as const;
    const environment = scope.environment;
    async function bound(): Promise<AppAccessPlacement | undefined> {
      if (environment !== 'production' && environment !== 'staging') return;
      const provisioned = await provisionedAppAccessTarget(store, { ...scope, personId });
      if (provisioned) {
        const { deploymentId, revision, target, callback, dependencyId, requiredInputs, hostingDeploymentId } = provisioned;
        return { deploymentId, revision, id: dependencyId, command: { target, callback, environment, controlPlaneIssuer,
          dependencyId, requiredInputs, hostingDeploymentId } };
      }
      const [selection, requests] = await Promise.all([bindingHostingTarget(store, { ...scope, personId }),
        store.serviceRequests.list({ ...scope, direction: 'outgoing' })]);
      const active = requests.filter((row) => row.placement === 'placed' && row.consumerWork?.bind?.state === 'succeeded' &&
        row.bindingCallback === selection?.callback && row.decision?.providerApiOrigin);
      const [row] = active;
      const approval = row?.decision;
      if (!selection || active.length !== 1 || !row || row.consumerWork?.bind?.state !== 'succeeded' ||
          row.consumerWork.revoke || row.bindingCallback !== selection.callback || approval?.choice !== 'approve' || !approval.providerApiOrigin ||
          row.successorCutover && row.successorCutover.state !== 'succeeded') return;
      const { callback, target, deploymentId, revision } = selection;
      return { deploymentId, revision, id: row.id, command: { target, requestId: row.requestId, approvalId: approval.messageId,
        providerApiOrigin: approval.providerApiOrigin, callback, environment, operationKey: 'app-access-' + row.id,
        installationId, controlPlaneIssuer } };
    }
    const placement = await bound();
    const current = async () => {
      const member = await store.getTeamMember(scope.teamId, personId);
      return member.ok && member.value.role === 'owner' && isDeepStrictEqual(await bound(), placement);
    };
    return { scope, placement, current, label: app.displayName };
  };
}
