import type { Pool } from 'pg';
import { WorkerProcessingReportSchema, type WorkerProcessingReports } from './worker-processing.ts';

export function postgresWorkerProcessingReports(pool: Pool, table: string): WorkerProcessingReports {
  return {
    async record(deploymentId, service, { observedAt, ready, completedJobs }) {
      const result = await pool.query(`INSERT INTO ${table} AS current_report
          (deployment_id, service, observed_at, ready, completed_jobs)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (deployment_id, service) DO UPDATE SET
          observed_at = EXCLUDED.observed_at, ready = EXCLUDED.ready, completed_jobs = EXCLUDED.completed_jobs
        WHERE current_report.observed_at < EXCLUDED.observed_at OR
          (current_report.observed_at, current_report.ready, current_report.completed_jobs) =
          (EXCLUDED.observed_at, EXCLUDED.ready, EXCLUDED.completed_jobs)`,
      [deploymentId, service, observedAt, ready, completedJobs]);
      return result.rowCount === 1;
    },
    async list(deploymentId) {
      const { rows } = await pool.query<{ service: string; observed_at: Date; ready: boolean; completed_jobs: string }>(
        `SELECT service, observed_at, ready, completed_jobs FROM ${table} WHERE deployment_id = $1 ORDER BY service`, [deploymentId]);
      return rows.map(({ service, observed_at, ready, completed_jobs }) => ({
        service, report: WorkerProcessingReportSchema.parse({
          observedAt: observed_at.toISOString(), ready, completedJobs: Number(completed_jobs),
        }),
      }));
    },
  };
}
