import { validateRequestBody, validateResponse } from '@platfolio/api-contract';
import { readBoundedBody } from '@platfolio/api-contract/avatars';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { customerLaunch } from '@platfolio/control-plane';
import { identityProviderTarget } from '@platfolio/deployments/identity-provider-target';
import type { KernelContext } from '@platfolio/kernel';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';

export function identityProviderReadiness(contract: ProductContract, context: KernelContext, worker: ReturnType<typeof customerLaunch>) {
  return async (scope: Parameters<typeof identityProviderTarget>[1], deploymentId: string) => {
    const selected = await identityProviderTarget(context.store, scope);
    if (!('target' in selected) || selected.target.deploymentId !== deploymentId) return false;
    const reply = await worker.call('service-identity-provider', {
      action: 'read', ...selected.target, controlPlaneIssuer: context.identity.config.issuer,
    });
    return reply.ok && validateResponse(contract.api, 'getIdentityProviderSetup', 200, reply.body).ok &&
      (reply.body as components['schemas']['IdentityProviderSetup']).state === 'ready';
  };
}

export function bindIdentityProviderSetup(contract: ProductContract, context: KernelContext, installationId: string, worker: ReturnType<typeof customerLaunch>) {
  const { store } = context;
  const controlPlaneIssuer = context.identity.config.issuer;
  const read = 'getIdentityProviderSetup';
  const configure = 'configureIdentityProvider';
  const address = (personId: string, path: Record<string, unknown>) => ({ installationId, personId,
    teamId: String(path.teamId), appId: String(path.appId), environment: String(path.environment) });
  type Address = ReturnType<typeof address>;
  type SetupBody = components['schemas']['IdentityProviderSetupWrite'];
  async function resolve(scope: Address) {
    if (scope.teamId !== worker.teamId) return { status: 404 } as const;
    const member = await store.getTeamMember(scope.teamId, scope.personId);
    if (!member.ok) return { status: 404 } as const;
    if (member.value.role !== 'owner') return { status: 403 } as const;
    return identityProviderTarget(store, scope);
  }
  const unavailable = { status: 503, reason: 'Check that the workspace can reach Keycloak and Vault, then retry.' } as const;
  const conflict = { status: 409, reason: 'The provider deployment or request changed. Reopen Shared Identity setup and try again.' } as const;
  function present(operation: string, result: Awaited<ReturnType<typeof worker.call>>) {
    if (result.ok && validateResponse(contract.api, operation, 200, result.body).ok) return { status: 200, body: result.body as object } as const;
    if (result.status === 422) return { status: 422, reason: 'Check the application realm, its mail settings, and the credential authorized for this deployment.' } as const;
    return result.status === 409 ? conflict : unavailable;
  }
  const reader = bindOperatorReader(contract, context, read, async (id, { path }, operator) => {
    if (operator?.claims.clientId !== 'platfolio-web') return { status: 403 };
    const selected = await resolve(address(id, path));
    if (selected.status !== 200) return selected;
    if (!('target' in selected)) return { status: 200, body: { state: selected.state } };
    const command = { action: 'read', ...selected.target, controlPlaneIssuer };
    const managed = selected.bootstrapUser
      ? await worker.call('service-identity-provisioning', { ...command, bootstrapUser: selected.bootstrapUser })
      : undefined;
    const checked = managed?.ok || managed && managed.status !== 400 && managed.status !== 404
      ? managed : await worker.call('service-identity-provider', command);
    return checked.ok ? present(read, checked) : unavailable;
  });
  return [
    { ...reader, method: reader.operation.method },
    bindProtectedOperation(contract, context, configure, async ({ operator, path, body, headers }) => {
      const scope = address(operator.person.id, path);
      const input = body as SetupBody;
      return await store.withAppDeploymentExecution(scope.appId, async () => {
        const selected = await resolve(scope);
        if (selected.status !== 200) return selected;
        if (!('target' in selected) || selected.target.deploymentId !== input.deploymentId) return conflict;
        const command = { ...selected.target, controlPlaneIssuer, realm: input.realm, requestKey: headers.get('Idempotency-Key')! };
        if (input.provision) {
          if (!selected.bootstrapUser) return conflict;
          return present(configure, await worker.call('service-identity-provisioning', { ...command, action: 'provision',
            bootstrapUser: selected.bootstrapUser, ...(selected.branded ? { branded: true } : {}),
            ...(input.smtpHandoff ? { smtpHandoff: input.smtpHandoff } : {}) }));
        }
        if (!input.encryptedHandoff) return conflict;
        return present(configure, await worker.call('service-identity-provider', { ...command, action: 'configure', encryptedHandoff: input.encryptedHandoff }));
      }) ?? conflict;
    }, async (request) => {
      const bytes = await readBoundedBody(request.body, 12_288);
      if (!bytes) return null;
      const body: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      return validateRequestBody(contract.api, configure, body).ok ? body : null;
    }),
  ];
}
