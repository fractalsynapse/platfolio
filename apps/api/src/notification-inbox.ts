import { setTimeout as delay } from 'node:timers/promises';
import { paginateById } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { inboxRequestKey, type InboxItem } from '@platfolio/contracts';
import type { KernelContext } from '@platfolio/kernel';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import type { marketplaceNotificationCatalog } from './marketplace-notifications.ts';

type Notification = components['schemas']['Notification'];
const titles = {
  incident_opened: 'is unavailable', incident_resolved: 'recovered', deployment_failed: 'deployment failed', release_applied: 'release deployed',
} as const;

export function bindNotificationInbox(contract: ProductContract, context: KernelContext, installationId: string, siteOrigin: string,
  hub: boolean, catalog: ReturnType<typeof marketplaceNotificationCatalog>, marketplaceTeamId?: string) {
  const { store } = context;
  const inbox = store.notificationInbox;
  async function project(personId: string, records: InboxItem[], strict = false): Promise<Notification[]> {
    if (!records.length) return [];
    const teams = new Map((await store.readTeamDirectory(personId)).map(({ team }) => [team.id, team.name]));
    const apps = new Map<string, ReturnType<typeof store.findAppDraft>>();
    const workspaces = new Map<string, ReturnType<typeof store.readTeamSpokeJournals>>();
    const listings = new Map<string, ReturnType<typeof catalog.listing>>();
    // A disconnected or slow hub cannot delay local operator alerts past the web gateway's request deadline.
    const deadline = Date.now() + 2500;
    let budget: Promise<undefined> | undefined;
    const publicRead = <T>(request: () => Promise<T>) => strict ? request() : Date.now() >= deadline ? Promise.resolve(undefined) :
      Promise.race([request().catch(() => undefined), budget ??= delay(Math.max(1, deadline - Date.now()), undefined, { ref: false })]);
    async function present({ signal, read, resolved, emailState = 'disabled' }: InboxItem): Promise<Notification | undefined> {
      const { id, at } = signal;
      if ('listingId' in signal) {
        const { listingId, releaseId } = signal;
        const request = listings.get(listingId) ?? publicRead(() => catalog.listing(listingId));
        listings.set(listingId, request);
        const listing = await request;
        if (!listing) return;
        const release = await publicRead(() => catalog.release(listingId, releaseId));
        if (!release) return;
        const team = (marketplaceTeamId ? teams.get(marketplaceTeamId) : undefined) ?? teams.values().next().value;
        const path = hub ? '/marketplace/' + encodeURIComponent(listingId) + '/releases/' + encodeURIComponent(releaseId)
          : team ? '/dashboard/teams/' + encodeURIComponent(team) + '/marketplace?' + new URLSearchParams({ listing: listingId, release: releaseId }) : undefined;
        if (!path) return;
        return { id, read, emailState, severity: 'routine', alertState: 'none', event: { id, type: signal.kind,
          target: { installationId }, recordedAt: at, summary: listing.title + ' ' + release.version + ' published',
          link: { rel: 'release', href: new URL(path, siteOrigin).href, label: 'Open release' } } };
      }
      const { teamId, environment } = signal;
      const team = teams.get(teamId);
      if (!team) return;
      if ('spokeId' in signal) {
        const { spokeId, action, partial, name } = signal;
        const current = workspaces.get(teamId) ?? store.readTeamSpokeJournals(teamId, personId);
        workspaces.set(teamId, current);
        if (!(await current)?.some(({ id }) => id === spokeId)) return;
        const path = '/dashboard/teams/' + encodeURIComponent(team) + '/spokes/' + encodeURIComponent(spokeId);
        const summary = name + (action === 'update' ? ' update needs recovery' : partial ? ' launch stopped partway' : ' launch is blocked');
        return { id, read, emailState, severity: 'critical', alertState: resolved ? 'resolved' : 'open', event: { id, type: signal.kind,
          target: { installationId, teamId, spokeId, environment }, recordedAt: at, summary,
          link: { rel: action === 'update' ? 'workspace-recovery' : 'workspace-launch', href: new URL(path, siteOrigin).href,
            label: action === 'update' ? 'Review recovery' : 'Review launch' } } };
      }
      const { appId, recordId, kind } = signal;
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
        read, emailState, severity: incident ? 'critical' : 'routine', alertState: incident ? (resolved ? 'resolved' : 'open') : 'none' };
      return item;
    }
    const visible: Notification[] = [];
    for (let index = 0; index < records.length; index += 10) {
      for (const item of await Promise.all(records.slice(index, index + 10).map(present))) if (item) visible.push(item);
    }
    return visible;
  }

  return {
    forDelivery: (personId: string, records: InboxItem[]) => project(personId, records, true),
    list: bindOperatorReader(contract, context, 'listNotifications', async (personId, { query }) => {
      if (hub) await inbox.refreshWorkspaceAlerts(personId, new Date().toISOString());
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
      const id = String(path.notificationId);
      const current = await inbox.get(personId, id);
      if (!current) return { status: 404 };
      const [visible] = await project(personId, [current]);
      if (!visible) return { status: 404 };
      const result = await inbox.mark(personId, id, inboxRequestKey(headers.get('Idempotency-Key')!),
        (body as components['schemas']['NotificationRead']).read);
      if (result.status !== 'marked') return result.status === 'missing' ? { status: 404 } :
        { status: 409, reason: 'This request was already used for a different read state' };
      const { read, resolved } = result.item;
      return { status: 200, body: { ...visible, read, alertState: resolved ? 'resolved' : visible.alertState } };
    }),
  };
}
