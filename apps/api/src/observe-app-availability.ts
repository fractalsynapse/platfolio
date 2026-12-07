import { physicalServiceName, type HostingTarget, type StateSnapshot, type Store } from '@platfolio/contracts';
import type { AppDeploymentRecord } from '../../../packages/contracts/src/app-deployment.ts';

type ReadProvider = (target: HostingTarget) => Promise<StateSnapshot | undefined>;
type AvailabilityStore = Pick<Store, 'listAppDrafts' | 'listAppEnvironments' | 'latestAppDeployment' | 'notificationInbox' |
  'withAppDeploymentExecution' | 'hasAppRemovalFence'>;

function available(applied: AppDeploymentRecord, snapshot: StateSnapshot) {
  if (snapshot.instanceId !== applied.appId || snapshot.projectExternalId !== applied.projectId || !applied.observed?.length) return;
  const known = applied.observed.map(({ service }) => snapshot.services.find((row) => row.environment === applied.environment &&
    row.name === physicalServiceName(service, applied.environment)));
  if (known.some((row) => row?.status === 'failed' || row?.status === 'crashed')) return false;
  if (known.every((row, index) => row?.status === 'live' && row.numReplicas > 0 &&
    row.deployedDigest === applied.observed![index]!.digest)) return true;
  return undefined;
}

export async function observeAppliedAppAvailability(store: AvailabilityStore, teamId: string,
  read: ReadProvider, now = () => new Date()) {
  for (const { id: appId, slug: name, kind: platformKind } of await store.listAppDrafts(teamId)) {
    await store.withAppDeploymentExecution(appId, async () => {
      const environments = await store.listAppEnvironments(teamId, appId);
      const applied = (await Promise.all(environments.map(async ({ name: environment }) =>
        await store.hasAppRemovalFence(appId, environment) ? undefined : store.latestAppDeployment({ teamId, appId, environment }))))
        .filter((record): record is AppDeploymentRecord =>
          Boolean(record?.observed?.length && record.projectId && record.action !== 'stop_keep_data'));
      if (!applied.length) return;
      const snapshot = await read({ id: appId, teamId, name, provider: 'railway' });
      if (!snapshot) return;
      const clock = now();
      const at = Date.parse(snapshot.capturedAt);
      if (!Number.isFinite(at) || at > clock.getTime() + 5000 || at < clock.getTime() - 120_000) return;
      for (const record of applied) {
        const passing = available(record, snapshot);
        if (passing === undefined) continue;
        await store.notificationInbox.observe({ teamId, appId, platformKind, environment: record.environment,
          deploymentId: record.id, at: new Date(at).toISOString(), passing });
      }
    });
  }
}

export function startAppAvailability(store: AvailabilityStore, teamId: string, read: ReadProvider, failed: () => void) {
  let pending: Promise<void> | undefined;
  const timer = setInterval(() => {
    pending ??= observeAppliedAppAvailability(store, teamId, read).catch(failed).finally(() => { pending = undefined; });
  }, 60_000);
  timer.unref();
  return async () => { clearInterval(timer); await pending; };
}
