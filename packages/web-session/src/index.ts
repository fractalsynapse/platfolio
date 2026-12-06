import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { Pool } from 'pg';

export type Authorization = { verifier: string; destination: string };
export type Credentials = { access: string; refresh: string; refreshAt: number };

export const opaqueCredential = () => randomBytes(32).toString('base64url');
export const isOpaqueCredential = (value: string | undefined): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(value);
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

  return {
    async beginAuthorization(state: string, browser: string, flow: Authorization, expiry: Date) {
      await pool.query(
        `DELETE FROM ${table} WHERE id_hash IN (SELECT id_hash FROM ${table}
          WHERE expires_at <= now() ORDER BY expires_at LIMIT 100)`);
      await insert(authorizationId(state, browser), 'authorization', flow, expiry);
    },
    async takeAuthorization(state: string, browser: string): Promise<Authorization | undefined> {
      const id = authorizationId(state, browser);
      const { rows } = await pool.query<EncryptedRow>(
        `DELETE FROM ${table} WHERE id_hash = $1 AND kind = 'authorization' AND expires_at > now() RETURNING sealed`, [id]);
      return rows[0] ? open(id, 'authorization', rows[0].sealed) : undefined;
    },
    async create(credentials: Credentials, expiry: Date, domainBinding?: string): Promise<string> {
      const handle = opaqueCredential();
      const id = digest(handle);
      if (domainBinding) {
        await pool.query(`WITH signed_in AS (
          INSERT INTO ${table} (id_hash, kind, expires_at, sealed) VALUES ($1, 'session', $2, $3)
        ) INSERT INTO ${signInTable} (binding) VALUES ($4)
          ON CONFLICT (singleton) DO UPDATE SET binding = EXCLUDED.binding`,
        [id, expiry, seal(id, 'session', credentials), domainBinding]);
      } else {
        await insert(id, 'session', credentials, expiry);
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
    async active(handle: string, refresh: (previous: Credentials) => Promise<Credentials | undefined>) {
      const id = digest(handle);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const { rows } = await client.query<EncryptedRow>(
          `SELECT sealed FROM ${table} WHERE id_hash = $1 AND kind = 'session' AND expires_at > now() FOR UPDATE`, [id]);
        let current = rows[0] ? open<Credentials>(id, 'session', rows[0].sealed) : undefined;
        if (current && current.refreshAt <= Date.now()) {
          current = await refresh(current);
          if (current) await client.query(`UPDATE ${table} SET sealed = $2 WHERE id_hash = $1`, [id, seal(id, 'session', current)]);
          else await client.query(`DELETE FROM ${table} WHERE id_hash = $1`, [id]);
        }
        await client.query('COMMIT');
        return current;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}
