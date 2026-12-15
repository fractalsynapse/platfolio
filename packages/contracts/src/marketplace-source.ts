import { z } from 'zod';

export const marketplaceSourceFilePath = /^(?![.][.]?(?:\/|$))(?!.*\/[.][.]?(?:\/|$))[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/;
export const marketplaceSourceWorkflowPath = /^\.github\/workflows\/[A-Za-z0-9_.-]+\.ya?ml$/;

const file = z.strictObject({
  path: z.string().max(300).regex(marketplaceSourceFilePath),
  digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
});
const workflow = file.extend({ path: z.string().max(300).regex(marketplaceSourceWorkflowPath) });

export const MarketplaceSourceMaterialsSchema = z.strictObject({
  repository: z.string().max(256).regex(/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/),
  repositoryId: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  compose: file,
  overrides: file.array().max(8),
  profiles: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/).array().max(20),
  inventory: file.optional(),
  workflows: workflow.array().min(1).max(50),
  publicationWorkflow: workflow.shape.path,
}).refine(({ compose, overrides, inventory, workflows, profiles, publicationWorkflow }) => {
  const paths = [compose, ...overrides, ...(inventory ? [inventory] : []), ...workflows].map(({ path }) => path);
  return new Set(paths).size === paths.length && new Set(profiles).size === profiles.length &&
    workflows.some(({ path }) => path === publicationWorkflow) &&
    workflows.every(({ path }, index) => index === 0 || workflows[index - 1]!.path < path);
}, 'Source files, profiles, and workflows must match the reviewed selection');

export type MarketplaceSourceMaterials = z.infer<typeof MarketplaceSourceMaterialsSchema>;

export function marketplaceSourceMaterialsView({ inventory, ...materials }: MarketplaceSourceMaterials) {
  return { ...materials, ...(inventory ? { inventory } : {}) };
}
