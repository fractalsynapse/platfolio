import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import { marketplaceListingTarget, type MarketplaceListingOperation, type spokeMarketplaceEnrollment } from '@platfolio/workspaces/marketplace-enrollment';
import { bindMarketplaceListingBridge } from '../../src/marketplace-listing-bridge.ts';

type Model = components['schemas'];
type Enrollment = ReturnType<typeof spokeMarketplaceEnrollment>;

export async function verifyListingDecisions(contract: ProductContract, store: Store, secret: string, origin: string,
  listingId: string, publisher: Enrollment, buyer: Enrollment, otherBuyer: Enrollment) {
  const buyerTeamId = buyer.hubTeamId;
  const routes = bindMarketplaceListingBridge(contract, store, secret, origin);
  function send(enrollment: Enrollment, operation: MarketplaceListingOperation,
    options: { signed?: MarketplaceListingOperation; wrongApproval?: boolean } = {}) {
    const { path } = marketplaceListingTarget(operation);
    const parameters = { listingId: operation.listingId, ...('buyerTeamId' in operation ? { buyerTeamId: operation.buyerTeamId } : {}) };
    const query = 'view' in operation ? { view: operation.view } : {};
    const method = 'decision' in operation ? 'PUT' : 'GET';
    const route = routes.find((item) => item.method === method && path === item.path.replace(':listingId', operation.listingId)
      .replace(':buyerTeamId', 'buyerTeamId' in operation ? operation.buyerTeamId : ''))!;
    const proof = enrollment.listingDecisionProof(options.signed ?? operation);
    const headers = new Headers({ authorization: 'Bearer ' + proof.grant });
    if (!('decision' in operation)) return route.request(new Request(origin + path, { headers }), { path: parameters, query });
    headers.set('content-type', 'application/json');
    headers.set('Idempotency-Key', operation.requestKey);
    return route.request(new Request(origin + path, { method, headers,
      body: JSON.stringify({ ...operation.decision, approvalProof: options.wrongApproval ? proof.grant : proof.approval }) }),
    { path: parameters, query });
  }
  const visibility = { kind: 'visibility-read', listingId } as const;
  const response = await send(publisher, visibility);
  assert.equal(response.status, 200);
  assert.equal((await send(buyer, visibility)).status, 404);
  const current = await response.json() as Model['MarketplaceListingVisibilityState'];
  const publish = { kind: 'visibility-write', listingId, requestKey: randomUUID(), decision: {
    planId: randomUUID(), expectedRevision: current.revision, digest: 'sha256:' + 'a'.repeat(64), state: 'published',
  } } as const;
  assert.equal((await send(publisher, publish, { wrongApproval: true })).status, 401);
  assert.equal((await send(publisher, { ...publish, decision: { ...publish.decision, state: 'retired' } }, { signed: publish })).status, 401);
  const result = await send(publisher, publish);
  assert.equal(result.status, 200);
  const published = await result.json();
  assert.deepEqual(await (await send(publisher, publish)).json(), published);
  assert.equal((await send(publisher, { ...publish, requestKey: randomUUID() })).status, 409);

  const grantView = { kind: 'coverage-read', listingId, buyerTeamId, view: 'publisher' } as const;
  const buyerView = { ...grantView, view: 'buyer' } as const;
  assert.equal((await send(buyer, grantView)).status, 404);
  assert.equal((await send(otherBuyer, buyerView)).status, 404);
  assert.equal((await send(publisher, buyerView, { signed: grantView })).status, 401);
  const grantState = await send(publisher, grantView);
  assert.equal(grantState.status, 200);
  const initial = await grantState.json() as Model['MarketplacePublisherCoverageState'];
  assert.equal(initial.coverage.state, 'pending');
  const decision = { kind: 'coverage-write', listingId, buyerTeamId, requestKey: randomUUID(), decision: {
    planId: randomUUID(), expectedRevision: initial.revision, digest: 'sha256:' + 'b'.repeat(64),
    action: 'grant', endsAt: new Date(Date.now() + 60_000).toISOString(),
  } } satisfies MarketplaceListingOperation;
  assert.equal((await send(buyer, decision)).status, 404);
  assert.equal((await send(publisher, { ...decision, buyerTeamId: otherBuyer.hubTeamId }, { signed: decision })).status, 401);
  const granted = await send(publisher, decision);
  assert.equal(granted.status, 200);
  const active = await granted.json() as Model['MarketplacePublisherCoverageState'];
  assert.equal(active.coverage.state, 'active');
  assert.deepEqual(await (await send(buyer, buyerView)).json(), active.coverage);
  assert.deepEqual(await (await send(publisher, decision)).json(), active);
  const { endsAt, ...fields } = decision.decision;
  const revoke = { ...decision, requestKey: randomUUID(), decision: { ...fields, planId: randomUUID(),
    action: 'revoke', expectedRevision: active.revision } } as const;
  const revoked = await send(publisher, revoke);
  assert.equal(revoked.status, 200);
  const final = await revoked.json() as Model['MarketplacePublisherCoverageState'];
  assert.equal(final.coverage.state, 'revoked');
  assert.equal((await send(publisher, decision)).status, 409);
  assert.equal((await store.recentAudit()).filter(({ action }) => action === 'marketplace.listing.coverage').length, 2);
  return { send, buyerView, grantView, revoke };
}
