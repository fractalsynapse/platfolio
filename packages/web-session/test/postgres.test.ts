import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Pool } from 'pg';
import { createSessionStore, opaqueCredential } from '../src/index.ts';

const database = process.env.PLATFOLIO_DB_URL;
const future = () => new Date(Date.now() + 60_000);
const previous = { access: 'access-fixture', refresh: 'refresh-fixture', refreshAt: 0 };

test('login exchange, credential refresh, and revocation remain atomic in Postgres', { skip: !database }, async (t) => {
  assert.ok(database);
  const schema = 'web_session_test_' + randomUUID().replaceAll('-', '');
  const key = randomBytes(32).toString('hex');
  const pool = new Pool({ connectionString: database, options: '-c search_path=' + schema });
  const store = createSessionStore({ connectionString: database, schema, key });
  const other = createSessionStore({ connectionString: database, schema, key });
  t.after(async () => {
    await Promise.all([store.close(), other.close()]);
    await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await pool.end();
  });
  await pool.query(`CREATE SCHEMA "${schema}"`);
  await pool.query(await readFile(new URL('../../../db/migrations/005_web_sessions.sql', import.meta.url), 'utf8'));
  await pool.query(await readFile(new URL('../../../db/migrations/037_workspace_domain_sign_in.sql', import.meta.url), 'utf8'));

  const state = opaqueCredential();
  const browser = opaqueCredential();
  const flow = { verifier: opaqueCredential(), destination: '/dashboard/teams/team-a?tab=members' };
  await store.beginAuthorization(state, browser, flow, future());
  assert.equal(await other.takeAuthorization(state, opaqueCredential()), undefined);
  const claimed = await Promise.all([store.takeAuthorization(state, browser), other.takeAuthorization(state, browser)]);
  assert.deepEqual(claimed.filter(Boolean), [flow]);

  const handle = await store.create(previous, future());
  const { rows: [stored] } = await pool.query<{ id_hash: string; sealed: Buffer }>('SELECT id_hash, sealed FROM web_session_records');
  assert.ok(stored);
  assert.notEqual(stored.id_hash, handle);
  assert.doesNotMatch(stored.sealed.toString(), /access-fixture|refresh-fixture/);

  const renewed = { access: 'renewed-access', refresh: 'renewed-refresh', refreshAt: future().getTime() };
  let calls = 0;
  const refresh = async () => { calls++; return renewed; };
  assert.deepEqual(await Promise.all([store.active(handle, refresh), other.active(handle, refresh)]), [renewed, renewed]);
  assert.equal(calls, 1);

  const scoped = await store.create(previous, future());
  const production = { teamId: 'team-fixture', appId: 'app-fixture', environment: 'production' };
  const staging = { ...production, environment: 'staging' };
  await Promise.all([store.rememberEnvironment(scoped, production), other.rememberEnvironment(scoped, staging),
    other.active(scoped, async () => renewed)]);
  await store.rememberEnvironment(scoped, production);
  assert.deepEqual((await store.active(scoped, refresh))?.recentEnvironments, [production, staging]);
  assert.equal((await store.active(handle, refresh))?.recentEnvironments, undefined);
  for (const environment of ['review-one', 'review-two', 'review-three']) {
    await store.rememberEnvironment(scoped, { ...production, environment });
  }
  assert.deepEqual((await store.active(scoped, refresh))?.recentEnvironments?.map(({ environment }) => environment),
    ['review-three', 'review-two', 'review-one', 'production']);
  await store.revoke(scoped);
  await store.rememberEnvironment(scoped, staging);
  assert.equal(await store.active(scoped, refresh), undefined);

  const binding = randomBytes(32).toString('hex');
  const replacement = randomBytes(32).toString('hex');
  assert.equal(await store.verifiedWorkspaceDomain(binding), false);
  const signedIn = await store.create(previous, future(), binding);
  assert.equal(await other.verifiedWorkspaceDomain(binding), true);
  assert.equal(await other.verifiedWorkspaceDomain(replacement), false);
  await store.revoke(signedIn);
  assert.equal(await other.verifiedWorkspaceDomain(binding), true);
  await store.create(previous, future(), replacement);
  assert.equal(await other.verifiedWorkspaceDomain(binding), false);
  assert.equal(await other.verifiedWorkspaceDomain(replacement), true);
  assert.deepEqual(await other.revoke(handle), renewed);
  assert.equal(await store.active(handle, refresh), undefined);

  const expired = await store.create(previous, new Date(0));
  assert.equal(await store.active(expired, refresh), undefined);
  assert.equal(calls, 1);
});
