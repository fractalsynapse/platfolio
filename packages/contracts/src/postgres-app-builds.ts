import type { Pool } from 'pg';
import { z } from 'zod';
import { AppBuildSchema, queuedBuild, sameBuild, type AppBuilds } from './app-build.ts';
import { buildTeamActivity } from './team-activity.ts';
import { activityTransaction, type WriteTeamActivity } from './postgres-team-activity.ts';

export function postgresAppBuilds(pool: Pool, tables: { builds: string; apps: string; environments: string; membership: string },
  recordActivity: WriteTeamActivity): AppBuilds {
  const { builds, apps, environments, membership } = tables;
  const records = async (query: string, values: unknown[], connection: Pick<Pool, 'query'> = pool) => {
    const { rows } = await connection.query<{ document: unknown }>(query, values);
    return rows.map(({ document }) => AppBuildSchema.parse(document));
  };
  return {
    async reserveAppBuild(intent) {
      const { id, teamId, actorId, appId, environment, requestKey, createdAt, source, composeDigest, definitionCommit } = intent;
      const created = await activityTransaction(pool, async (client) => {
        const [result] = await records(`INSERT INTO ${builds} (id, team_id, actor_id, app_id, environment, request_key, state, next_check, document)
        SELECT $1::uuid, $2, $3, $4::uuid, $5, $6, 'queued', $7::timestamptz, $8::jsonb
        FROM ${apps} a JOIN ${environments} e ON e.app_id = a.id AND e.name = $5
        JOIN ${membership} m ON m.team_id = a.team_id AND m.person_id = $3
        WHERE a.id = $4 AND a.team_id = $2 AND m.role = 'owner'
          AND a.document #>> '{compose,repositorySource,repository}' = $9 AND a.document #>> '{compose,repositorySource,commit}' = $10
          AND a.document #>> '{compose,digest}' = $11
        ON CONFLICT DO NOTHING RETURNING document`, [id, teamId, actorId, appId, environment, requestKey, createdAt,
        queuedBuild(intent), source.repository, definitionCommit, composeDigest], client);
        if (result) await recordActivity(client, buildTeamActivity(result));
        return result;
      });
      if (created) return created;
      const [previous] = await records(`SELECT b.document FROM ${builds} b JOIN ${membership} m
        ON m.team_id = b.team_id AND m.person_id = b.actor_id AND m.role = 'owner'
        WHERE b.team_id = $1 AND b.actor_id = $2 AND b.request_key = $3`, [teamId, actorId, requestKey]);
      if (previous && sameBuild(previous, intent)) return previous;
    },
    async readAppBuild(id) {
      if (!z.uuid().safeParse(id).success) return;
      return (await records(`SELECT document FROM ${builds} WHERE id = $1`, [id]))[0];
    },
    async findVerifiedAppBuild({ teamId, appId, environment, pinDigest, prepared }) {
      const [found] = await records(`SELECT document FROM ${builds} WHERE team_id = $1 AND app_id = $2::uuid AND environment = $3
        AND state = 'succeeded' AND document->>'pinDigest' = $4
        AND ($5::text IS NULL OR (document #>> '{source,tag}' = $5
          AND document #>> '{source,commit}' = document->>'definitionCommit'
          AND document ? 'verifiedArtifacts'
          AND document #> '{preparation,entries}' @> $6::jsonb))
        ORDER BY document->>'updatedAt' DESC, id DESC LIMIT 1`,
        [teamId, appId, environment, pinDigest, prepared?.tag ?? null, prepared ? JSON.stringify(prepared.entries) : null]);
      return found;
    },
    pendingAppBuilds(teamId, at) {
      return records(`SELECT document FROM ${builds} WHERE team_id = $1 AND next_check <= $2::timestamptz
        AND (state IN ('queued', 'dispatching', 'running') OR (state = 'awaiting_artifacts' AND
          (document ? 'artifactReport' OR (document ? 'preparation' AND NOT
            jsonb_path_exists(document, '$.preparation.entries[*] ? (@.source == "build")')))))
        ORDER BY next_check, id LIMIT 20`, [teamId, at]);
    },
    async writeAppBuild(next) {
      const saved = AppBuildSchema.parse(next);
      try {
        return await activityTransaction(pool, async (client) => {
          const prior = await client.query<{ state: typeof saved.state }>(`SELECT state FROM ${builds}
            WHERE id = $1 AND revision = $2 FOR UPDATE`, [saved.id, saved.revision - 1]);
          if (!prior.rows[0]) return;
          const [result] = await records(`UPDATE ${builds} SET state = $2, revision = $3, next_check = $4, document = $5
            WHERE id = $1 AND revision = $3::int - 1 RETURNING document`,
          [saved.id, saved.state, saved.revision, saved.nextCheck, saved], client);
          if (result) await recordActivity(client, buildTeamActivity(result, prior.rows[0].state));
          return result;
        });
      } catch (error) {
        if ((error as { code?: string }).code !== '23505') throw error;
      }
    },
  };
}
