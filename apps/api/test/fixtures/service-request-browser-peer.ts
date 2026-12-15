import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import { marketplaceCredentialDigest, marketplaceEnrollmentPlacement, spokeMarketplaceEnrollment } from '@platfolio/workspaces/marketplace-enrollment';
import { customerMarketplaceConnection } from '../../../../packages/deployments/src/hosting/customer-marketplace-connection.ts';
import type { MarketplaceGrant } from '../../../../packages/deployments/src/hosting/customer-openbao.ts';
import { customerServiceRelay } from '../../../../packages/deployments/src/hosting/customer-service-relay.ts';
import { PreparedServiceRelaySchema, ReceivedServiceRelayPageSchema } from '../../../../packages/contracts/src/service-relay-crypto.ts';
import { fixtureCallback } from './service-binding-provider-acceptance.ts';

export async function serviceRequestBrowserPeer(store: Pick<Store, 'resolvePerson' | 'seedInstallationTeam' | 'issueMarketplaceEnrollment' |
  'redeemMarketplaceEnrollment'>, issuer: string, hub: string, origin: string, secret: string, buyerTeam: string) {
  const subject = 'fixture-service-publisher';
  const publisher = await store.resolvePerson({ issuer, subject });
  assert.ok(publisher.ok);
  const publisherTeam = 'team-service-publisher';
  const installationId = randomUUID();
  const actorId = publisher.value.person.id;
  const proof = spokeMarketplaceEnrollment(marketplaceEnrollmentPlacement(secret, { hub, intentId: randomUUID(),
    spokeId: installationId, hubTeamId: publisherTeam, actorId }), hub);
  assert.ok((await store.seedInstallationTeam({ id: publisherTeam, personId: actorId, name: subject, displayName: 'Northline' })).ok);
  const code = randomUUID();
  assert.ok(await store.issueMarketplaceEnrollment(publisherTeam, installationId, code, new Date(Date.now() + 60_000).toISOString()));
  assert.ok(await store.redeemMarketplaceEnrollment(installationId, code, marketplaceCredentialDigest(proof.credential), new Date().toISOString()));
  let grant: MarketplaceGrant = { hub, installationId, claimed: true, credential: proof.credential };
  let version = 1;
  const connection = customerMarketplaceConnection(hub, {
    status: async () => 'ready', readMarketplaceGrant: async () => ({ grant, version }),
    async writeMarketplaceGrant(next, expected) { assert.equal(expected, version++); grant = next; },
  }, async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, hub);
    return fetch(new URL(url.pathname + url.search, origin), init);
  }, proof);
  const advertisement: components['schemas']['ServiceAdvertisement'] = { serviceId: 'fixture-shared-identity', name: 'Northline Identity',
    version: '1.0', capability: 'identity', audience: 'allowed_teams', allowedHubTeamIds: [buyerTeam],
    description: 'Reviewed sign-in service for invited teams.', availability: 'connect_running' };
  assert.equal((await connection.publishService(publisherTeam, 'fixture-identity-advertisement', advertisement)).status, 200);
  const relay = customerServiceRelay(connection);

  return {
    serviceId: advertisement.serviceId,
    async approve() {
      const result = await relay({ action: 'marketplace-read-service-messages', body: { limit: 30 } });
      assert.equal(result.status, 200);
      const request = ReceivedServiceRelayPageSchema.parse(result.body).items.find(({ route }) =>
        route.purpose === 'request' && route.serviceId === advertisement.serviceId);
      assert.ok(request);
      const { senderKey, senderInstallationId, payload, route } = request;
      const decision = await relay({ action: 'marketplace-prepare-service-message', body: { id: randomUUID(), requestId: route.requestId,
        serviceId: route.serviceId, contractVersion: route.contractVersion, recipient: { installationId: senderInstallationId, key: senderKey },
        payload: { purpose: 'decision', decision: 'approve', consumer: payload.consumer } } });
      assert.equal(decision.status, 200);
      assert.equal((await relay({ action: 'marketplace-send-service-message', body: PreparedServiceRelaySchema.parse(decision.body) })).status, 200);
      assert.equal((await relay({ action: 'marketplace-acknowledge-service-message', body: { id: request.id } })).status, 204);
    },
    async request() {
      const offers = await connection.sharedServices({ limit: 30 });
      assert.equal(offers.status, 200);
      const service = (offers.body as components['schemas']['ServiceContractPage']).items.find(({ name }) => name === 'Partner identity');
      assert.ok(service);
      const id = randomUUID();
      const request = await relay({ action: 'marketplace-prepare-service-message', body: { id, requestId: id, serviceId: service.id,
        contractVersion: service.version, bindingCallback: fixtureCallback, payload: { purpose: 'request', consumer: { installationId, teamId: publisherTeam,
          appId: randomUUID(), environment: 'staging' }, appName: 'Starter Web', teamName: 'Web team', workspaceName: 'Northline Studio' } } });
      assert.equal(request.status, 200);
      assert.equal((await relay({ action: 'marketplace-send-service-message', body: PreparedServiceRelaySchema.parse(request.body) })).status, 200);
    },
  };
}
