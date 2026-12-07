import type { Store } from '@platfolio/contracts';
import type { components } from '@platfolio/api-contract/product-types';
import type { AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import { WorkerProcessingReportSchema } from '../../contracts/src/worker-processing.ts';
import { workerReportGrants } from '../../contracts/src/worker-report-grant.ts';

type Assignment = NonNullable<ReturnType<ReturnType<typeof workerReportGrants>['authenticate']>>;
const lifetime = 180_000;
const futureSkew = 5_000;
type Report = components['schemas']['WorkerProcessingReport'];
type ProcessingStore = Pick<Store, 'readAppDeployment' | 'latestAppDeployment' |
  'withAppDeploymentExecution' | 'hasAppRemovalFence' | 'workerProcessingReports'>;

function assignmentId({ id, workerReportAssignments }: AppDeploymentRecord, service: string) {
  return workerReportAssignments && Object.hasOwn(workerReportAssignments, service) ? workerReportAssignments[service]! : id;
}

export function workerProcessing(store: ProcessingStore, spokeId: string, teamId: string, secret: string, now = Date.now) {
  return {
    ...workerReportGrants(spokeId, teamId, secret),
    async record([deploymentId, service]: Assignment, report: Report) {
      const placement = await store.readAppDeployment(deploymentId);
      if (!placement || placement.teamId !== teamId || placement.state !== 'succeeded') return 404;
      const { appId, environment } = placement;
      return await store.withAppDeploymentExecution(appId, async () => {
        const [applied, removing] = await Promise.all([store.latestAppDeployment({ teamId, appId, environment }),
          store.hasAppRemovalFence(appId, environment)]);
        const original = placement.observed?.find((item) => item.service === service);
        const current = applied?.observed?.find((item) => item.service === service);
        if (!applied || applied.action === 'stop_keep_data' || removing || !original || !current ||
          assignmentId(applied, service) !== deploymentId ||
          original.deploymentId !== current.deploymentId || original.digest !== current.digest) return 404;
        const t = Date.parse(report.observedAt);
        const age = now() - t;
        if (!Number.isFinite(t) || age < -futureSkew || age > lifetime || t < Date.parse(placement.createdAt)) return 422;
        const normalized = WorkerProcessingReportSchema.safeParse({ ...report, observedAt: new Date(t).toISOString() });
        if (!normalized.success) return 400;
        return await store.workerProcessingReports.record(deploymentId, service, normalized.data) ? 200 : 409;
      }) ?? 503;
    },
  };
}

export async function workerProcessingEvidence(store: Pick<Store, 'workerProcessingReports'>, deployment: AppDeploymentRecord, now: number):
  Promise<NonNullable<components['schemas']['Environment']['workerProcessing']>> {
  const assignments = new Map<string, Set<string>>();
  for (const { service } of deployment.observed ?? []) {
    const id = assignmentId(deployment, service);
    const services = assignments.get(id) ?? new Set<string>();
    services.add(service);
    assignments.set(id, services);
  }
  const groups = await Promise.all([...assignments].map(async ([id, services]) =>
    (await store.workerProcessingReports.list(id)).filter(({ service }) => services.has(service))));
  return groups.flat().sort(({ service: a }, { service: b }) => a.localeCompare(b)).map(({ service, report }) => {
    const age = now - Date.parse(report.observedAt);
    return { service, report, freshness: age > lifetime ? 'stale' : age < -futureSkew ? 'unknown' : 'current' };
  });
}
