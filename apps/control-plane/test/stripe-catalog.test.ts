import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MarketplaceOfferRevision } from '@platfolio/contracts';
import { stripeCatalog } from '../src/stripe-catalog.ts';

const offer: MarketplaceOfferRevision = {
  id: '30a20423-49da-44f0-a5b1-c3a730c0a723', sellerTeamId: 'seller', revision: 2,
  offer: { kind: 'release', title: 'Shared service', available: true, releaseAccessOnly: true,
    maintenanceDays: 1, price: { amountMinor: 100, currency: 'USD' },
    release: { platformId: 'platform-fixture', version: '1.0.0', descriptorDigest: 'a'.repeat(64) } },
};
const lookup = `platfolio_${offer.id}_r2`;

test('published Stripe offers create a reusable platform product and recover the same price', async () => {
  const writes: string[] = [];
  let product: object | undefined;
  let price: object | undefined;
  const sync = stripeCatalog(async (path, input) => {
    const url = new URL(path, 'https://api.stripe.test/');
    if (!input) {
      if (url.pathname === '/prices') {
        assert.equal(url.searchParams.get('lookup_keys[]'), lookup);
        return { data: price ? [price] : [], has_more: false };
      }
      if (url.pathname.startsWith('/products/')) return url.pathname === '/products/search'
        ? { data: [], has_more: false } : product;
      assert.equal(url.searchParams.get('ids[]'), 'prod_platfolio_platform-fixture');
      return { data: product ? [product] : [], has_more: false };
    }
    writes.push(path);
    if (path === 'products') {
      assert.equal(input.get('metadata[platfolio_platform]'), 'platform-fixture');
      product = { id: input.get('id'), active: true, livemode: true, metadata: { platfolio_platform: 'platform-fixture' } };
      return product;
    }
    assert.equal(path, 'prices');
    assert.equal(input.get('lookup_key'), lookup);
    price = { id: 'price_Catalog', product: input.get('product'), active: true, livemode: true,
      lookup_key: lookup, currency: 'usd', unit_amount: 100, billing_scheme: 'per_unit', type: 'one_time' };
    throw new Error('Stripe committed the price before the response was lost');
  }, true);
  assert.equal(await sync(offer), 'price_Catalog');
  assert.equal(await sync(offer), 'price_Catalog');
  assert.deepEqual(writes, ['products', 'prices']);
});

test('existing Stripe prices are adopted only when their reviewed terms and mode match', async () => {
  let amount = 100;
  let live = true;
  const sync = stripeCatalog(async (path, input) => {
    assert.equal(input, undefined);
    if (path.startsWith('prices?')) return { data: [{ id: 'price_Existing', product: 'prod_Existing', active: true,
      livemode: live, lookup_key: lookup, currency: 'usd', unit_amount: amount, billing_scheme: 'per_unit', type: 'one_time' }], has_more: false };
    assert.equal(path, 'products/prod_Existing');
    return { id: 'prod_Existing', active: true, livemode: true, metadata: { platfolio_offer: offer.id } };
  }, true);
  assert.equal(await sync(offer), 'price_Existing');
  amount = 101;
  await assert.rejects(sync(offer), /approved offer revision/);
  amount = 100;
  live = false;
  await assert.rejects(sync(offer), /approved offer revision/);
});
