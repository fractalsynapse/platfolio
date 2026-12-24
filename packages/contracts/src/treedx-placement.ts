import { z } from 'zod';

import { dependencyService, deploymentInputName, sharedDependencyApproval } from './shared-dependency-placement.ts';

const service = dependencyService;
export const treeDxOutputs = { origin: 'value', repository: 'value', token: 'secret' } as const;
export const treeDxPlacement = z.strictObject({
  id: service,
  inputs: z.array(z.strictObject({
    service,
    input: deploymentInputName,
    output: z.enum(['origin', 'repository', 'token']),
  })).min(1).max(100),
  placement: z.discriminatedUnion('mode', [
    z.strictObject({ mode: z.literal('bundled'), service }),
    sharedDependencyApproval.extend({ mode: z.literal('shared'),
      omittedImage: z.string().max(512).regex(/^\S+@sha256:[a-f0-9]{64}$/).optional() }),
  ]),
});
export type TreeDxPlacement = z.infer<typeof treeDxPlacement>;
export type TreeDxPlacementDraft = Omit<TreeDxPlacement, 'placement'> & {
  placement: Extract<TreeDxPlacement['placement'], { mode: 'bundled' }> | { mode: 'shared'; requestId: string; omittedImage?: string };
};
