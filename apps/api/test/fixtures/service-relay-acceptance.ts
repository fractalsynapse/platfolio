import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { spokeMarketplaceEnrollment, ServiceRelayOperation } from '@platfolio/workspaces/marketplace-enrollment';
import { serviceRelayTarget } from '../../../../packages/workspaces/src/service-relay-proof.ts';
import { createServiceRelayKey, openServiceRelayMessage, sealServiceRelayMessage, type ServiceRelayPayload } from '../../../../packages/contracts/src/service-relay-crypto.ts';

type Actor = { proof: ReturnType<typeof spokeMarketplaceEnrollment>; placement: { spokeId: string; hubTeamId: string } };
type Types = components['schemas'];

export async function verifyServiceRelayThroughHttp(base: string, service: { id: string; version: string }, provider: Actor, consumer: Actor, outsider: Actor,
  withdraw: () => Promise<void>) {
  const providerId = provider.placement.spokeId;
  const consumerId = consumer.placement.spokeId;
  async function invoke(actor: Actor, operation: ServiceRelayOperation, token = actor.proof.serviceRelayProof(operation)) {
    const url = new URL(serviceRelayTarget(operation).path, base);
    if (operation.kind === 'target') url.searchParams.set('contractVersion', operation.contractVersion);
    if (operation.kind === 'inbox') {
      if (operation.cursor !== undefined) url.searchParams.set('cursor', operation.cursor);
      if (operation.limit !== undefined) url.searchParams.set('limit', String(operation.limit));
    }
    const body = operation.kind === 'key' ? operation.key : operation.kind === 'message' ? operation.envelope : undefined;
    return fetch(url, { method: 'requestKey' in operation ? 'PUT' : 'GET', headers: {
      authorization: 'Bearer ' + token, ...('requestKey' in operation ? { 'Idempotency-Key': operation.requestKey } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    }, ...(body ? { body: JSON.stringify(body) } : {}) });
  }

  const [providerKeys, consumerKeys, outsiderKeys, rotatedProvider, rotatedConsumer] = await Promise.all(
    Array.from({ length: 5 }, () => createServiceRelayKey()));
  assert.ok(providerKeys && consumerKeys && outsiderKeys && rotatedProvider && rotatedConsumer);
  const target = { kind: 'target', serviceId: service.id, contractVersion: service.version } as const;
  assert.equal((await invoke(consumer, target)).status, 404);
  const register = (actor: Actor, key: Types['ServiceRelayKey'], requestKey: string = randomUUID()) => invoke(actor, { kind: 'key', key, requestKey });
  const keyRequest = randomUUID();
  const [firstKey, replayKey] = await Promise.all([register(provider, providerKeys.public, keyRequest), register(provider, providerKeys.public, keyRequest)]);
  assert.equal(firstKey.status, 200);
  assert.equal(replayKey.status, 200);
  assert.deepEqual(await firstKey.json(), providerKeys.public);
  assert.equal((await register(provider, rotatedProvider.public, keyRequest)).status, 409);
  assert.equal((await register(consumer, consumerKeys.public)).status, 200);
  assert.equal((await register(outsider, outsiderKeys.public)).status, 200);
  assert.deepEqual(await (await invoke(consumer, target)).json(), {
    serviceId: service.id, contractVersion: service.version, installationId: providerId, key: providerKeys.public,
  });
  assert.equal((await invoke(outsider, target)).status, 404);
  assert.equal((await invoke(consumer, { ...target, contractVersion: 'other' })).status, 404);
  assert.equal((await invoke(consumer, target, consumer.proof.proof())).status, 401);

  const requestId = randomUUID();
  const messageId = randomUUID();
  const expiresAt = new Date(Date.now() + 120_000).toISOString();
  const requestRoute = { purpose: 'request', requestId, recipientInstallationId: providerId, recipientKeyId: providerKeys.public.id,
    serviceId: service.id, contractVersion: service.version, expiresAt } as const;
  const scope = { installationId: consumerId, teamId: 'private-team-fixture', appId: 'private-app-fixture', environment: 'private-stage-fixture' };
  const request: ServiceRelayPayload = { purpose: 'request', consumer: scope, appName: 'Private consumer fixture', teamName: 'Private team fixture' };
  const envelope = await sealServiceRelayMessage(messageId, consumerId, requestRoute, providerKeys.public, request);
  const post = { kind: 'message', messageId, envelope, requestKey: randomUUID() } as const;
  const [sent, resent] = await Promise.all([invoke(consumer, post), invoke(consumer, post)]);
  assert.equal(sent.status, 200);
  assert.equal(resent.status, 200);
  const receipt = await sent.json() as Types['ServiceRelayReceipt'];
  assert.equal(receipt.id, messageId);
  assert.deepEqual(await resent.json(), receipt);
  assert.equal((await invoke(consumer, { ...post, envelope: { ...envelope, expiresAt: new Date(Date.now() + 140_000).toISOString() } })).status, 409);
  assert.equal((await invoke(consumer, { ...post, messageId: randomUUID() })).status, 409);
  assert.equal((await invoke(outsider, { ...post, messageId: randomUUID() })).status, 404);
  const unknown = { ...post, messageId: randomUUID(), envelope: { ...envelope, requestId: randomUUID(), expiresAt: '2001-01-01T00:00:00.000Z' } };
  assert.equal((await invoke(consumer, unknown)).status, 422);
  assert.equal((await invoke(consumer, unknown, consumer.proof.serviceRelayProof(post))).status, 401);
  const oversize = { ...post, envelope: { ...envelope, ciphertext: 'A'.repeat(45_000) } };
  assert.equal((await invoke(consumer, oversize)).status, 400);

  const secondId = randomUUID();
  const second = { ...post, messageId: secondId,
    envelope: await sealServiceRelayMessage(secondId, consumerId, { ...requestRoute, requestId: randomUUID() }, providerKeys.public, request) };
  assert.equal((await invoke(consumer, second)).status, 200);
  assert.equal((await register(provider, rotatedProvider.public)).status, 200);
  assert.equal((await register(consumer, rotatedConsumer.public)).status, 200);
  assert.equal((await register(provider, providerKeys.public, keyRequest)).status, 409);
  assert.equal((await invoke(consumer, { ...post, messageId: randomUUID(), envelope: { ...envelope, requestId: randomUUID() } })).status, 404);
  const inbox = { kind: 'inbox', limit: 1 } as const;
  const delivery = await (await invoke(provider, inbox)).json() as Types['ServiceRelayMessagePage'];
  assert.deepEqual(delivery.items, [{ ...receipt, senderInstallationId: consumerId, senderKey: consumerKeys.public, envelope }]);
  assert.ok(delivery.nextCursor);
  assert.doesNotMatch(JSON.stringify(delivery), /private-app-fixture|Private consumer fixture|private-stage-fixture/);
  assert.deepEqual(await openServiceRelayMessage(messageId, consumerId, providerId, envelope, providerKeys), request);
  assert.equal(await openServiceRelayMessage(messageId, outsider.placement.spokeId, providerId, envelope, providerKeys), undefined);
  assert.equal(await openServiceRelayMessage(messageId, consumerId, providerId, envelope, rotatedProvider), undefined);
  assert.deepEqual(await (await invoke(outsider, inbox)).json(), { items: [] });
  assert.equal((await invoke(outsider, { ...inbox, cursor: delivery.nextCursor })).status, 400);
  const acknowledgment = { kind: 'acknowledgment', messageId, requestKey: randomUUID() } as const;
  assert.equal((await invoke(consumer, acknowledgment)).status, 404);
  assert.equal((await invoke(provider, acknowledgment)).status, 204);
  assert.equal((await invoke(provider, acknowledgment)).status, 204);
  const next = await (await invoke(provider, { ...inbox, cursor: delivery.nextCursor })).json() as Types['ServiceRelayMessagePage'];
  assert.deepEqual(next.items.map(({ id }) => id), [second.messageId]);
  assert.deepEqual(await openServiceRelayMessage(secondId, consumerId, providerId, next.items[0]!.envelope, providerKeys), request);
  assert.deepEqual(await (await invoke(consumer, post)).json(), receipt);

  await withdraw();
  assert.equal((await invoke(consumer, target)).status, 404);
  const freshId = randomUUID();
  const newEnvelope = await sealServiceRelayMessage(freshId, consumerId,
    { ...requestRoute, requestId: randomUUID(), recipientKeyId: rotatedProvider.public.id }, rotatedProvider.public, request);
  assert.equal((await invoke(consumer, { ...post, messageId: freshId, envelope: newEnvelope })).status, 404);
  assert.deepEqual(await (await invoke(consumer, post)).json(), receipt);

  const decisionId = randomUUID();
  const decisionRoute = { ...requestRoute, purpose: 'decision', recipientInstallationId: consumerId, recipientKeyId: consumerKeys.public.id } as const;
  const decision: ServiceRelayPayload = { purpose: 'decision', consumer: scope, decision: 'approve' };
  const reply = { kind: 'message', messageId: decisionId, requestKey: randomUUID(),
    envelope: await sealServiceRelayMessage(decisionId, providerId, decisionRoute, consumerKeys.public, decision) } as const;
  assert.equal((await invoke(outsider, reply)).status, 404);
  assert.equal((await invoke(provider, { ...reply, envelope: { ...reply.envelope, contractVersion: 'other' } })).status, 404);
  assert.equal((await invoke(provider, reply)).status, 200);
  assert.equal((await invoke(provider, { ...reply, messageId: randomUUID() })).status, 409);
  const delivered = await (await invoke(consumer, inbox)).json() as Types['ServiceRelayMessagePage'];
  assert.equal(delivered.items[0]?.id, decisionId);
  assert.deepEqual(delivered.items[0]?.senderKey, rotatedProvider.public);
  assert.deepEqual(await openServiceRelayMessage(decisionId, providerId, consumerId, delivered.items[0]!.envelope, consumerKeys), decision);

  return async () => {
    assert.equal((await invoke(consumer, inbox)).status, 404);
    assert.deepEqual(await (await invoke(provider, inbox)).json(), { items: [] });
    assert.equal((await invoke(provider, reply)).status, 404);
  };
}
