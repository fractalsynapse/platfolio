import { paginateById } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { inboxRequestKey, type InboxItem } from '@platfolio/contracts';
import type { KernelContext } from '@platfolio/kernel';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';

type Notification = components['schemas']['Notification'];
const titles = {
  incident_opened: 'is unavailable', incident_resolved: 'recovered', deployment_failed: 'deployment failed', release_applied: 'release deployed',
} as const;

export function bindNotificationInbox(contract: ProductContract, context: KernelContext, installationId: string, siteOrigin: string) {
  const { store } = context;
  const inbox = store.notificationInbox;
  async function project(personId: string, records: InboxItem[]): Promise<Notification[]> {
    if (!records.length) return [];
    const teams = new Map((await store.readTeamDirectory(personId)).map(({ team }) => [team.id, team.name]));
    const apps = new Map<string, ReturnType<typeof store.findAppDraft>>();
    return (await Promise.all(records.map(async ({ signal, read, resolved }) => {
      const { id, kind, teamId, appId, recordId, environment, at } = signal;
      const team = teams.get(teamId);
      if (!team) return;
      const key = teamId + '/' + appId;
      const appRequest = apps.get(key) ?? store.findAppDraft(teamId, { id: appId });
      apps.set(key, appRequest);
      const app = await appRequest;
      if (!app) return;
      const incident = kind === 'incident_opened';
      const deployment = kind === 'deployment_failed' || kind === 'release_applied';
      const path = '/dashboard/teams/' + encodeURIComponent(team) + '/apps/' + encodeURIComponent(app.slug) +
        '/environments/' + encodeURIComponent(environment) + (deployment ? '/deployments/' + encodeURIComponent(recordId) : '');
      const item: Notification = { id, event: { id, type: kind, target: { installationId, teamId, appId, environment },
        recordedAt: at, summary: app.displayName + ' ' + titles[kind],
        link: { rel: deployment ? 'deployment' : 'environment', href: new URL(path, siteOrigin).href,
          label: deployment ? 'Open deployment' : 'Open environment' } },
        read, severity: incident ? 'critical' : 'routine', alertState: incident ? (resolved ? 'resolved' : 'open') : 'none' };
      return item;
    }))).filter((entry) => entry !== undefined);
  }

  return {
    list: bindOperatorReader(contract, context, 'listNotifications', async (personId, { query }) => {
      const visible = await project(personId, await inbox.list(personId));
      visible.sort((left, right) => right.event.recordedAt.localeCompare(left.event.recordedAt) || right.id.localeCompare(left.id));
      const filtered = visible.filter(({ event, read, alertState, severity }) => (!query.event || event.type === query.event) &&
        (query.view === 'unread' ? !read : query.view === 'critical' ? severity === 'critical' && alertState === 'open' : true));
      const page = paginateById(filtered, Number(query.limit ?? 30), typeof query.cursor === 'string' ? query.cursor : undefined,
        ['notification-inbox', installationId, personId, query.view ?? 'all', query.event]);
      return { status: 200, body: { ...page, totalUnread: visible.filter(({ read }) => !read).length } };
    }),
    mark: bindProtectedOperation(contract, context, 'markNotification', async ({ operator, path, headers, body }) => {
      const personId = operator.person.id;
      const result = await inbox.mark(personId, String(path.notificationId), inboxRequestKey(headers.get('Idempotency-Key')!),
        (body as components['schemas']['NotificationRead']).read);
      if (result.status !== 'marked') return result.status === 'missing' ? { status: 404 } :
        { status: 409, reason: 'This request was already used for a different read state' };
      const [item] = await project(personId, [result.item]);
      return item ? { status: 200, body: item } : { status: 404 };
    }),
  };
}
