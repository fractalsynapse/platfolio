import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { marketplaceCredentialDigest, marketplaceEnrollmentPlacement, marketplaceEnrollmentPath,
  spokeMarketplaceEnrollment, verifyMarketplaceAcquisition, verifyMarketplaceEnrollment, verifyServiceRelay, verifySharedServiceDiscovery,
  type ServiceRelayOperation } from '../src/marketplace-enrollment.ts';

test('fresh enrollment consent rotates the credential within the original spoke placement', () => {
  const secret = randomBytes(32).toString('base64url');
  const hub = 'https://hub.fixture.test';
  const placement = { hub, intentId: randomUUID(), spokeId: randomUUID(), hubTeamId: 'team-fixture', actorId: 'owner-fixture' };
  const worker = spokeMarketplaceEnrollment(marketplaceEnrollmentPlacement(secret, placement), hub);
  const consent = randomUUID();
  const now = 1_800_000_000_000;
  const first = verifyMarketplaceEnrollment(secret, hub, worker.proof(now), now);
  assert.equal(first?.intentId, placement.intentId);
  assert.equal(first?.registryDigest, marketplaceCredentialDigest(worker.credential));
  const proof = worker.proof(now, consent);
  const authorization = verifyMarketplaceEnrollment(secret, hub, proof, now);
  assert.equal(authorization?.reauthorizationId, consent);
  assert.equal(authorization?.intentId, placement.intentId);
  assert.equal(authorization?.spokeId, placement.spokeId);
  assert.equal(authorization?.registryDigest, marketplaceCredentialDigest(worker.credentialFor(consent)));
  assert.notEqual(authorization?.registryDigest, first?.registryDigest);
  assert.notEqual(worker.credentialFor(consent), worker.credentialFor(randomUUID()));
  assert.equal(verifyMarketplaceEnrollment(secret, hub, proof, now + 61_000), undefined);
  assert.equal(verifyMarketplaceEnrollment(secret, 'https://wrong.fixture.test', proof, now), undefined);
  const [header, signedPayload, signature] = proof.split('.') as [string, string, string];
  const modified = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(signedPayload, 'base64url').toString('utf8')),
    reauthorizationId: randomUUID(), aud: hub + marketplaceEnrollmentPath })).toString('base64url');
  assert.equal(verifyMarketplaceEnrollment(secret, hub, [header, modified, signature].join('.'), now), undefined);
});


test('a marketplace acquisition proof is bound to the spoke, exact purchase request, and bridge operation', () => {
  const secret = randomBytes(32).toString('base64url');
  const hub = 'https://hub.fixture.test';
  const placement = { hub, intentId: randomUUID(), spokeId: randomUUID(), hubTeamId: 'team-fixture', actorId: 'owner-fixture' };
  const worker = spokeMarketplaceEnrollment(marketplaceEnrollmentPlacement(secret, placement), hub);
  const selection = { releaseId: 'starter-web-0.1.2', orderId: randomUUID(), requestKey: randomUUID() };
  const renewal = randomUUID();
  const now = 1_800_000_000_000;
  const proof = worker.acquisitionProof(selection, renewal, now);
  const checked = verifyMarketplaceAcquisition(secret, hub, proof, selection, now);
  assert.equal(checked?.spokeId, placement.spokeId);
  assert.equal(checked?.registryDigest, marketplaceCredentialDigest(worker.credentialFor(renewal)));
  assert.equal(verifyMarketplaceEnrollment(secret, hub, proof, now), undefined);
  assert.equal(verifyMarketplaceAcquisition(secret, hub, worker.proof(now, renewal), selection, now), undefined);
  assert.equal(verifyMarketplaceAcquisition(secret, hub, proof, { ...selection, releaseId: 'different-release' }, now), undefined);
  assert.equal(verifyMarketplaceAcquisition(secret, hub, proof, { ...selection, orderId: randomUUID() }, now), undefined);
  assert.equal(verifyMarketplaceAcquisition(secret, hub, proof, { ...selection, requestKey: randomUUID() }, now), undefined);
  assert.equal(verifyMarketplaceAcquisition(secret, hub, proof, selection, now + 61_000), undefined);
});

test('a shared-service discovery proof binds the enrollment, hub origin, and exact search', () => {
  const secret = randomBytes(32).toString('base64url');
  const hub = 'https://hub.fixture.test';
  const placement = { hub, intentId: randomUUID(), spokeId: randomUUID(), hubTeamId: 'team-fixture', actorId: 'owner-fixture' };
  const worker = spokeMarketplaceEnrollment(marketplaceEnrollmentPlacement(secret, placement), hub);
  const now = 1_800_000_000_000;
  const renewal = randomUUID();
  const query = { capability: 'identity', serviceId: 'service-fixture', limit: 30, cursor: 'page-fixture', contractVersion: '1.0' };
  const proof = worker.sharedServiceDiscoveryProof(query, renewal, now);
  const checked = verifySharedServiceDiscovery(secret, hub, proof, query, now);
  assert.equal(checked?.spokeId, placement.spokeId);
  assert.equal(checked?.hubTeamId, placement.hubTeamId);
  assert.equal(checked?.registryDigest, marketplaceCredentialDigest(worker.credentialFor(renewal)));
  for (const [field, value] of Object.entries({ serviceId: 'other-service', capability: 'search', limit: 25, cursor: 'other-page', contractVersion: '2.0' })) {
    assert.equal(verifySharedServiceDiscovery(secret, hub, proof, { ...query, [field]: value }, now), undefined);
  }
  assert.equal(verifySharedServiceDiscovery(secret, 'https://wrong.fixture.test', proof, query, now), undefined);
  assert.equal(verifySharedServiceDiscovery(secret, hub, worker.proof(now, renewal), query, now), undefined);
  assert.equal(verifySharedServiceDiscovery(secret, hub, proof, query, now + 61_000), undefined);
});

test('each relay proof is bound to its exact payload, path, purpose, and enrollment', () => {
  const secret = randomBytes(32).toString('base64url');
  const hub = 'https://hub.fixture.test';
  const placement = { hub, intentId: randomUUID(), spokeId: randomUUID(), hubTeamId: 'team-fixture', actorId: 'owner-fixture' };
  const worker = spokeMarketplaceEnrollment(marketplaceEnrollmentPlacement(secret, placement), hub);
  const now = 1_800_000_000_000;
  const renewal = randomUUID();
  const messageId = randomUUID();
  const requestKey = randomUUID();
  const key = { id: 'fixture-key', algorithm: 'x25519-sealed-box-v1' as const, publicKey: randomBytes(32).toString('base64url') };
  const envelope = { purpose: 'request' as const, requestId: randomUUID(), serviceId: 'fixture-identity', contractVersion: '1.0',
    recipientInstallationId: randomUUID(), recipientKeyId: key.id, expiresAt: new Date(now + 150_000).toISOString(),
    ciphertext: randomBytes(64).toString('base64url') };
  const message = { kind: 'message', messageId, envelope, requestKey } as const;
  const operations: ServiceRelayOperation[] = [
    { kind: 'key', key, requestKey }, { kind: 'target', serviceId: envelope.serviceId, contractVersion: envelope.contractVersion },
    { kind: 'inbox', cursor: 'fixture-page', limit: 2 }, message, { kind: 'acknowledgment', messageId, requestKey },
  ];
  const changes: ServiceRelayOperation[] = [
    { kind: 'key', key: { ...key, publicKey: randomBytes(32).toString('base64url') }, requestKey },
    { kind: 'target', serviceId: 'different-service', contractVersion: '1.0' }, { kind: 'inbox', cursor: 'other-page', limit: 2 },
    { ...message, messageId: randomUUID() }, { kind: 'acknowledgment', messageId, requestKey: randomUUID() },
  ];
  for (const [index, operation] of operations.entries()) {
    const proof = worker.serviceRelayProof(operation, renewal, now);
    const grant = verifyServiceRelay(secret, hub, proof, operation, now);
    assert.equal(grant?.spokeId, placement.spokeId);
    assert.equal(grant?.registryDigest, marketplaceCredentialDigest(worker.credentialFor(renewal)));
    assert.equal(verifyServiceRelay(secret, hub, proof, changes[index]!, now), undefined);
    for (const other of operations.filter(({ kind }) => kind !== operation.kind)) {
      assert.equal(verifyServiceRelay(secret, hub, proof, other, now), undefined);
    }
    assert.equal(verifyServiceRelay(secret, 'https://different.fixture.test', proof, operation, now), undefined);
    assert.equal(verifyServiceRelay(secret, hub, proof, operation, now + 60_000), undefined);
  }
  const signed = worker.serviceRelayProof(message, renewal, now);
  for (const [field, value] of Object.entries(envelope)) {
    const changed = field === 'purpose' ? 'decision' : value + '-changed';
    assert.equal(verifyServiceRelay(secret, hub, signed, { ...message, envelope: { ...envelope, [field]: changed } }, now), undefined);
  }
});
