import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { EnvironmentPlanSchema } from './infra.ts';

export const workerReportPath = '/api/v2/worker/processing-report';
const reportNames = ['WORKER_REPORT_URL', 'WORKER_REPORT_TOKEN'] as const;
const serviceName = z.string().min(1).max(128).regex(/^[a-zA-Z0-9_.-]+$/);
const assignmentSchema = z.tuple([z.uuid(), serviceName]);

export const WorkerReportDeliverySchema = z.strictObject({
  deploymentId: z.uuid(),
  installationId: z.string().min(1).max(160),
  environment: z.enum(['staging', 'production']),
  services: serviceName.array().min(1).max(100),
  endpoint: z.url().max(512).refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return value === url.origin + workerReportPath &&
      (url.protocol === 'https:' || url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
  }),
});

export function reportableWorkerServices(environment: z.infer<typeof EnvironmentPlanSchema>): string[] {
  const publicServices = new Set(environment.domains.map(({ service }) => service));
  return environment.services.filter((service) => service.port === undefined && !publicServices.has(service.name) &&
    !reportNames.some((name) => service.env.some((entry) => entry.name === name) ||
      service.secrets.some((entry) => entry.name === name) || service.references?.some((entry) => entry.variable === name)))
    .map(({ name }) => name);
}

export function workerReportGrants(spokeId: string, teamId: string, secret: string) {
  const key = createHmac('sha256', secret).update(JSON.stringify(['worker-processing-report', spokeId, teamId])).digest();
  const sign = (assignment: string) => createHmac('sha256', key).update(assignment).digest();
  return {
    issue(deploymentId: string, service: string) {
      const assignment = assignmentSchema.parse([deploymentId, service]);
      const payload = Buffer.from(JSON.stringify(assignment)).toString('base64url');
      return 'pfwr.' + payload + '.' + sign(payload).toString('base64url');
    },
    authenticate(credential: string) {
      const match = /^pfwr\.([A-Za-z0-9_-]{1,512})\.([A-Za-z0-9_-]{43})$/.exec(credential);
      if (!match) return;
      const payload = match[1]!;
      const proof = Buffer.from(match[2]!, 'base64url');
      if (proof.length !== 32 || !timingSafeEqual(sign(payload), proof)) return;
      try {
        return assignmentSchema.safeParse(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))).data;
      } catch { return; }
    },
  };
}

export function workerReportVariables(endpoint: string, credential: string) {
  return { [reportNames[0]]: endpoint, [reportNames[1]]: credential };
}
