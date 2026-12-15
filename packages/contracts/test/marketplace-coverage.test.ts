import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool, type PoolClient } from 'pg';
import { applyMigrations, dropSchema } from '../src/migrations.ts';
import { PostgresStore } from '../src/postgres-store.ts';

const database = process.env.PLATFOLIO_DB_URL;

test('publisher and paid coverage changes serialize new claims while existing receipts survive', { skip: !database }, async (t) => {
  const schema = 'coverage_race_' + randomUUID().replaceAll('-', '');
  await applyMigrations({ connectionString: database!, schema });
  const store = new PostgresStore({ connectionString: database!, schema });
  const observer = new Pool({ connectionString: database! });
  t.after(async () => {
    await Promise.all([store.close(), observer.end()]);
    await dropSchema(database!, schema);
  });

  const publisher = await store.createTeam({ name: 'publisher' });
  assert.ok(publisher.ok);
  const seller = publisher.value.id;
  const listing = await store.createMarketplacePlatform(seller, { slug: 'workbench', title: 'Workbench', variant: 'hosted-application' });
  assert.ok(listing.ok);
  const platformId = listing.value.id;
  const original = { platformId, version: '1.0.0', descriptorDigest: 'a'.repeat(64) };
  const successor = { platformId, version: '1.1.0', descriptorDigest: 'b'.repeat(64) };
  const later = { platformId, version: '1.2.0', descriptorDigest: 'c'.repeat(64) };
  const request = { requestId: randomUUID(), offerId: randomUUID(), revision: 1, purpose: 'purchase' as const };
  assert.ok((await store.saveMarketplaceOfferRevision({ id: request.offerId, revision: 1, sellerTeamId: seller,
    offer: { kind: 'release', release: original, title: listing.value.title, available: true,
      price: { amountMinor: 1000, currency: 'USD' }, maintenanceDays: 30 },
  }, 'fixture-publisher')).ok);

  async function buyer(name: string) {
    const created = await store.createTeam({ name });
    assert.ok(created.ok);
    const team = created.value.id;
    const installation = randomUUID();
    const enrollment = randomUUID();
    const registryDigest = 'd'.repeat(64);
    const expires = new Date(Date.now() + 60_000).toISOString();
    assert.ok(await store.issueMarketplaceEnrollment(team, installation, enrollment, expires));
    assert.ok(await store.redeemMarketplaceEnrollment(installation, enrollment, registryDigest, new Date().toISOString()));
    return { team, claim: (release: typeof original) => store.acquireMarketplacePlatformRelease(installation, registryDigest, release, true) };
  }

  async function claimDuringDecision(team: string, change: (client: PoolClient) => Promise<unknown>,
    claim: () => ReturnType<typeof store.acquireMarketplacePlatformRelease>) {
    const client = await observer.connect();
    let decisionCommitted = false;
    let admission: ReturnType<typeof store.acquireMarketplacePlatformRelease> | undefined;
    try {
      await client.query('BEGIN');
      await client.query(`SELECT id FROM "${schema}".teams WHERE id = $1 FOR NO KEY UPDATE`, [team]);
      await change(client);
      admission = claim();
      let waiting = false;
      for (let attempt = 0; attempt < 80 && !waiting; attempt++) {
        await client.query('SELECT pg_stat_clear_snapshot()');
        const query = await client.query(`SELECT 1 FROM pg_stat_activity
          WHERE pid <> pg_backend_pid() AND wait_event_type = 'Lock' AND strpos(query, $1) > 0`, [schema]);
        waiting = query.rowCount === 1;
        if (!waiting) await delay(25);
      }
      assert.ok(waiting, 'a new covered claim waits for the change to the buyer’s coverage');
      await client.query('COMMIT');
      decisionCommitted = true;
      assert.equal(await admission, undefined);
    } finally {
      try { if (!decisionCommitted) await client.query('ROLLBACK'); }
      finally { client.release(); }
      await admission;
    }
  }

  const complimentary = await buyer('complimentary');
  assert.ok(await store.setMarketplaceMaintenance(seller, platformId, complimentary.team, '2099-01-01T00:00:00Z'));
  const originalGrantReceipt = await complimentary.claim(original);
  assert.ok(originalGrantReceipt);
  await claimDuringDecision(complimentary.team, (client) => client.query(
    `UPDATE "${schema}".marketplace_maintenance SET eligible_through = clock_timestamp()
     WHERE platform_id = $1 AND buyer_team_id = $2`, [platformId, complimentary.team]), () => complimentary.claim(successor));
  assert.deepEqual(await complimentary.claim(original), originalGrantReceipt);

  const paid = await buyer('paid');
  const started = await store.beginMarketplaceCheckout(paid.team, request, 'fixture-buyer');
  assert.ok(started.ok && started.value.state === 'order');
  const orderId = started.value.order.id;
  const event = { orderId, sessionRef: 'fixture-session', paymentRef: 'fixture-payment', amountMinor: 1000,
    currency: 'USD', paidAt: new Date().toISOString(), status: 'paid' as const };
  assert.ok((await store.recordMarketplaceCheckoutSession(paid.team, orderId, event.sessionRef)).ok);
  assert.ok((await store.recordMarketplacePayment(paid.team, orderId, event)).ok);
  const fulfilled = await store.fulfillMarketplaceOrder(paid.team, orderId);
  assert.ok(fulfilled.ok && fulfilled.value.fulfillment.state === 'fulfilled');
  assert.ok(await store.setMarketplaceMaintenance(seller, platformId, paid.team, '2099-01-01T00:00:00Z'));
  assert.ok(await store.setMarketplaceMaintenance(seller, platformId, paid.team, '2000-01-01T00:00:00Z'));
  const successorPaidReceipt = await paid.claim(successor);
  assert.ok(successorPaidReceipt, 'ending the complimentary grant preserves paid coverage');

  await claimDuringDecision(paid.team, (client) => client.query(
    `UPDATE "${schema}".marketplace_orders SET record = jsonb_set(record, '{payment}', '"refunded"')
     WHERE buyer_team_id = $1 AND id = $2`, [paid.team, orderId]), () => paid.claim(later));
  assert.deepEqual(await paid.claim(original), fulfilled.value.fulfillment.receipt);
  assert.deepEqual(await paid.claim(successor), successorPaidReceipt);
});
