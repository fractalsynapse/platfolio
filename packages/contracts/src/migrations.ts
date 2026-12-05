import fs from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';

export interface MigrateOptions {
  connectionString: string;
  schema?: string;
  dir?: string;
  createSchema?: boolean;
}

const SCHEMA_NAME = /^[a-z_][a-z0-9_]{0,62}$/;
const defaultDirectory = path.resolve(import.meta.dirname, '../../../db/migrations');

export function safeSchema(candidate: string | undefined, fallback = 'platfolio'): string {
  return candidate && SCHEMA_NAME.test(candidate) ? candidate : fallback;
}

export interface MigrateResult {
  applied: { version: number; file: string }[];
  skipped: number[];
  at: number[];
}

interface MigrationRecord {
  version: number;
  name: string;
}

async function readMigrationHistory(dir: string): Promise<MigrationRecord[]> {
  const files = (await fs.readdir(dir)).filter((name) => name.endsWith('.sql')).sort();
  if (files.length === 0) throw new Error('no Platfolio migrations found');
  return files.map((name, index) => {
    const version = Number(name.match(/^(\d{3})_[a-z0-9_]+\.sql$/)?.[1]);
    if (version !== index + 1) throw new Error(`invalid Platfolio migration order at ${name}`);
    return { version, name };
  });
}

function matchesPrefix(expected: readonly MigrationRecord[], applied: readonly MigrationRecord[]): boolean {
  return applied.every(({ version, name }, index) =>
    expected[index]?.version === version && expected[index]?.name === name);
}

let shippedHistory: Promise<MigrationRecord[]> | undefined;

export async function migrationLedgerIsCurrent(applied: readonly MigrationRecord[]): Promise<boolean> {
  const expected = await (shippedHistory ??= readMigrationHistory(defaultDirectory));
  return applied.length === expected.length && matchesPrefix(expected, applied);
}

export async function applyMigrations(options: MigrateOptions): Promise<MigrateResult> {
  const schema = safeSchema(options.schema);
  const dir = options.dir ?? defaultDirectory;
  const migrations = await readMigrationHistory(dir);
  const pool = new Pool({ connectionString: options.connectionString, statement_timeout: 30_000 });
  const client = await pool.connect().catch(async (error: unknown) => {
    await pool.end();
    throw error;
  });
  try {
    await client.query('BEGIN');
    // The lock covers schema creation, so concurrent startups agree even before the ledger exists.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', ['platfolio.migrations', schema]);
    if (options.createSchema !== false) await client.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
    await client.query(`SET LOCAL search_path TO "${schema}"`);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (version integer PRIMARY KEY, name text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
    const { rows } = await client.query<MigrationRecord>('SELECT version, name FROM schema_migrations ORDER BY version');
    if (!matchesPrefix(migrations, rows)) {
      throw new Error('incompatible Platfolio migration ledger. Configure a fresh database schema for this baseline.');
    }
    const applied: MigrateResult['applied'] = [];
    for (const { version, name } of migrations.slice(rows.length)) {
      const sql = await fs.readFile(path.join(dir, name), 'utf8');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (version, name) VALUES ($1, $2)', [version, name]);
      applied.push({ version, file: name });
    }
    await client.query('COMMIT');
    return { applied, skipped: rows.map(({ version }) => version), at: migrations.map(({ version }) => version) };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

/** Drop one disposable integration schema. */
export async function dropSchema(connectionString: string, schema: string): Promise<void> {
  const pool = new Pool({ connectionString });
  try {
    await pool.query(`DROP SCHEMA IF EXISTS "${safeSchema(schema, 'unused')}" CASCADE`);
  } finally {
    await pool.end();
  }
}
