import { z } from 'zod';

export const runnerOperations = {
  prepareSharedServerFleetInstaller: ['POST', '/extensions/server/teams/{teamId}/fleet/installer'],
  prepareServerRunnerDiscoveryInstallers: ['POST', '/teams/{teamId}/server-runner-discovery/installers'],
  prepareServerRunnerInstallers: ['POST', '/teams/{teamId}/server-runner-rollouts/{rolloutId}/installers'],
  decideDiscoveredServerRunner: ['POST', '/teams/{teamId}/server-runner-discovery/{runnerId}/decision'],
  decideServerRunnerRegistration: ['POST', '/teams/{teamId}/server-runner-registrations/{runnerId}/decision'],
  decideServerRunnerRolloutTarget: ['POST', '/teams/{teamId}/server-runner-rollouts/{rolloutId}/targets/{targetId}/decision'],
  revokeServerRunner: ['POST', '/teams/{teamId}/server-runners/{runnerId}/revocation'],
  revokeServerRunnerProfileBinding: ['POST', '/teams/{teamId}/server-runners/{runnerId}/binding-revocation'],
  setServerRunnerTlsPolicy: ['PUT', '/teams/{teamId}/server-runner-tls-policy'],
  setServerRunnerTlsOverride: ['PUT', '/teams/{teamId}/server-runners/{runnerId}/tls-policy'],
  beginServerRunnerDnsAuthorization: ['POST', '/teams/{teamId}/server-runner-rollouts/{rolloutId}/targets/{targetId}/dns-authorization'],
  cancelServerRunnerDnsAuthorization: ['POST', '/teams/{teamId}/server-runner-rollouts/{rolloutId}/targets/{targetId}/dns-authorization/cancellation'],
  approvePlan: ['POST', '/plans/{planId}/approvals'],
  applyPlan: ['POST', '/plans/{planId}/applications'],
} as const;

const segment = z.string().min(1).max(256).regex(/^[^/\\\u0000-\u0020\u007f]+$/).refine(value => value !== '.' && value !== '..');
export const runnerAction = z.strictObject({
  operation: z.enum(runnerOperationsKeys()),
  path: z.record(z.string(), segment),
  key: z.string().min(1).max(256),
  body: z.record(z.string(), z.json()),
  teamId: segment,
  combinedPlan: z.enum(['operation', 'certificate', 'rollout']).optional(),
}).refine(action => {
  const fields = [...runnerOperations[action.operation][1].matchAll(/\{(\w+)\}/g)].map(match => match[1]!);
  return fields.length === Object.keys(action.path).length && fields.every(field => Object.hasOwn(action.path, field)) &&
    (!action.path.teamId || action.path.teamId === action.teamId) && (!action.combinedPlan || action.operation === 'approvePlan');
});
function runnerOperationsKeys() {
  return Object.keys(runnerOperations) as [keyof typeof runnerOperations, ...(keyof typeof runnerOperations)[]];
}
export type RunnerAction = z.infer<typeof runnerAction>;

export const sessionSubject = z.strictObject({ installationId: segment, subjectId: segment, issuer: z.url().max(512) });
export type SessionSubject = z.infer<typeof sessionSubject>;

export const runnerContinuation = z.strictObject({
  session: sessionSubject,
  intent: runnerAction,
});
