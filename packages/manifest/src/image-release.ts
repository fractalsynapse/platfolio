import { isDeepStrictEqual } from 'node:util';
import type { EnvironmentPlan } from '@platfolio/contracts';

/**
 * Image-only updates keep the target's full recipe. A pre-deploy command needs
 * a separate review because an image switch alone cannot verify its effects.
 */
export function sameImageReleaseRecipe(current: EnvironmentPlan | undefined, candidate: EnvironmentPlan | undefined): boolean {
  if (!current || !candidate || current.services.some(({ preDeployCommand }) => preDeployCommand) ||
    candidate.services.some(({ preDeployCommand }) => preDeployCommand)) return false;
  const recipe = ({ services, ...environment }: EnvironmentPlan) => ({
    ...environment,
    services: services.map(({ image, digest, ...configuration }) => configuration),
  });
  return isDeepStrictEqual(recipe(current), recipe(candidate));
}
