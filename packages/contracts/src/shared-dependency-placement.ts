import { z } from 'zod';

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/);
export const dependencyService = z.string().max(63).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const deploymentInputName = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/);
export const sharedDependencyApproval = z.strictObject({
  requestId: id, providerId: id, serviceId: id, contractVersion: z.string().min(1).max(64), approvalId: id,
});

export const oidcOutputs = { 'consumer-origin': 'value', 'identity-origin': 'value', issuer: 'value', 'client-id': 'value' } as const;
export const oidcPlacement = z.strictObject({
  id: dependencyService,
  definitionDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  consumerOrigin: z.string().max(512).url(),
  callbackPaths: z.array(z.string().max(200).regex(/^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+$/)).min(1).max(8),
  inputs: z.array(z.strictObject({ service: dependencyService, input: deploymentInputName,
    output: z.enum(['consumer-origin', 'identity-origin', 'issuer', 'client-id']) })).min(1).max(100),
  placement: sharedDependencyApproval,
});
export type OidcPlacement = z.infer<typeof oidcPlacement>;
export type OidcPlacementDraft = Pick<OidcPlacement, 'id' | 'callbackPaths' | 'inputs'> & { requestId: string };
