import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { DeploymentDependencyAdapter } from '../../../plugin-sdk/src/deployment-dependency.ts';
import { appAccessKeyOutput, AppAccessDependencyCredentialSchema } from '../../../contracts/src/app-access-authority.ts';
import { bindingCallback } from '../../../contracts/src/service-binding-peer.ts';

const authority = z.strictObject({
  issuer: z.string().url(),
  clientId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  clientSecret: z.string().min(24).max(180),
  definitionDigest: z.string(),
  consumerOrigin: z.string(),
  callbackPaths: z.array(z.string()).min(1).max(8),
});
const keycloakClient = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]+$/), clientId: z.string(), enabled: z.boolean(), protocol: z.string(),
  publicClient: z.boolean(), standardFlowEnabled: z.boolean(), directAccessGrantsEnabled: z.boolean(),
  implicitFlowEnabled: z.boolean(), serviceAccountsEnabled: z.boolean(), fullScopeAllowed: z.boolean(), redirectUris: z.array(z.string()),
  webOrigins: z.array(z.string()), attributes: z.record(z.string(), z.string()),
});
const sameSet = (first: readonly string[], second: readonly string[]) =>
  first.length === second.length && new Set(first).size === first.length && first.every(value => second.includes(value));
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const oidcHosting: DeploymentDependencyAdapter = {
  capability: 'oidc@1',
  providers: ['railway'],
  modes: ['shared'],
  outputs: { 'consumer-origin': 'value', 'identity-origin': 'value', issuer: 'value', 'client-id': 'value', [appAccessKeyOutput]: 'secret' },
  callback: true,
  defaultShared: true,
  async prepare({ target, plan, dependency: { id, callback, inputs, placement }, store, identityManager }) {
    if (!callback || placement.mode === 'bundled' || !identityManager || plan.environments.length !== 1) {
      throw new Error('OIDC provisioning requires the reviewed shared identity callback binding.');
    }
    const environment = plan.environments[0]!;
    const { definitionDigest, consumerOrigin, paths: callbackPaths } = callback;
    const app = new URL(consumerOrigin);
    const service = environment.services.find(row => row.name === inputs[0]?.service);
    const domains = environment.domains.filter(row => row.service === service?.name);
    const mapped = new Set(inputs.map(({ input }) => input));
    if (app.protocol !== 'https:' || app.origin !== consumerOrigin || domains.length !== 1 || domains[0]?.host !== app.host ||
        app.hostname.endsWith('.invalid') || !service || !service.port || service.sharedIdentity ||
        inputs.some(({ service: consumer }) => consumer !== service.name) || mapped.size !== inputs.length ||
        service.env.some(({ name }) => mapped.has(name)) || service.secrets.some(({ name }) => mapped.has(name)) ||
        service.references?.some(({ variable }) => mapped.has(variable)) ||
        new Set(callbackPaths).size !== callbackPaths.length) {
      throw new Error('OIDC outputs and callbacks must use the reviewed public service.');
    }
    const manager = authority.safeParse(await store.authority()).data;
    if (!manager || manager.definitionDigest !== definitionDigest || manager.consumerOrigin !== consumerOrigin ||
        !sameSet(manager.callbackPaths, callbackPaths) || new URL(manager.issuer).origin === app.origin) {
      throw new Error('The delegated realm authority does not cover the reviewed definition and callbacks.');
    }
    const redirectUris = callbackPaths.map(path => consumerOrigin + path);
    const wantsAppAccess = inputs.some(({ output }) => output === appAccessKeyOutput);
    const accessCallback = redirectUris.find(uri => bindingCallback(uri)?.protocol === 'https:');
    if (wantsAppAccess && !accessCallback) throw new Error('App access requires the declared HTTPS app callback.');
    const checkpoint = digest([target.teamId, target.id, environment.name, id, placement, manager.issuer,
      ...(placement.mode === 'shared' ? [definitionDigest] : []), redirectUris]);
    const { grant, version } = await store.read();
    const stored = grant === undefined ? undefined : z.strictObject({
      checkpoint: z.string(), verified: z.literal(true).optional(), access: AppAccessDependencyCredentialSchema.optional(),
    }).parse(grant);
    if (stored && stored.checkpoint !== checkpoint) throw new Error('The installed OIDC binding changed.');

    const session = await identityManager(manager);
    const clientId = 'platfolio-app-' + checkpoint.slice(0, 32);
    const representation = { clientId, enabled: true, protocol: 'openid-connect', publicClient: true,
      standardFlowEnabled: true, directAccessGrantsEnabled: false, implicitFlowEnabled: false, serviceAccountsEnabled: false,
      fullScopeAllowed: false,
      redirectUris, webOrigins: [consumerOrigin], attributes: { 'platfolio.binding': checkpoint, 'pkce.code.challenge.method': 'S256' } };
    async function readClient() {
      const entries = z.array(z.object({ clientId: z.string(), id: z.string().regex(/^[A-Za-z0-9_-]+$/) })).parse(await session.read(
        await session.admin(session.clients + '?search=false&clientId=' + clientId)));
      const matches = entries.filter(entry => entry.clientId === clientId);
      if (matches.length > 1) throw new Error('More than one Keycloak client matches the placement.');
      if (matches[0]) return keycloakClient.parse(await session.read(await session.admin(session.clients + '/' + matches[0].id)));
    }
    let client = await readClient();
    if (!stored) {
      if (client) throw new Error('The Keycloak client has no matching installation checkpoint.');
      await store.write({ checkpoint }, version);
    }
    if (!client) {
      if (stored?.verified) throw new Error('The previously verified Keycloak client was removed.');
      const result = await session.admin(session.clients, 'POST', representation);
      if (!result.ok && result.status !== 409) throw new Error('Keycloak refused the approved public client.');
      client = await readClient();
    }
    if (client?.clientId !== clientId || !client.enabled || !client.publicClient || !client.standardFlowEnabled ||
        client.protocol !== representation.protocol || client.directAccessGrantsEnabled || client.implicitFlowEnabled ||
        client.serviceAccountsEnabled || client.fullScopeAllowed || client.attributes['platfolio.binding'] !== checkpoint ||
        client.attributes['pkce.code.challenge.method'] !== 'S256' ||
        !sameSet(client.redirectUris, redirectUris) || !sameSet(client.webOrigins, representation.webOrigins)) {
      throw new Error('The Keycloak client does not match the approved public PKCE registration.');
    }
    const access = wantsAppAccess && accessCallback ? stored?.access ??
      { key: randomBytes(32).toString('base64url'), issuer: session.issuer, clientId, callback: accessCallback } : undefined;
    if (access && (access.callback !== accessCallback || access.clientId !== clientId || access.issuer !== session.issuer)) {
      throw new Error('The app access credential does not match the verified identity placement.');
    }
    if (!stored?.verified || access && !stored.access) {
      await store.write({ checkpoint, verified: true, ...(access ? { access } : {}) }, version + (stored ? 0 : 1));
    }
    return { outputs: { 'consumer-origin': consumerOrigin, 'identity-origin': session.origin, issuer: session.issuer, 'client-id': clientId,
      ...(access ? { [appAccessKeyOutput]: access.key } : {}) } };
  },
};
