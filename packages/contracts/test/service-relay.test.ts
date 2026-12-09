import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Pool } from 'pg';
import type { Store } from '../src/persistence.ts';
import { MemoryStore } from '../src/memory-store.ts';
import { PostgresStore } from '../src/postgres-store.ts';
import { postgresServiceRelay } from '../src/postgres-service-relay.ts';
import { applyMigrations, dropSchema } from '../src/migrations.ts';
import { createServiceRelayKey, openServiceRelayMessage, sealServiceRelayMessage } from '../src/service-relay-crypto.ts';
import type { ServiceRelay } from '../src/service-relay.ts';

async function enroll(store: Store, label: string, now: number) {
  const owner = await store.resolvePerson({ issuer: 'https://identity.fixture.test', subject: label });
  assert.ok(owner.ok);
  const team = await store.seedInstallationTeam({ id: 'team-' + label, name: label, displayName: label, personId: owner.value.person.id });
  assert.ok(team.ok);
  const spokeId = randomUUID();
  const registryDigest = randomBytes(32).toString('hex');
  const hubTeamId = team.value.id;
  assert.ok(await store.issueMarketplaceEnrollment(hubTeamId, spokeId, 'one-time-fixture', new Date(now + 60_000).toISOString()));
  assert.ok(await store.redeemMarketplaceEnrollment(spokeId, 'one-time-fixture', registryDigest, new Date(now).toISOString()));
  return { spokeId, registryDigest, hubTeamId };
}

async function verifyRelay(store: Store, relay: ServiceRelay, clock: { now: number }, reconnect: () => ServiceRelay,
  confirmCleared?: (ids: string[]) => Promise<void>) {
  const [provider, consumer] = await Promise.all([enroll(store, 'provider', clock.now), enroll(store, 'consumer', clock.now)]);
  const [providerKey, consumerKey] = await Promise.all([createServiceRelayKey(), createServiceRelayKey()]);
  const serviceId = 'shared-identity-fixture';
  const contractVersion = '1.0';
  assert.equal((await store.serviceAdvertisements.publish(provider, { serviceId, name: 'Shared Identity fixture', version: contractVersion,
    description: 'A supported platform contract', capability: 'oidc', audience: 'public', availability: 'connect_running' })).status, 'published');
  assert.equal((await relay.register(provider, providerKey.public, randomUUID())).status, 'registered');
  assert.equal((await relay.register(consumer, consumerKey.public, randomUUID())).status, 'registered');

  async function send() {
    const id = randomUUID();
    const key = randomUUID();
    const route = { purpose: 'request', requestId: randomUUID(), serviceId, contractVersion, recipientInstallationId: provider.spokeId,
      recipientKeyId: providerKey.public.id, expiresAt: new Date(clock.now + 40_000).toISOString() } as const;
    const payload = { purpose: 'request', consumer: { installationId: consumer.spokeId, teamId: 'local-team', appId: 'local-app', environment: 'staging' },
      teamName: 'Team', appName: 'App' } as const;
    const envelope = await sealServiceRelayMessage(id, consumer.spokeId, route, providerKey.public, payload);
    const receipt = await relay.send(consumer, id, envelope, key);
    assert.equal(receipt.status, 'accepted');
    return { id, key, envelope, payload, receipt };
  }

  const [received, aging] = await Promise.all([send(), send()]);
  assert.equal((await store.serviceAdvertisements.withdraw(provider, serviceId))?.serviceId, serviceId);
  const restarted = reconnect();
  assert.equal(await restarted.target(consumer, serviceId, contractVersion), undefined);
  const inbox = await restarted.inbox(provider, undefined, 10);
  assert.equal(inbox?.length, 2);
  assert.ok(inbox?.some(({ id, envelope }) => id === received.id && envelope.ciphertext === received.envelope.ciphertext));
  const changedScope = { ...received.envelope, expiresAt: new Date(clock.now + 45_000).toISOString() };
  assert.equal(await openServiceRelayMessage(received.id, consumer.spokeId, provider.spokeId, changedScope, providerKey, clock.now), undefined);
  assert.deepEqual(await openServiceRelayMessage(received.id, consumer.spokeId, provider.spokeId, received.envelope, providerKey, clock.now), received.payload);
  assert.equal(await restarted.acknowledge(provider, received.id), true);
  await confirmCleared?.([received.id]);
  clock.now += 60_000;
  assert.deepEqual(await restarted.inbox(provider, undefined, 10), []);
  await restarted.expire();
  await confirmCleared?.([received.id, aging.id]);
  assert.deepEqual(await restarted.send(consumer, aging.id, aging.envelope, aging.key), aging.receipt);
  assert.deepEqual(await restarted.send(consumer, received.id, received.envelope, received.key), received.receipt);
  assert.equal((await restarted.send(consumer, received.id, changedScope, received.key)).status, 'conflict');
}

test('the relay expires and acknowledges payloads while retaining exact receipts', async () => {
  const clock = { now: Date.now() };
  const store = new MemoryStore({ now: () => new Date(clock.now).toISOString() });
  try { await verifyRelay(store, store.serviceRelay, clock, () => store.serviceRelay); }
  finally { await store.close(); }
});

const connectionString = process.env.PLATFOLIO_DB_URL;
test('PostgreSQL removes acknowledged and expired ciphertext and preserves the receipt across instances', { skip: !connectionString }, async () => {
  const schema = 'relay_' + randomUUID().replaceAll('-', '');
  await applyMigrations({ connectionString: connectionString!, schema });
  const store = new PostgresStore({ connectionString: connectionString!, schema });
  const pool = new Pool({ connectionString });
  const q = (table: string) => `"${schema}"."${table}"`;
  const tables = { messages: q('hub_service_relay_messages'), keys: q('hub_service_relay_keys'),
    links: q('marketplace_links'), advertisements: q('hub_service_advertisements') };
  const clock = { now: Date.now() };
  const connect = () => postgresServiceRelay(pool, tables, () => clock.now);
  try {
    await verifyRelay(store, connect(), clock, connect, async (ids) => {
      const { rows } = await pool.query(`SELECT ciphertext, intent_digest FROM ${tables.messages} WHERE id = ANY($1::text[])`, [ids]);
      assert.equal(rows.length, ids.length);
      for (const { ciphertext, intent_digest } of rows) {
        assert.equal(ciphertext, null);
        assert.match(intent_digest, /^[a-f\d]{64}$/);
      }
    });
  } finally { await Promise.all([store.close(), pool.end()]); await dropSchema(connectionString!, schema); }
});
