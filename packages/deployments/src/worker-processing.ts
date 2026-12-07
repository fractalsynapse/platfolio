import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Store } from '@platfolio/contracts';
import type { components } from '@platfolio/api-contract/product-types';
import type { AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import { WorkerProcessingReportSchema } from '../../contracts/src/worker-processing.ts';

const assignmentSchema = z.tuple([z.uuid(), z.string().min(1).max(128)]);
const lifetime = 180_000;
const futureSkew = 5_000;
type Report = components['schemas']['WorkerProcessingReport'];
type ProcessingStore = Pick<Store, 'readAppDeployment' | 'latestAppDeployment' |
  'withAppDeploymentExecution' | 'hasAppRemovalFence' | 'workerProcessingReports'>;

export function workerProcessing(store: ProcessingStore, spokeId: string, teamId: string, secret: string, now = Date.now) {
  const key = createHmac('sha256', secret).update(JSON.stringify(['worker-processing-report', spokeId, teamId])).digest();
  const sign = (assignment: string) => createHmac('sha256', key).update(assignment).digest();

  function authenticate(credential: string) {
    const match = /^pfwr\.([A-Za-z0-9_-]{1,512})\.([A-Za-z0-9_-]{43})$/.exec(credential);
    if (!match) return;
    const payload = match[1]!;
    const proof = Buffer.from(match[2]!, 'base64url');
    if (proof.length !== 32 || !timingSafeEqual(sign(payload), proof)) return;
    try {
      return assignmentSchema.safeParse(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))).data;
    } catch { return; }
  }

  return {
    issue(deploymentId: string, service: string) {
      const assignment = assignmentSchema.parse([deploymentId, service]);
      const payload = Buffer.from(JSON.stringify(assignment)).toString('base64url');
      return 'pfwr.' + payload + '.' + sign(payload).toString('base64url');
    },
    authenticate,
    async record([deploymentId, service]: z.infer<typeof assignmentSchema>, report: Report) {
      const placement = await store.readAppDeployment(deploymentId);
      if (!placement || placement.teamId !== teamId || placement.state !== 'succeeded') return 404;
      const { appId, environment } = placement;
      return await store.withAppDeploymentExecution(appId, async () => {
        const [applied, removing] = await Promise.all([store.latestAppDeployment({ teamId, appId, environment }),
          store.hasAppRemovalFence(appId, environment)]);
        if (applied?.id !== deploymentId || applied.action === 'stop_keep_data' || removing ||
          !applied.observed?.some((item) => item.service === service)) return 404;
        const t = Date.parse(report.observedAt);
        const age = now() - t;
        if (!Number.isFinite(t) || age < -futureSkew || age > lifetime || t < Date.parse(applied.createdAt)) return 422;
        const normalized = WorkerProcessingReportSchema.safeParse({ ...report, observedAt: new Date(t).toISOString() });
        if (!normalized.success) return 400;
        return await store.workerProcessingReports.record(deploymentId, service, normalized.data) ? 200 : 409;
      }) ?? 503;
    },
  };
}

export async function workerProcessingEvidence(store: Pick<Store, 'workerProcessingReports'>, deployment: AppDeploymentRecord, now: number):
  Promise<NonNullable<components['schemas']['Environment']['workerProcessing']>> {
  const services = new Set(deployment.observed?.map(({ service }) => service));
  const reports = await store.workerProcessingReports.list(deployment.id);
  return reports.filter(({ service }) => services.has(service)).map(({ service, report }) => {
    const age = now - Date.parse(report.observedAt);
    return { service, report, freshness: age > lifetime ? 'stale' : age < -futureSkew ? 'unknown' : 'current' };
  });
}
