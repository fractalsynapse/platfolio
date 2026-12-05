import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Pool } from 'pg';
import { applyMigrations, dropSchema } from '../src/migrations.ts';
import { PostgresStore } from '../src/postgres-store.ts';

const connectionString = process.env.PLATFOLIO_DB_URL ?? '';

function fixture() {
  const schema = `migration_${randomUUID().replaceAll('-', '')}`;
  const pool = new Pool({ connectionString });
  const store = new PostgresStore({ connectionString, schema });
  const cleanup = async () => {
    await Promise.all([store.close(), pool.end()]);
    await dropSchema(connectionString, schema);
  };
  return { schema, pool, store, cleanup };
}

test('simultaneous startup builds one clean schema and restart keeps stored data', { skip: !connectionString }, async (t) => {
  const { schema, pool, store, cleanup } = fixture();
  t.after(cleanup);
  const options = { connectionString, schema };
  const migrations = await readdir(new URL('../../../db/migrations/', import.meta.url));
  const expected = migrations.filter((file) => file.endsWith('.sql')).sort().map((file) => Number(file.slice(0, 3)));
  const runs = await Promise.all([applyMigrations(options), applyMigrations(options)]);
  assert.ok(expected.length > 0);
  assert.deepEqual(runs.map(({ at }) => at), [expected, expected]);
  assert.equal(runs.flatMap(({ applied }) => applied).length, expected.length);
  assert.equal(await store.ping(), true);
  const team = await store.createTeam({ name: 'retained-after-restart' });
  assert.ok(team.ok);
  const restart = await applyMigrations(options);
  assert.deepEqual(restart.applied, []);
  assert.equal(await store.ping(), true);
  const state = await pool.query(`SELECT name FROM "${schema}".teams WHERE id = $1`, [team.value.id]);
  assert.equal(state.rows[0]?.name, 'retained-after-restart');
});

test('the old migration ledger is refused before applying or exposing the store', { skip: !connectionString }, async (t) => {
  const { schema, pool, store, cleanup } = fixture();
  t.after(cleanup);
  await pool.query(`
    CREATE SCHEMA "${schema}";
    CREATE TABLE "${schema}".schema_migrations (version integer PRIMARY KEY, name text NOT NULL);
    INSERT INTO "${schema}".schema_migrations VALUES (1, '001_init.sql');
  `);
  assert.equal(await store.ping(), false);
  await assert.rejects(applyMigrations({ connectionString, schema }), /incompatible Platfolio migration ledger/);
  const history = await pool.query(`SELECT version, name FROM "${schema}".schema_migrations`);
  assert.deepEqual(history.rows, [{ version: 1, name: '001_init.sql' }]);
  const unexpected = await pool.query('SELECT to_regclass($1) AS relation', [`${schema}.teams`]);
  assert.equal(unexpected.rows[0]?.relation, null);
});

test('a failed migration batch rolls back and can be retried', { skip: !connectionString }, async (t) => {
  const { schema, pool, cleanup } = fixture();
  t.after(cleanup);
  const dir = await mkdtemp(join(tmpdir(), 'platfolio-migration-fixture-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, '001_fixture.sql'), 'CREATE TABLE example (id integer PRIMARY KEY);');
  await writeFile(join(dir, '002_fixture.sql'), 'ALTER TABLE missing ADD COLUMN label text;');
  await assert.rejects(applyMigrations({ connectionString, schema, dir }), /relation "missing" does not exist/);
  const state = await pool.query('SELECT to_regnamespace($1) AS schema', [schema]);
  assert.equal(state.rows[0]?.schema, null);
  await writeFile(join(dir, '002_fixture.sql'), 'ALTER TABLE example ADD COLUMN label text;');
  assert.deepEqual((await applyMigrations({ connectionString, schema, dir })).at, [1, 2]);
});
