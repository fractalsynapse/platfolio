import type { Pool, PoolClient } from 'pg';
import {
  integrationReleaseId, integrationScopeKey, integrationPublication, nextIntegrationRevision, reviewIntegrationSubmission,
  sameCandidateEvidence, sameIntegrationChange, sameIntegrationDecision, sameIntegrationSubmission,
  type IntegrationDecision, type IntegrationSubmission, type IntegrationValidation,
  type IntegrationRelease, type IntegrationRevision, type IntegrationScope, type IntegrationState, type IntegrationSwitch,
  type IntegrationSwitchResult, type PublishedIntegrationRelease,
} from './integration-state.ts';
import type { IntegrationPackageEvidence } from './runtime-integration.ts';

export function postgresIntegrationState(pool: Pool, tables: {
  artifacts: string; publications: string; revisions: string; validations: string; submissions: string; decisions: string;
}): IntegrationState {
  const { artifacts, publications, revisions, validations, submissions, decisions } = tables;
  const publicationProjection = 'a.id, a.evidence, p.placement, p.publisher, p.published_at AS "publishedAt"';
  const publicRelease = (row: Omit<PublishedIntegrationRelease, 'publishedAt'> & { publishedAt: Date }) =>
    ({ ...row, publishedAt: row.publishedAt.toISOString() });
  type PublicationRow = Parameters<typeof publicRelease>[0];
  async function current(scope: IntegrationScope, packageName: string, query: Pool | PoolClient = pool) {
    return (await query.query<{ observation: IntegrationRevision }>(
      `SELECT observation FROM ${revisions} WHERE scope_key=$1 AND package_name=$2 ORDER BY revision DESC LIMIT 1`,
      [integrationScopeKey(scope), packageName],
    )).rows[0]?.observation;
  }
  async function release(id: string, query: Pool | PoolClient = pool): Promise<IntegrationRelease | undefined> {
    const row = (await query.query<IntegrationRelease>(
      `SELECT id, evidence, candidate FROM ${artifacts} WHERE id=$1`, [id])).rows[0];
    if (!row) return;
    const { candidate, ...release } = row;
    return candidate ? { ...release, candidate } : release;
  }
  async function candidateAdmission(id: string, client?: PoolClient) {
    const { rowCount } = await (client ?? pool).query(
      `SELECT id FROM ${submissions} WHERE release_id=$1 AND record->'release' ? 'candidate'
        AND record->>'status'='admitted' ${client ? 'FOR SHARE' : ''}`, [id]);
    return Boolean(rowCount);
  }
  async function publication(id: string, client?: PoolClient) {
    const { rows } = await (client ?? pool).query<PublicationRow>(
      `SELECT ${publicationProjection} FROM ${publications} p JOIN ${artifacts} a ON a.id=p.release_id
       WHERE p.release_id=$1 AND a.candidate IS NULL AND p.withdrawn_at IS NULL ${client ? 'FOR SHARE OF p' : ''}`, [id]);
    return rows[0] && publicRelease(rows[0]);
  }
  async function apply(client: PoolClient, change: IntegrationSwitch): Promise<IntegrationSwitchResult> {
    const key = integrationScopeKey(change.scope);
    // Serialize even the first revision, when there is no row to lock.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 290288))',
      [JSON.stringify([tables.revisions, key, change.package])]);
    const saved = (await client.query<{ intent: IntegrationSwitch; observation: IntegrationRevision }>(
      `SELECT intent, observation FROM ${revisions} WHERE change_id=$1`, [change.changeId],
    )).rows[0];
    if (saved) return sameIntegrationChange(change, saved.intent)
      ? { kind: 'replayed', revision: saved.observation } : { kind: 'stale' };
    if (change.expectedDefaultChangeId) {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 290288))',
        [JSON.stringify([tables.revisions, 'workspace', change.package])]);
      const defaults = await current({ kind: 'workspace' }, change.package, client);
      if (defaults?.changeId !== change.expectedDefaultChangeId) return { kind: 'stale' };
    }
    const selected = await release(change.releaseId, client);
    if (!selected) return { kind: 'inadmissible' };
    const approved = change.installationRole === 'hub' ? await publication(change.releaseId, client) : undefined;
    const prior = await current(change.scope, change.package, client);
    const timestamp = (await client.query<{ now: Date }>('SELECT now()')).rows[0]!.now.toISOString();
    const result = nextIntegrationRevision(change, prior, selected, approved, timestamp,
      selected.candidate ? await candidateAdmission(selected.id, client) : false);
    if (result.kind !== 'changed') return result;
    const revision = result.revision;
    const inserted = await client.query(
      `INSERT INTO ${revisions} (scope_key, package_name, revision, release_id, change_id, intent, observation)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (change_id) DO NOTHING`,
      [key, revision.package, revision.revision, revision.releaseId, revision.changeId, change, revision],
    );
    return inserted.rowCount === 1 ? result : { kind: 'stale' };
  }
  async function transaction<T>(operation: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await operation(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
  return {
    async retain(artifact, candidate) {
      const id = integrationReleaseId(artifact.evidence);
      const { name, version } = artifact.evidence.manifest;
      await pool.query(
        `INSERT INTO ${artifacts} (id, package_name, package_version, evidence, tarball, bundle, candidate)
         VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`,
        [id, name, version, artifact.evidence, Buffer.from(artifact.tarball), Buffer.from(artifact.bundle), candidate ?? null],
      );
      const retained = await release(id);
      if (!retained || !sameCandidateEvidence(retained.candidate, candidate)) {
        throw new Error('The retained integration identity is bound to different evidence');
      }
      return retained;
    },
    async artifact(id) {
      return (await pool.query<{ evidence: IntegrationPackageEvidence; tarball: Buffer; bundle: Buffer }>(
        `SELECT evidence, tarball, bundle FROM ${artifacts} WHERE id=$1`, [id],
      )).rows[0];
    },
    release,
    publication,
    candidateAdmission,
    async admittedCandidates(installationId, teamId, after, limit) {
      const { rows } = await pool.query<IntegrationRelease>(
        `SELECT a.id, a.evidence, a.candidate FROM ${artifacts} a
         WHERE a.candidate->>'installationId'=$1 AND a.candidate->>'teamId'=$2
         AND ($3::text IS NULL OR a.id>$3) AND EXISTS (
           SELECT 1 FROM ${submissions} WHERE release_id=a.id AND record->'release' ? 'candidate' AND record->>'status'='admitted')
         ORDER BY a.id LIMIT $4`, [installationId, teamId, after ?? null, limit]);
      return rows;
    },
    async catalogPackages() {
      const { rows } = await pool.query<PublicationRow>(
        `SELECT DISTINCT ON (a.package_name) ${publicationProjection}
         FROM ${publications} p JOIN ${artifacts} a ON a.id=p.release_id
         WHERE a.candidate IS NULL AND p.withdrawn_at IS NULL ORDER BY a.package_name, p.published_at DESC, a.id`);
      return rows.map(publicRelease);
    },
    async retainPublication(release) {
      await pool.query(
        `INSERT INTO ${publications} (release_id, publisher, placement, published_at) SELECT id, $2, $3, $4 FROM ${artifacts} WHERE id=$1 AND candidate IS NULL
         ON CONFLICT DO NOTHING`, [release.id, release.publisher, release.placement, release.publishedAt],
      );
    },
    async catalog(name, after, limit) {
      const { rows } = await pool.query<PublicationRow>(
        `SELECT ${publicationProjection} FROM ${publications} p JOIN ${artifacts} a ON a.id=p.release_id
         WHERE a.package_name=$1 AND ($2::text IS NULL OR a.id>$2) AND a.candidate IS NULL AND p.withdrawn_at IS NULL
         ORDER BY a.id LIMIT $3`, [name, after ?? null, limit]);
      return rows.map(publicRelease);
    },
    current,
    async list(scope) {
      const { rows } = await pool.query<{ observation: IntegrationRevision }>(
        `SELECT DISTINCT ON (package_name) observation FROM ${revisions} WHERE scope_key=$1 ORDER BY package_name, revision DESC`,
        [integrationScopeKey(scope)]);
      return rows.map(row => row.observation);
    },
    switch: change => transaction(client => apply(client, change)),
    async applied(change) {
      const row = (await pool.query<{ intent: IntegrationSwitch; observation: IntegrationRevision }>(
        `SELECT intent, observation FROM ${revisions} WHERE change_id=$1`, [change.changeId],
      )).rows[0];
      return row && sameIntegrationChange(change, row.intent) ? row.observation : undefined;
    },
    async recorded(scope, name, revision) {
      return (await pool.query<{ observation: IntegrationRevision }>(
        `SELECT observation FROM ${revisions} WHERE scope_key=$1 AND package_name=$2 AND revision=$3`,
        [integrationScopeKey(scope), name, revision],
      )).rows[0]?.observation;
    },
    async validate(record) {
      await pool.query(
        `INSERT INTO ${validations} (id, team_id, actor_id, request_key, release_id, record)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
        [record.id, record.teamId, record.actorId, record.requestKey, record.releaseId, record],
      );
      const prior = (await pool.query<{ record: IntegrationValidation }>(
        `SELECT record FROM ${validations} WHERE team_id=$1 AND actor_id=$2 AND request_key=$3`,
        [record.teamId, record.actorId, record.requestKey],
      )).rows[0]?.record;
      return prior?.releaseId === record.releaseId ? prior : undefined;
    },
    async validation(id, teamId, actorId) {
      return (await pool.query<{ record: IntegrationValidation }>(
        `SELECT record FROM ${validations} WHERE id=$1 AND team_id=$2 AND actor_id=$3`, [id, teamId, actorId],
      )).rows[0]?.record;
    },
    async submit(record) {
      const { name, version } = record.release.evidence.manifest;
      await pool.query(
        `INSERT INTO ${submissions} (id, team_id, actor_id, request_key, release_id, package_name, package_version, record)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING`,
        [record.id, record.teamId, record.actorId, record.requestKey, record.release.id, name, version, record],
      );
      const prior = (await pool.query<{ record: IntegrationSubmission }>(
        `SELECT record FROM ${submissions} WHERE id=$4 OR (team_id=$1 AND actor_id=$2 AND request_key=$3)
         ORDER BY (id=$4) DESC LIMIT 1`,
        [record.teamId, record.actorId, record.requestKey, record.id],
      )).rows[0]?.record;
      return prior && sameIntegrationSubmission(record, prior) ? prior : undefined;
    },
    async submission(id, teamId) {
      return (await pool.query<{ record: IntegrationSubmission }>(
        `SELECT record FROM ${submissions} WHERE id=$1 AND ($2::text IS NULL OR team_id=$2)`, [id, teamId ?? null],
      )).rows[0]?.record;
    },
    async submissions(teamId, after, limit) {
      const { rows } = await pool.query<{ record: IntegrationSubmission }>(
        `SELECT record FROM ${submissions} WHERE ($1::text IS NULL OR team_id=$1) AND ($2::text IS NULL OR id>$2)
         ORDER BY id LIMIT $3`, [teamId ?? null, after ?? null, limit],
      );
      return rows.map(row => row.record);
    },
    decide: decision => transaction(async client => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 290289))',
        [JSON.stringify([decisions, decision.actorId, decision.requestKey])]);
      const prior = (await client.query<{ intent: IntegrationDecision; observation: IntegrationSubmission }>(
        `SELECT intent, observation FROM ${decisions} WHERE actor_id=$1 AND request_key=$2`, [decision.actorId, decision.requestKey],
      )).rows[0];
      if (prior) return sameIntegrationDecision(decision, prior.intent) ? prior.observation : undefined;
      const record = (await client.query<{ record: IntegrationSubmission }>(
        `SELECT record FROM ${submissions} WHERE id=$1 FOR UPDATE`, [decision.id],
      )).rows[0]?.record;
      const result = record && reviewIntegrationSubmission(record, decision);
      if (!result) return;
      if (result.status === 'published') {
        const publication = integrationPublication(result, new Date().toISOString());
        const inserted = await client.query(
          `INSERT INTO ${publications} (release_id, publisher, placement) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
          [publication.id, publication.publisher, publication.placement],
        );
        if (inserted.rowCount !== 1) return;
      } else if (result.status === 'withdrawn') {
        await client.query(`UPDATE ${publications} SET withdrawn_at=now() WHERE release_id=$1`, [result.release.id]);
      }
      await client.query(`UPDATE ${submissions} SET record=$2 WHERE id=$1`, [result.id, result]);
      await client.query(
        `INSERT INTO ${decisions} (actor_id, request_key, submission_id, intent, observation) VALUES ($1, $2, $3, $4, $5)`,
        [decision.actorId, decision.requestKey, decision.id, decision, result]);
      return result;
    }),
  };
}
