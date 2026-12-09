import { createHash } from 'node:crypto';
import { InvalidCursor } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import { AppBuildSchema } from '../../contracts/src/app-build.ts';
import { AppDeploymentRecordSchema, type AppDeploymentAddress, type AppWorkEntry, type AppWorkWindow } from '../../contracts/src/app-deployment.ts';
import type { DeploymentRead } from './deployment-evidence.ts';
import { buildOperationState } from './source-builds.ts';
import type { DeploymentReview } from './deployment-reviews.ts';

type Deployment = components['schemas']['Deployment'];
type HistoryState = components['schemas']['DeploymentHistoryState'];
type HistoryScope = Omit<AppWorkWindow, 'before' | 'limit' | 'states' | 'reviews'>;
type HistoryStore = Pick<Store, 'getTeamMember' | 'findAppDraft' | 'listAppEnvironments' | 'listAppWork' | 'readWorkspaceReview'>;
type ReadDeployment = (address: AppDeploymentAddress, kind?: Exclude<AppWorkEntry['kind'], 'review'>) => Promise<DeploymentRead | undefined>;

function decodeCursor(cursor: string, scope: string): NonNullable<AppWorkWindow['before']> {
  try {
    const fields: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(fields) && fields.length === 3 && fields[0] === scope &&
      typeof fields[1] === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(fields[1]) &&
      typeof fields[2] === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(fields[2])) {
      return { createdAt: fields[1], id: fields[2] };
    }
  } catch { /* Malformed cursors use the same product error as a scope mismatch. */ }
  throw new InvalidCursor();
}

function matches(filter: HistoryState | undefined, state: Deployment['state']) {
  if (filter === 'needs_attention') return state === 'waiting' || state === 'failed' || state === 'uncertain';
  return !filter || state === filter;
}

async function reviewRow(store: HistoryStore, address: AppDeploymentAddress, installationId: string,
  createdAt: string, now: string): Promise<DeploymentRead | undefined> {
  const saved = await store.readWorkspaceReview(address.id, address.personId);
  const review = saved?.document as DeploymentReview | undefined;
  if (!saved || review?.kind !== 'deployment' || saved.completedAt || Date.parse(saved.expiresAt) <= Date.parse(now)) return;
  const { plan } = review;
  const { scope } = plan;
  if (scope.installationId !== installationId || scope.teamId !== address.teamId ||
      scope.appId !== address.appId || scope.environment !== address.environment) return;
  const change = AppDeploymentRecordSchema.shape.action.safeParse(plan.action);
  if (!change.success) return;
  const status = plan.blockers.length ? 'blocked' : saved.approvalId ? 'approved' : 'awaiting_approval';
  const blocker = status === 'blocked' ? 'Open the plan to resolve its blockers.'
    : status === 'awaiting_approval' ? 'Team owner approval required.' : undefined;
  return { deployment: { id: saved.id, scope, state: 'waiting', review: { status }, evidence: [],
    ...(plan.proposed ? { desired: plan.proposed } : {}) },
  summary: { change: change.data, updatedAt: createdAt, requestedBy: saved.actorId, ...(blocker ? { blocker } : {}) } };
}

export function deploymentHistory(store: HistoryStore, read: ReadDeployment, installationId: string,
  clock = () => new Date().toISOString()) {
  return async (scope: HistoryScope, page: { cursor?: string; limit?: number; exactEnvironment: boolean; state?: HistoryState }):
    Promise<{ items: DeploymentRead[]; nextCursor?: string } | undefined> => {
    const { teamId, personId, appId, environment } = scope;
    const member = await store.getTeamMember(teamId, personId);
    if (!member.ok) return;
    if (appId && !await store.findAppDraft(teamId, { id: appId })) return;
    if (page.exactEnvironment && (!appId || !environment || !(await store.listAppEnvironments(teamId, appId)).some(({ name }) => name === environment))) return;
    const filters = [installationId, teamId, personId, appId, environment, page.exactEnvironment, page.state];
    const fingerprint = createHash('sha256').update(JSON.stringify(filters)).digest('base64url');
    const limit = page.limit ?? 30;
    const states = page.state ? [...new Set([
      ...AppDeploymentRecordSchema.shape.state.options.filter((state) => matches(page.state, state)),
      ...AppBuildSchema.shape.state.options.filter((state) => matches(page.state, buildOperationState(state))),
    ])] : undefined;
    const now = clock();
    const entries = await store.listAppWork({ ...scope, limit: limit + 1,
      ...(member.value.role === 'owner' && matches(page.state, 'waiting') ? { reviews: { installationId, now } } : {}),
      ...(page.cursor ? { before: decodeCursor(page.cursor, fingerprint) } : {}), ...(states ? { states } : {}) });
    const selected = entries.slice(0, limit);
    const items = await Promise.all(selected.map(({ id, appId, environment, kind, createdAt }) => {
      const address = { personId, teamId, id, appId, environment };
      return kind === 'review' ? reviewRow(store, address, installationId, createdAt, now) : read(address, kind);
    }));
    const last = selected.at(-1);
    return { items: items.flatMap((item) => item && matches(page.state, item.deployment.state) ? [item] : []), ...(last && entries.length > limit ? {
      nextCursor: Buffer.from(JSON.stringify([fingerprint, last.createdAt, last.id])).toString('base64url'),
    } : {}) };
  };
}
