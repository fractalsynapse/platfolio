import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { marketplaceCredentialDigest, marketplaceEnrollmentPlacement, marketplaceEnrollmentPath,
  spokeMarketplaceEnrollment, verifyMarketplaceEnrollment } from '../src/marketplace-enrollment.ts';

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
