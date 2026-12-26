import { z } from 'zod';
import { appDependency, sharedCredentialOutputs } from './deployment-dependency.ts';

const { id: outputName, capability: capabilityName, inputs, callbackPaths } = appDependency.in.shape;

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/);
export const sharedDependencyApproval = z.strictObject({
  requestId: id, providerId: id, serviceId: id, contractVersion: z.string().min(1).max(64), approvalId: id,
});
const teamIdentity = z.strictObject({ mode: z.literal('team-identity') });
const bundled = z.strictObject({ mode: z.literal('bundled'), service: outputName });
const omittedImage = z.string().max(512).regex(/^\S+@sha256:[a-f0-9]{64}$/).optional();
export const dependencyPlacement = z.strictObject({
  id: outputName,
  capability: capabilityName,
  adapterDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  renewable: z.literal(true).optional(),
  credentialOutputs: sharedCredentialOutputs.optional(),
  inputs,
  placement: z.discriminatedUnion('mode', [
    bundled, teamIdentity, sharedDependencyApproval.extend({
      mode: z.literal('shared'), omittedImage,
      local: z.strictObject({
        publicationId: id,
        deploymentId: id,
        origin: z.string().max(512).url(),
        credentialProvider: z.strictObject({ appId: id, environment: z.enum(['staging', 'production']), service: outputName }).optional(),
        identityProvider: z.strictObject({ appId: id, environment: z.enum(['staging', 'production']) }).optional(),
      }).optional(),
    }),
  ]),
  callback: z.strictObject({ definitionDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    consumerOrigin: z.string().max(512).url(), paths: callbackPaths.unwrap() }).optional(),
});
export type DependencyPlacement = z.infer<typeof dependencyPlacement>;
export type SharedDependencyApproval = z.infer<typeof sharedDependencyApproval>;
export type DependencyPlacementDraft = Omit<DependencyPlacement, 'placement' | 'callback'> & {
  placement: z.infer<typeof bundled> | { mode: 'shared'; requestId: string; omittedImage?: string } | z.infer<typeof teamIdentity>;
  callbackPaths?: string[];
};
