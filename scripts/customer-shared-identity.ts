import { createHash } from 'node:crypto';
import type { IdentityClientPlacement, IdentityClientRequest } from '../packages/contracts/src/shared-identity-execution.ts';
import type { customerOpenBao } from './customer-openbao.ts';

import { applicationRealm, identityResponse, realmClientManager, SharedIdentityWorkerError, verifyRealmManagerGrant,
  type RealmManager } from './keycloak-application-realm.ts';
import { realmManagerSlot } from './customer-identity-provider.ts';

export { SharedIdentityWorkerError } from './keycloak-application-realm.ts';
type Consumer = { redirectUri: string };
type Inputs = Consumer & { providerInstanceId: string; providerEnvironment: string; boundAt: string };
type Placement = {
  OIDC_ISSUER: string;
  OIDC_JWKS_URI: string;
  OIDC_CLIENT_ID: string;
  OIDC_REDIRECT_URI: string;
  OIDC_CLIENT_SECRET?: string;
};
type Checkpoint = {
  clientId: string;
  boundAt: string;
  phase: 'pending' | 'placed' | 'revoking' | 'revoked';
  issuer?: string;
  redirectUri?: string;
  railway?: NonNullable<IdentityClientRequest['railway']>;
};
const runtimeKey = (target?: IdentityClientRequest['railway']) => target && JSON.stringify([target.name, target.planHash, target.image]);
type Deliver = (target: NonNullable<IdentityClientRequest['railway']>, environment: string, callback: string, variables?: Placement | 'check') => Promise<string>;
type Client = {
  id: string;
  clientId: string;
  enabled?: boolean;
  protocol?: string;
  publicClient?: boolean;
  redirectUris?: string[];
  standardFlowEnabled?: boolean;
  implicitFlowEnabled?: boolean;
  directAccessGrantsEnabled?: boolean;
  serviceAccountsEnabled?: boolean;
  attributes?: Record<string, string>;
};

function readRealmGrant(contents: string) {
  const grant = JSON.parse(contents) as Partial<Pick<RealmManager, 'clientId' | 'clientSecret'>> | null;
  if (!grant || typeof grant.clientId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(grant.clientId) ||
      typeof grant.clientSecret !== 'string' || grant.clientSecret.length < 24 || grant.clientSecret.length > 180 ||
      Object.keys(grant).length !== 2) throw new SharedIdentityWorkerError('Supply the encrypted application realm manager grant');
  return { clientId: grant.clientId, clientSecret: grant.clientSecret };
}

function endpoint(raw: string) {
  const url = new URL(raw);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === '127.0.0.1')) ||
      url.hostname.includes('*') || url.username || url.password || url.search || url.hash || url.href !== raw) {
    throw new SharedIdentityWorkerError('Configure exact HTTPS endpoints or IPv4 loopback for local development');
  }
  return url;
}

export function customerSharedIdentity(bao: ReturnType<typeof customerOpenBao>['identity'], request: typeof fetch = fetch, deliver?: Deliver, openEnvelope?: (ciphertext: string) => string) {
  const busy = new Set<string>();

  return async function run({ action, target, controlPlaneIssuer, railway, setup }: IdentityClientRequest,
    approvedCallback?: string): Promise<IdentityClientPlacement | undefined> {
    const { consumerInstanceId, providerInstanceId, teamId, environment, providerEnvironment, boundAt, clientType } = target;
    const slot = consumerInstanceId + '/' + environment;
    const digest = createHash('sha256').update(JSON.stringify([teamId, providerInstanceId, providerEnvironment, slot, boundAt])).digest('hex').slice(0, 32);
    const clientId = 'platfolio-app-' + digest;
    if (busy.has(slot)) return;
    busy.add(slot);
    try {
      const saved = await bao.read<Checkpoint>('state', consumerInstanceId, environment);
      const previous = saved.grant;
      if (previous && previous.clientId !== clientId && (previous.phase !== 'revoked' || boundAt <= previous.boundAt)) return;
      if (action === 'status' && !approvedCallback) {
        return previous?.clientId === clientId ? { state: previous.phase === 'revoking' ? 'pending' : previous.phase, clientId } : { state: 'pending' };
      }
      if (previous?.clientId === clientId && previous.phase === 'revoked') {
        return { state: 'revoked', clientId };
      }
      const savedRailway = previous?.clientId === clientId ? previous.railway : undefined;
      if (action === 'place' && (previous?.phase === 'revoking' ||
          savedRailway && runtimeKey(savedRailway) !== runtimeKey(railway))) return;
      const hosting = action === 'revoke' ? savedRailway : railway;
      if (hosting && !deliver) throw new SharedIdentityWorkerError('Connect the private Railway delivery worker');
      if (action === 'revoke' && previous?.clientId !== clientId) {
        await bao.write('state', consumerInstanceId, environment, { clientId, boundAt, phase: 'revoked' }, saved.version);
        return { state: 'revoked', clientId };
      }

      const [providerRecord, inputRecord] = await Promise.all([
        approvedCallback ? bao.read<RealmManager>('state', realmManagerSlot(providerInstanceId), providerEnvironment)
          : bao.read<RealmManager>('providers', providerInstanceId, providerEnvironment),
        bao.read<Inputs>('inputs', digest, environment),
      ]);
      const submittedProvider = setup && openEnvelope && action === 'place' ? {
        ...readRealmGrant(openEnvelope(setup.realmGrant)), issuer: setup.issuer,
      } : undefined;
      const submittedInput = setup && submittedProvider ? { redirectUri: setup.redirectUri, providerInstanceId, providerEnvironment, boundAt } : undefined;
      const previousProvider = providerRecord.grant;
      if (submittedProvider && previousProvider && (submittedProvider.issuer !== previousProvider.issuer ||
          submittedProvider.clientId !== previousProvider.clientId || submittedProvider.clientSecret !== previousProvider.clientSecret)) {
        throw new SharedIdentityWorkerError('This provider environment already has a different realm manager');
      }
      const configured = inputRecord.grant ?? submittedInput;
      if (configured && (configured.providerInstanceId !== providerInstanceId || configured.providerEnvironment !== providerEnvironment ||
          configured.boundAt !== boundAt || submittedInput && submittedInput.redirectUri !== configured.redirectUri)) return;
      const provider = previousProvider ?? submittedProvider;
      const consumer = configured ?? (approvedCallback ? { redirectUri: approvedCallback }
        : (await bao.read<Consumer>('consumers', consumerInstanceId, environment)).grant);
      if (!provider || !consumer) return { state: 'unconfigured' };
      const issuer = endpoint(provider.issuer);
      const redirectUri = endpoint(consumer.redirectUri);
      if (!applicationRealm(issuer.href, controlPlaneIssuer) ||
          redirectUri.pathname !== '/auth/callback' || issuer.origin === redirectUri.origin) {
        throw new SharedIdentityWorkerError('Configure a separate application realm and an exact Starter Web callback');
      }
      if (previous?.clientId === clientId && (previous.issuer !== issuer.href || previous.redirectUri !== redirectUri.href)) return;

      if (action === 'place' && hosting && deliver && (previous?.phase !== 'placed' || !savedRailway)) {
        await deliver(hosting, environment, redirectUri.href, 'check');
      }

      const session = await realmClientManager(provider, controlPlaneIssuer, request);
      if (approvedCallback && action !== 'revoke' && !await verifyRealmManagerGrant(session, provider)) {
        throw new SharedIdentityWorkerError('Verify the application realm manager before registering a client');
      }
      const { jwks, clients, admin } = session;

      async function find() {
        const response = await admin(clients + '?search=false&clientId=' + clientId);
        const responseBody = await identityResponse(response);
        if (!Array.isArray(responseBody)) throw new SharedIdentityWorkerError('Keycloak could not find the application client');
        const found = (responseBody as Client[]).filter((client) => client?.clientId === clientId);
        if (found.length > 1 || (found[0] && (found[0].attributes?.['platfolio.binding'] !== digest ||
            !/^[A-Za-z0-9_-]+$/.test(found[0].id)))) throw new SharedIdentityWorkerError('The client ID is already used outside this binding');
        return found[0];
      }

      let client = await find();
      if (action === 'status') {
        return client?.enabled && previous?.phase === 'placed' ? { state: 'placed', clientId } : { state: 'pending' };
      }
      if (submittedProvider && !previousProvider) {
        await bao.write('providers', providerInstanceId, providerEnvironment, submittedProvider, providerRecord.version);
      }
      if (submittedInput && !inputRecord.grant) {
        await bao.write('inputs', digest, environment, submittedInput, inputRecord.version);
      }
      const checkpoint = { clientId, boundAt, issuer: issuer.href, redirectUri: redirectUri.href, ...(hosting ? { railway: hosting } : {}) };
      let version = saved.version;
      if (action === 'revoke') {
        if (previous?.phase !== 'revoking') {
          await bao.write('state', consumerInstanceId, environment, { ...checkpoint, phase: 'revoking' }, version);
          version++;
        }
        if (client?.enabled) {
          const result = await admin(clients + '/' + client.id, 'PUT', { enabled: false });
          if (!result.ok || (await find())?.enabled !== false) throw new SharedIdentityWorkerError('Keycloak could not verify client revocation');
        }
        if (hosting && deliver) await deliver(hosting, environment, redirectUri.href);
        await bao.deleteClient(consumerInstanceId, environment);
        if ((await bao.read<Placement>('clients', consumerInstanceId, environment)).grant) throw new SharedIdentityWorkerError('OpenBao still exposes the credential');
        await bao.write('state', consumerInstanceId, environment, { ...checkpoint, phase: 'revoked' }, version);
        return { state: 'revoked', clientId };
      }

      if (previous?.clientId !== clientId || hosting && !savedRailway) {
        if (previous?.clientId !== clientId && client) throw new SharedIdentityWorkerError('The Keycloak client has no matching installation checkpoint');
        await bao.write('state', consumerInstanceId, environment, { ...checkpoint, phase: 'pending' }, version);
        version++;
      }
      const representation = {
        clientId, protocol: 'openid-connect', enabled: true, publicClient: clientType === 'public',
        standardFlowEnabled: true, directAccessGrantsEnabled: false, implicitFlowEnabled: false, serviceAccountsEnabled: false,
        redirectUris: [redirectUri.href], attributes: { 'platfolio.binding': digest, 'pkce.code.challenge.method': 'S256' },
      };
      if (!client) {
        const created = await admin(clients, 'POST', representation);
        if (!created.ok && created.status !== 409) throw new SharedIdentityWorkerError('Keycloak could not register the application client');
        client = await find();
      }
      if (!client?.enabled || client.protocol !== representation.protocol || client.publicClient !== representation.publicClient ||
          !client.standardFlowEnabled || client.directAccessGrantsEnabled || client.implicitFlowEnabled || client.serviceAccountsEnabled ||
          client.redirectUris?.length !== 1 || client.redirectUris[0] !== redirectUri.href ||
          client.attributes?.['pkce.code.challenge.method'] !== 'S256') throw new SharedIdentityWorkerError('Keycloak client settings did not match this binding');

      const stored = await bao.read<Placement>('clients', consumerInstanceId, environment);
      const configuration: Placement = {
        OIDC_ISSUER: issuer.href, OIDC_JWKS_URI: jwks, OIDC_CLIENT_ID: clientId, OIDC_REDIRECT_URI: redirectUri.href,
      };
      const expected = Object.entries(configuration);
      const matches = (value?: Placement): value is Placement => Boolean(value &&
        expected.every(([key, field]) => value[key as keyof Placement] === field) &&
        Boolean(value.OIDC_CLIENT_SECRET) === (clientType === 'confidential'));
      let placed = stored.grant;
      const alreadyPlaced = matches(placed);
      if (!alreadyPlaced) {
        if (clientType === 'confidential') {
          const result = await admin(clients + '/' + client.id + '/client-secret', 'POST');
          if (!result.ok) throw new SharedIdentityWorkerError('Keycloak could not issue a fresh client credential');
          const { value } = await result.json() as { value?: string };
          if (!value) throw new SharedIdentityWorkerError('Keycloak did not return the credential it issued');
          configuration.OIDC_CLIENT_SECRET = value;
        }
        await bao.write('clients', consumerInstanceId, environment, configuration, stored.version);
        placed = (await bao.read<Placement>('clients', consumerInstanceId, environment)).grant;
        if (placed?.OIDC_CLIENT_SECRET !== configuration.OIDC_CLIENT_SECRET) {
          throw new SharedIdentityWorkerError('OpenBao could not verify the issued credential');
        }
      }
      if (!matches(placed)) {
        throw new SharedIdentityWorkerError('OpenBao could not verify the credential placement');
      }
      if (!alreadyPlaced || previous?.phase !== 'placed' || previous.clientId !== clientId || runtimeKey(savedRailway) !== runtimeKey(hosting)) {
        if (hosting && deliver) await deliver(hosting, environment, redirectUri.href, placed);
        await bao.write('state', consumerInstanceId, environment, { ...checkpoint, phase: 'placed' }, version);
      }
      return { state: 'placed', clientId };
    } finally { busy.delete(slot); }
  };
}
