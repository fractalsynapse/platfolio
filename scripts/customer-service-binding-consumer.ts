import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { readBoundedBody } from '../packages/api-contract/src/avatars.ts';
import type { IdentityHostingTarget, ServiceBindingConsumerCommand } from '../packages/contracts/src/customer-hosting-commands.ts';
import { ServiceBindingCredentialSchema, ServiceBindingPeerResultSchema, signServiceBindingPeer,
  type ServiceBindingPeerIntent } from '../packages/contracts/src/service-binding-peer.ts';
import { openServiceBindingCredential } from '../packages/contracts/src/service-relay-crypto.ts';
import type { customerMarketplaceConnection } from './customer-marketplace-connection.ts';
import type { customerOpenBao } from './customer-openbao.ts';
import { publicHttpsRequest } from './public-https.ts';

type Checkpoint = { scope: string; state: 'placing' | 'placed' | 'revoking' | 'revoked'; clientId?: string };
type Deliver = (target: IdentityHostingTarget, environment: string, callback: string,
  values?: Readonly<Record<string, string>> | 'check' | 'verify') => Promise<void>;

async function json(response: Response, maxBytes: number) {
  if (!response.ok) { await response.body?.cancel(); return; }
  const bytes = await readBoundedBody(response.body, maxBytes);
  if (bytes) return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
}

export function customerServiceBindingConsumer(team: string, marketplace: ReturnType<typeof customerMarketplaceConnection>,
  vault: ReturnType<typeof customerOpenBao>['identity'], deliver: Deliver, request = publicHttpsRequest(['GET', 'POST'])) {
  const busy = new Set<string>();
  function peer(input: ServiceBindingConsumerCommand, privateKey: string) {
    const { action, approvalId, installationId, requestId, operationKey, callback, providerApiOrigin: origin } = input;
    const intent: ServiceBindingPeerIntent = { action, approvalId, consumerInstallationId: installationId, callback,
      expiresAt: new Date(Date.now() + 60_000).toISOString() };
    const proof = signServiceBindingPeer({ origin, requestId, operationKey, intent }, privateKey);
    return request(origin + '/api/v2/bridge/service-bindings/' + encodeURIComponent(requestId) + '/reconcile', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(45_000),
      headers: { authorization: 'Bearer ' + proof, 'content-type': 'application/json', 'Idempotency-Key': operationKey },
      body: JSON.stringify(intent),
    });
  }

  async function validateIssuer(issuer: string, jwks: string, controlPlaneIssuer: string) {
    const url = URL.parse(issuer);
    if (!url || url.href !== issuer || url.protocol !== 'https:' || url.port || url.username || url.password || url.search || url.hash ||
        !/^\/realms\/(?!master$)[A-Za-z0-9_-]{1,100}$/i.test(url.pathname) || issuer === controlPlaneIssuer) return false;
    const protocol = issuer + '/protocol/openid-connect';
    if (jwks !== protocol + '/certs') return false;
    const metadata = await json(await request(issuer + '/.well-known/openid-configuration', {
      redirect: 'error', signal: AbortSignal.timeout(8000),
    }), 48_000);
    return !!metadata && typeof metadata === 'object' && 'issuer' in metadata && metadata.issuer === issuer &&
      'jwks_uri' in metadata && metadata.jwks_uri === jwks && 'token_endpoint' in metadata && metadata.token_endpoint === protocol + '/token' &&
      'authorization_endpoint' in metadata && metadata.authorization_endpoint === protocol + '/auth';
  }

  async function verifyApp(callback: string, issuer: string, clientId: string) {
    const response = await request(new URL('/login', callback).href, { redirect: 'manual', signal: AbortSignal.timeout(12_000) });
    await response.body?.cancel();
    const location = URL.parse(response.headers.get('location') ?? '');
    if (![302, 303, 307].includes(response.status) || !location ||
        location.origin + location.pathname !== issuer + '/protocol/openid-connect/auth' ||
        location.searchParams.get('client_id') !== clientId || location.searchParams.get('redirect_uri') !== callback ||
        !/^[A-Za-z0-9_-]{43}$/.test(location.searchParams.get('code_challenge') ?? '') || !location.searchParams.get('state') ||
        !location.searchParams.get('scope')?.split(' ').includes('openid') ||
        location.searchParams.get('code_challenge_method') !== 'S256' || location.searchParams.get('response_type') !== 'code') {
      throw new Error('The application did not confirm its reviewed sign-in path');
    }
  }

  return async (input: ServiceBindingConsumerCommand) => {
    const { action, target, environment, callback, requestId, approvalId, installationId, providerApiOrigin } = input;
    if (target.teamId !== team || !providerApiOrigin.startsWith('https://') ||
        action === 'place' && new URL(callback).protocol !== 'https:') return { status: 404 } as const;
    // The journal follows the binding across app releases. Each worker call still verifies its exact reviewed image.
    const scope = createHash('sha256').update(JSON.stringify([installationId, requestId, approvalId, providerApiOrigin, callback,
      environment, target.teamId, target.id, target.projectId, target.workspaceId])).digest('hex');
    const slot = requestId + '/' + environment;
    if (busy.has(slot)) return { status: 409 } as const;
    busy.add(slot);
    try {
      const identity = await marketplace.serviceRelayIdentity();
      const keys = identity?.installationId === installationId && await marketplace.serviceBindingSigningKey(identity.credential);
      if (!identity || !keys) return { status: 409 } as const;
      const saved = await vault.read<Checkpoint>('state', requestId, environment);
      const previous = saved.grant;
      if (previous && previous.scope !== scope || action === 'place' && (previous?.state === 'revoking' || previous?.state === 'revoked')) return { status: 409 } as const;
      if (action === 'revoke' && previous?.state === 'revoked') return { status: 200, body: { state: 'revoked' as const } } as const;
      if (action === 'place' && previous?.state === 'placed') {
        await deliver(target, environment, callback, 'verify');
        const { grant } = await vault.read<{ OIDC_ISSUER?: string }>('clients', requestId, environment);
        if (!previous.clientId || !grant?.OIDC_ISSUER) return { status: 503 } as const;
        await verifyApp(callback, grant.OIDC_ISSUER, previous.clientId);
        return { status: 200, body: { state: 'placed' as const, clientId: previous.clientId } } as const;
      }
      if (action !== 'revoke') await deliver(target, environment, callback, 'check');
      const phase = action === 'place' ? 'placing' : 'revoking';
      const start = action !== 'check' && previous?.state !== phase;
      if (start) await vault.write('state', requestId, environment, { scope, state: phase }, saved.version);
      const response = await peer(input, keys.privateKey);
      const output = ServiceBindingPeerResultSchema.safeParse(await json(response, 20_480)).data;
      if (!output) return { status: response.status === 409 ? 409 : 503 } as const;
      const version = saved.version + Number(start);
      if (action === 'check') return { status: 200, body: { state: output.state } } as const;
      if (action === 'revoke') {
        if (output.state !== 'revoked') return { status: 503 } as const;
        await deliver(target, environment, callback);
        await vault.deleteClient(requestId, environment);
        if ((await vault.read('clients', requestId, environment)).grant) return { status: 503 } as const;
        await vault.write('state', requestId, environment, { scope, state: 'revoked' }, version);
        return { status: 200, body: { state: 'revoked' as const } } as const;
      }
      if (output.state !== 'placed' || !output.credentialEnvelope || !output.clientId) {
        return { status: 200, body: { state: output.state } } as const;
      }
      const credential = ServiceBindingCredentialSchema.safeParse(await openServiceBindingCredential(output.credentialEnvelope, identity.keys)).data;
      if (!credential || credential.requestId !== requestId || credential.approvalId !== approvalId || credential.callback !== callback ||
          credential.configuration.OIDC_REDIRECT_URI !== callback || credential.configuration.OIDC_CLIENT_ID !== output.clientId ||
          !await validateIssuer(credential.configuration.OIDC_ISSUER, credential.configuration.OIDC_JWKS_URI, input.controlPlaneIssuer)) return { status: 409 } as const;
      const stored = await vault.read('clients', requestId, environment);
      if (stored.grant && !isDeepStrictEqual(stored.grant, credential.configuration)) return { status: 409 } as const;
      if (!stored.grant) await vault.write('clients', requestId, environment, credential.configuration, stored.version);
      if (!isDeepStrictEqual((await vault.read('clients', requestId, environment)).grant, credential.configuration)) return { status: 503 } as const;
      await deliver(target, environment, callback, credential.configuration);
      await vault.write('state', requestId, environment, { scope, state: 'placed', clientId: output.clientId }, version);
      await verifyApp(callback, credential.configuration.OIDC_ISSUER, output.clientId);
      return { status: 200, body: { state: 'placed' as const, clientId: output.clientId } } as const;
    } catch { return { status: 503 } as const; }
    finally { busy.delete(slot); }
  };
}
