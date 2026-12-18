import type { Pool } from 'pg';

type RunnerTransaction<T> = (document: unknown) => { result: T; document?: object; codeDigests?: string[] };

/** A runner journal update serializes with other changes in the same hub and team. */
export interface ServerRunnerStore {
  read(hub: string, team: string): Promise<unknown>;
  teamForCode(hub: string, verifier: string): Promise<string | undefined>;
  change<T>(hub: string, team: string, owner: string | undefined, action: RunnerTransaction<T>): Promise<T | undefined>;
}

export function memoryServerRunners(isOwner: (team: string, person: string) => Promise<boolean>): ServerRunnerStore {
  const entries = new Map<string, { document: object; codes: string[] }>();
  const key = (hub: string, team: string) => JSON.stringify([hub, team]);
  return {
    async read(hub, team) { return structuredClone(entries.get(key(hub, team))?.document); },
    async teamForCode(hub, verifier) {
      for (const [serialized, entry] of entries) {
        const [installation, team] = JSON.parse(serialized) as [string, string];
        if (installation === hub && entry.codes.includes(verifier)) return team;
      }
    },
    async change(hub, team, owner, action) {
      if (owner && !await isOwner(team, owner)) return;
      const state = entries.get(key(hub, team));
      const next = action(structuredClone(state?.document));
      if (next.document) entries.set(key(hub, team), { document: structuredClone(next.document), codes: next.codeDigests ?? [] });
      return next.result;
    },
  };
}

export function postgresServerRunners(pool: Pool, journal: string, members: string): ServerRunnerStore {
  return {
    async read(hub, team) {
      const { rows } = await pool.query<{ document: unknown }>(
        `SELECT document FROM ${journal} WHERE hub_id = $1 AND team_id = $2`, [hub, team]);
      return rows[0]?.document;
    },
    async teamForCode(hub, verifier) {
      const { rows } = await pool.query<{ team_id: string }>(
        `SELECT team_id FROM ${journal} WHERE hub_id = $1 AND code_digests @> ARRAY[$2]::text[] LIMIT 2`, [hub, verifier]);
      if (rows.length === 1) return rows[0]!.team_id;
    },
    async change(hub, team, owner, action) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        if (owner) {
          const membership = await client.query(
            `SELECT 1 FROM ${members} WHERE team_id = $1 AND person_id = $2 AND role = 'owner' FOR SHARE`, [team, owner]);
          if (!membership.rowCount) {
            await client.query('ROLLBACK');
            return;
          }
        }
        await client.query(`INSERT INTO ${journal}(hub_id, team_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [hub, team]);
        const { rows } = await client.query<{ document: unknown }>(
          `SELECT document FROM ${journal} WHERE hub_id = $1 AND team_id = $2 FOR UPDATE`, [hub, team]);
        const next = action(rows[0]?.document);
        if (next.document) await client.query(
          `UPDATE ${journal} SET document = $3::jsonb, code_digests = $4 WHERE hub_id = $1 AND team_id = $2`,
          [hub, team, JSON.stringify(next.document), next.codeDigests ?? []]);
        await client.query('COMMIT');
        return next.result;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
