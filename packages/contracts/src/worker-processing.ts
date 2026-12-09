import { z } from 'zod';

export const WorkerProcessingReportSchema = z.strictObject({
  observedAt: z.iso.datetime(),
  ready: z.boolean(),
  completedJobs: z.number().int().nonnegative(),
});

export type WorkerProcessingReport = z.infer<typeof WorkerProcessingReportSchema>;
export type WorkerProcessingObservation = { service: string; report: WorkerProcessingReport };

export interface WorkerProcessingReports {
  record(deploymentId: string, service: string, report: WorkerProcessingReport): Promise<boolean>;
  list(deploymentId: string): Promise<WorkerProcessingObservation[]>;
}

export function memoryWorkerProcessingReports(): WorkerProcessingReports {
  const deployments = new Map<string, Map<string, WorkerProcessingReport>>();
  return {
    async record(deploymentId, service, report) {
      const workers = deployments.get(deploymentId) ?? new Map();
      const previous = workers.get(service);
      if (previous && previous.observedAt >= report.observedAt) {
        return previous.observedAt === report.observedAt && previous.ready === report.ready &&
          previous.completedJobs === report.completedJobs;
      }
      workers.set(service, { ...report });
      deployments.set(deploymentId, workers);
      return true;
    },
    async list(deploymentId) {
      return [...(deployments.get(deploymentId)?.entries() ?? [])]
        .sort(([left], [right]) => left.localeCompare(right)).map(([service, report]) => ({ service, report: { ...report } }));
    },
  };
}
