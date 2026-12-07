import { createHash } from 'node:crypto';
import { InvalidCursor } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import { AppBuildSchema } from '../../contracts/src/app-build.ts';
import { AppDeploymentRecordSchema, type AppDeploymentAddress, type AppWorkEntry, type AppWorkWindow } from '../../contracts/src/app-deployment.ts';
import type { DeploymentRead } from './deployment-evidence.ts';
import { buildOperationState } from './source-builds.ts';

type Deployment = components['schemas']['Deployment'];
type HistoryScope = Omit<AppWorkWindow, 'before' | 'limit' | 'states'>;
type HistoryStore = Pick<Store, 'getTeamMember' | 'findAppDraft' | 'listAppEnvironments' | 'listAppWork'>;
type ReadDeployment = (address: AppDeploymentAddress, kind?: AppWorkEntry['kind']) => Promise<DeploymentRead | undefined>;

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

export function deploymentHistory(store: HistoryStore, read: ReadDeployment) {
  return async (scope: HistoryScope, page: { cursor?: string; limit?: number; exactEnvironment: boolean; state?: Deployment['state'] }):
    Promise<{ items: DeploymentRead[]; nextCursor?: string } | undefined> => {
    const { teamId, personId, appId, environment } = scope;
    if (!(await store.getTeamMember(teamId, personId)).ok) return;
    if (appId && !await store.findAppDraft(teamId, { id: appId })) return;
    if (page.exactEnvironment && (!appId || !environment || !(await store.listAppEnvironments(teamId, appId)).some(({ name }) => name === environment))) return;
    const filters = [teamId, personId, appId, environment, page.exactEnvironment];
    if (page.state) filters.push(page.state);
    const fingerprint = createHash('sha256').update(JSON.stringify(filters)).digest('base64url');
    const limit = page.limit ?? 30;
    const states = page.state ? [...new Set([
      ...AppDeploymentRecordSchema.shape.state.options.filter((state) => state === page.state),
      ...AppBuildSchema.shape.state.options.filter((state) => buildOperationState(state) === page.state),
    ])] : undefined;
    const entries = await store.listAppWork({ ...scope, limit: limit + 1,
      ...(page.cursor ? { before: decodeCursor(page.cursor, fingerprint) } : {}), ...(states ? { states } : {}) });
    const selected = entries.slice(0, limit);
    const items = await Promise.all(selected.map(({ id, appId, environment, kind }) =>
      read({ personId, teamId, id, appId, environment }, kind)));
    const last = selected.at(-1);
    return { items: items.flatMap((item) => item && (!page.state || item.deployment.state === page.state) ? [item] : []), ...(last && entries.length > limit ? {
      nextCursor: Buffer.from(JSON.stringify([fingerprint, last.createdAt, last.id])).toString('base64url'),
    } : {}) };
  };
}
