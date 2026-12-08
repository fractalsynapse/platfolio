import { createHash } from 'node:crypto';
import { InvalidCursor } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import type { AuditEntry, Store, TeamDirectoryEntry } from '@platfolio/contracts';
import { teamActivityTypes, teamActivityDetail, type TeamActivityType } from '../../contracts/src/team-activity.ts';

type Event = components['schemas']['Event'];
type ActivityPage = components['schemas']['EventPage'];
type ActivityStore = Pick<Store, 'readTeamDirectory' | 'listTeamActivity' | 'findAppDraft'>;
type ActivityQuery = { cursor?: string; limit?: number; type?: string };
const types = Object.keys(teamActivityTypes) as TeamActivityType[];
const labels: Record<TeamActivityType, string> = {
  build_requested: 'Source build requested', build_verified: 'Build artifacts verified', build_blocked: 'Source build blocked',
  build_unconfirmed: 'Source build needs confirmation', deployment_requested: 'Deployment requested', deployment_verified: 'Deployment verified',
  deployment_blocked: 'Deployment blocked', deployment_unconfirmed: 'Deployment needs confirmation', deployment_cancelled: 'Deployment cancelled',
  plan_approved: 'Approved a change', connection_completed: 'Connection change completed',
};
const lifecycleLabels = {
  stop_keep_data: { deployment_requested: 'Requested stop with data retained', deployment_verified: 'Stopped with storage retained' },
  resume: { deployment_requested: 'Requested resume', deployment_verified: 'Resume verified on the saved release' },
  remove: { deployment_requested: 'Requested environment removal', deployment_verified: 'Environment removal verified' },
} as const;

function cursorId(cursor: string, scope: string) {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(parsed) && parsed.length === 2 && parsed[0] === scope && typeof parsed[1] === 'string' &&
      /^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/.test(parsed[1])) return parsed[1];
  } catch { /* A malformed cursor has the same response as a cursor from an unrelated view. */ }
  throw new InvalidCursor();
}

export function teamActivity(store: ActivityStore, installationId: string, siteOrigin: string) {
  async function project(row: AuditEntry, type: TeamActivityType, team: TeamDirectoryEntry, personId: string): Promise<Event | undefined> {
    const parsed = teamActivityDetail.safeParse(row.detail);
    if (!parsed.success) return;
    const { recordId, appId, environment, change } = parsed.data;
    const teamId = team.team.id;
    const target = { installationId, teamId, ...(appId ? { appId } : {}), ...(environment ? { environment } : {}) };
    const category = teamActivityTypes[type];
    const lifecycle = change === 'stop_keep_data' || change === 'resume' ? lifecycleLabels[change] : undefined;
    const summary = type === 'deployment_verified' && change === 'redeploy' ? 'Redeploy verified'
      : type === 'deployment_verified' || type === 'deployment_requested' ? lifecycle?.[type] ?? labels[type] : labels[type];
    const path = `/dashboard/teams/${encodeURIComponent(team.team.name)}`;
    let link: Event['link'];
    if ((category === 'deployment' || category === 'build') && appId && environment) {
      const app = await store.findAppDraft(teamId, { id: appId });
      if (app) link = { rel: 'deployment', label: 'View evidence', href: new URL(
        `${path}/apps/${encodeURIComponent(app.slug)}/environments/${encodeURIComponent(environment)}/deployments/${recordId}`, siteOrigin).href };
    } else if (team.role === 'owner' && row.actorRef === personId) {
      link = category === 'approval' ? { rel: 'plan', label: 'View approved change', href: new URL(`/dashboard/changes/${recordId}`, siteOrigin).href }
        : { rel: 'operation', label: 'View operation', href: new URL(`/dashboard/operations/${recordId}`, siteOrigin).href };
    }
    const observation = type === 'deployment_verified' ? 'provider' : type === 'build_verified' ? 'registry' : undefined;
    return { id: row.id, type, target, recordedAt: row.at, summary,
      ...(row.actorKind === 'user' ? { actor: row.actorRef } : {}), ...(link ? { link } : {}),
      ...(observation ? { evidence: { source: observation, freshness: 'stale', result: 'verified', observedAt: row.at } } : {}) };
  }

  return async (personId: string, teamId: string, { type, cursor, limit = 30 }: ActivityQuery): Promise<ActivityPage | undefined> => {
    const team = (await store.readTeamDirectory(personId)).find((entry) => entry.team.id === teamId);
    if (!team) return;
    const fingerprint = createHash('sha256').update(JSON.stringify([installationId, teamId, personId, type])).digest('base64url');
    const selections = type ? types.filter((entry) => entry === type || teamActivityTypes[entry] === type) : types;
    const matching = await store.listTeamActivity({ teamId, personId, types: selections, limit: limit + 1,
      ...(cursor ? { before: cursorId(cursor, fingerprint) } : {}) });
    const selected = matching.slice(0, limit);
    const projected = await Promise.all(selected.map((row) => project(row, row.action.slice('activity.'.length) as TeamActivityType, team, personId)));
    const last = selected.at(-1);
    return { items: projected.filter((event) => event !== undefined), ...(matching.length > limit && last ? {
      nextCursor: Buffer.from(JSON.stringify([fingerprint, last.id])).toString('base64url'),
    } : {}) };
  };
}
