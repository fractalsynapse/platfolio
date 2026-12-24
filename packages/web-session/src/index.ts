import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { Pool, type PoolClient } from 'pg';

import { opaqueCredential, webHandoffSeconds, webSessionIdleSeconds, type Authorization, type Credentials, type RecentEnvironment } from './protocol.ts';
import type { SessionSubject } from './runner-continuation.ts';
export { opaqueCredential } from './protocol.ts';

type StoredSession = Credentials & { recentEnvironments?: RecentEnvironment[]; subject?: SessionSubject };
const recentLimit = 4;
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const authorizationId = (state: string, browser: string) => digest(state + ':' + browser);

type Kind = 'authorization' | 'session';
type EncryptedRow = { sealed: Buffer };

export interface SessionStoreOptions {
  connectionString: string;
  schema: string;
  key: string;
}

export function createSessionStore({ connectionString, schema, key }: SessionStoreOptions) {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(schema)) throw new Error('Invalid web session schema');
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Configure a 32-byte installation session key');
  const encryptionKey = Buffer.from(key, 'hex');
  const table = `"${schema}".web_session_records`;
  const signInTable = `"${schema}".workspace_domain_sign_in`;
  const pool = new Pool({ connectionString, max: 5, allowExitOnIdle: true, connectionTimeoutMillis: 5000,
    statement_timeout: 5000, lock_timeout: 5000, idle_in_transaction_session_timeout: 10_000 });
  pool.on('error', () => {});

  function seal(id: string, kind: Kind, data: object): Buffer {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', encryptionKey, nonce);
    cipher.setAAD(Buffer.from(id + ':' + kind));
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()]);
    return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]);
  }

  function open<T>(id: string, kind: Kind, sealed: Buffer): T {
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey, sealed.subarray(0, 12));
    decipher.setAAD(Buffer.from(id + ':' + kind));
    decipher.setAuthTag(sealed.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]).toString('utf8')) as T;
  }

  async function insert(id: string, kind: Kind, data: object, expiry: Date) {
    await pool.query(`INSERT INTO ${table} (id_hash, kind, expires_at, sealed) VALUES ($1, $2, $3, $4)`,
      [id, kind, expiry, seal(id, kind, data)]);
  }

  async function withActiveSession<T>(handle: string, visit: (client: PoolClient, id: string, session: StoredSession) => Promise<T>) {
    const id = digest(handle);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<EncryptedRow>(
        `SELECT sealed FROM ${table} WHERE id_hash = $1 AND kind = 'session' AND expires_at > now() FOR UPDATE`, [id]);
      const result = rows[0] ? await visit(client, id, open<StoredSession>(id, 'session', rows[0].sealed)) : undefined;
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async function updateSession(client: PoolClient, id: string, value: StoredSession) {
    await client.query(`UPDATE ${table} SET sealed = $2 WHERE id_hash = $1`, [id, seal(id, 'session', value)]);
  }

  return {
    async beginAuthorization(state: string, browser: string, flow: Authorization, expiry: Date) {
      await pool.query(
        `DELETE FROM ${table} WHERE id_hash IN (SELECT id_hash FROM ${table}
          WHERE expires_at <= CASE WHEN kind = 'session' THEN now() - make_interval(secs => $1) ELSE now() END
          ORDER BY expires_at LIMIT 100)`, [webHandoffSeconds]);
      await insert(authorizationId(state, browser), 'authorization', flow, expiry);
    },
    async takeAuthorization(state: string, browser: string): Promise<Authorization | undefined> {
      const id = authorizationId(state, browser);
      const { rows } = await pool.query<EncryptedRow>(
        `DELETE FROM ${table} WHERE id_hash = $1 AND kind = 'authorization' AND expires_at > now() RETURNING sealed`, [id]);
      return rows[0] ? open(id, 'authorization', rows[0].sealed) : undefined;
    },
    async create(credentials: Credentials, expiry: Date, domainBinding?: string, subject?: SessionSubject): Promise<string> {
      const handle = opaqueCredential();
      const id = digest(handle);
      const session: StoredSession = { ...credentials, ...(subject ? { subject } : {}) };
      if (domainBinding) {
        await pool.query(`WITH signed_in AS (
          INSERT INTO ${table} (id_hash, kind, expires_at, sealed) VALUES ($1, 'session', $2, $3)
        ) INSERT INTO ${signInTable} (binding) VALUES ($4)
          ON CONFLICT (singleton) DO UPDATE SET binding = EXCLUDED.binding`,
        [id, expiry, seal(id, 'session', session), domainBinding]);
      } else {
        await insert(id, 'session', session, expiry);
      }
      return handle;
    },
    async verifiedWorkspaceDomain(binding: string): Promise<boolean> {
      const result = await pool.query(`SELECT 1 FROM ${signInTable} WHERE binding = $1`, [binding]);
      return result.rows.length === 1;
    },
    async revoke(handle: string): Promise<Credentials | undefined> {
      const id = digest(handle);
      const { rows } = await pool.query<EncryptedRow>(
        `DELETE FROM ${table} WHERE id_hash = $1 AND kind = 'session' RETURNING sealed`, [id]);
      return rows[0] ? open(id, 'session', rows[0].sealed) : undefined;
    },
    active(handle: string, refresh: (previous: Credentials) => Promise<Credentials | undefined>) {
      return withActiveSession(handle, async (client, id, current) => {
        if (current.refreshAt > Date.now()) return current;
        const { recentEnvironments, subject, ...credentials } = current;
        const renewed = await refresh(credentials);
        if (!renewed) {
          await client.query(`DELETE FROM ${table} WHERE id_hash = $1`, [id]);
          return;
        }
        const updated = { ...renewed, ...(recentEnvironments && { recentEnvironments }), ...(subject && { subject }) };
        await updateSession(client, id, updated);
        return updated;
      });
    },
    async touch(handle: string, subject?: SessionSubject) {
      return await withActiveSession(handle, async (client, id, current) => {
        if (subject && !current.subject) await updateSession(client, id, { ...current, subject });
        await client.query(
          `UPDATE ${table} SET expires_at = GREATEST(expires_at, now() + make_interval(secs => $2))
            WHERE id_hash = $1`, [id, webSessionIdleSeconds]);
        return true;
      }) ?? false;
    },
    async expiredSubject(handle: string) {
      const id = digest(handle);
      const { rows } = await pool.query<EncryptedRow>(
        `SELECT sealed FROM ${table} WHERE id_hash = $1 AND kind = 'session' AND expires_at <= now()
          AND expires_at > now() - make_interval(secs => $2)`, [id, webHandoffSeconds]);
      if (rows[0]) return open<StoredSession>(id, 'session', rows[0].sealed).subject;
    },
    rememberEnvironment(handle: string, destination: RecentEnvironment) {
      return withActiveSession(handle, async (client, id, current) => {
        const previous = current.recentEnvironments ?? [];
        const matches = ({ teamId, appId, environment }: RecentEnvironment) => teamId === destination.teamId &&
          appId === destination.appId && environment === destination.environment;
        if (previous[0] && matches(previous[0])) return;
        const recentEnvironments = [destination, ...previous.filter((entry) => !matches(entry))].slice(0, recentLimit);
        await updateSession(client, id, { ...current, recentEnvironments });
      });
    },
    close: () => pool.end(),
  };
}
