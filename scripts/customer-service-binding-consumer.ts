import { isDeepStrictEqual } from 'node:util';
import type { IdentityHostingTarget, ServiceBindingConsumerCommand } from '../packages/contracts/src/customer-hosting-commands.ts';
import type { customerMarketplaceConnection } from './customer-marketplace-connection.ts';
import type { customerOpenBao } from './customer-openbao.ts';
import { customerBindingScope, customerBindingTransport, type BindingCheckpoint } from './customer-binding-transport.ts';

type Deliver = (target: IdentityHostingTarget, environment: string, callback: string,
  values?: Readonly<Record<string, string>> | 'check' | 'verify') => Promise<string>;

export function customerServiceBindingConsumer(team: string, marketplace: ReturnType<typeof customerMarketplaceConnection>,
  vault: ReturnType<typeof customerOpenBao>['identity'], deliver: Deliver, request?: typeof fetch) {
  const busy = new Set<string>();
  const network = customerBindingTransport(marketplace, request);

  return async (input: ServiceBindingConsumerCommand) => {
    const { action, target, environment, callback, requestId, installationId, providerApiOrigin } = input;
    if (target.teamId !== team || !providerApiOrigin.startsWith('https://') ||
        action === 'place' && new URL(callback).protocol !== 'https:') return { status: 404 } as const;
    // The journal follows the binding across app releases. Each worker call still verifies its exact reviewed image.
    const scope = customerBindingScope(input);
    const slot = requestId + '/' + environment;
    if (busy.has(slot)) return { status: 409 } as const;
    busy.add(slot);
    try {
      const saved = await vault.read<BindingCheckpoint>('state', requestId, environment);
      const previous = saved.grant;
      if (previous && previous.scope !== scope || action === 'place' && (previous?.state === 'revoking' || previous?.state === 'revoked')) return { status: 409 } as const;
      if (action === 'revoke' && previous?.state === 'revoked') {
        if (previous.placement?.operationKey !== input.operationKey) return { status: 409 } as const;
        return { status: 200, body: { state: 'revoked' as const, deploymentId: previous.placement.deploymentId } } as const;
      }
      const auth = action === 'revoke' ? undefined : await network.credentials(installationId);
      const privateKey = action === 'revoke' ? await marketplace.serviceBindingRevocationKey(installationId) : auth?.privateKey;
      if (!privateKey) return { status: 409 } as const;
      if (action === 'place' && previous?.state === 'placed') {
        if (previous.placement?.operationKey !== input.operationKey) return { status: 409 } as const;
        const deploymentId = await deliver(target, environment, callback, 'verify');
        if (deploymentId !== previous.placement.deploymentId) return { status: 409 } as const;
        const { grant } = await vault.read<{ OIDC_ISSUER?: string }>('clients', requestId, environment);
        if (!previous.clientId || !grant?.OIDC_ISSUER) return { status: 503 } as const;
        await network.verifyApp(callback, grant.OIDC_ISSUER, previous.clientId);
        return { status: 200, body: { state: 'placed' as const, clientId: previous.clientId, deploymentId } } as const;
      }
      if (action !== 'revoke') await deliver(target, environment, callback, 'check');
      const phase = action === 'place' ? 'placing' : 'revoking';
      const start = action !== 'check' && previous?.state !== phase;
      if (start) await vault.write('state', requestId, environment, { scope, state: phase }, saved.version);
      const { status, output } = await network.send(input, action, privateKey);
      if (!output) return { status: status === 409 ? 409 : 503 } as const;
      const version = saved.version + Number(start);
      if (action === 'check') return { status: 200, body: { state: output.state } } as const;
      if (action === 'revoke') {
        if (output.state !== 'revoked') return { status: 503 } as const;
        const deploymentId = await deliver(target, environment, callback);
        await vault.deleteClient(requestId, environment);
        if ((await vault.read('clients', requestId, environment)).grant) return { status: 503 } as const;
        await vault.write('state', requestId, environment, { scope, state: 'revoked', placement: { operationKey: input.operationKey, deploymentId } }, version);
        return { status: 200, body: { state: 'revoked' as const, deploymentId } } as const;
      }
      if (output.state !== 'placed' || !output.credentialEnvelope || !output.clientId) {
        return { status: 200, body: { state: output.state } } as const;
      }
      const credential = auth && await network.open(input, output, auth);
      if (!credential) return { status: 409 } as const;
      const stored = await vault.read('clients', requestId, environment);
      if (stored.grant && !isDeepStrictEqual(stored.grant, credential)) return { status: 409 } as const;
      if (!stored.grant) await vault.write('clients', requestId, environment, credential, stored.version);
      if (!isDeepStrictEqual((await vault.read('clients', requestId, environment)).grant, credential)) return { status: 503 } as const;
      const deploymentId = await deliver(target, environment, callback, credential);
      await vault.write('state', requestId, environment, { scope, state: 'placed', clientId: output.clientId,
        placement: { operationKey: input.operationKey, deploymentId } }, version);
      await network.verifyApp(callback, credential.OIDC_ISSUER, output.clientId);
      return { status: 200, body: { state: 'placed' as const, clientId: output.clientId, deploymentId } } as const;
    } catch { return { status: 503 } as const; }
    finally { busy.delete(slot); }
  };
}
