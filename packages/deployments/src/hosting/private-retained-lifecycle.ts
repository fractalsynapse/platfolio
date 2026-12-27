import { MarketplaceRecoveryBlocked, physicalServiceName, type HostingTarget, type RailwayInfraProvider,
  type EnvironmentRemovalCommand, type RetainedLifecycleCommand } from '@platfolio/contracts';
import { buildImagesMatchPlan } from '../../../contracts/src/spoke-registry-key.ts';
import type { RegistryCredential, ReleaseSources } from './private-railway-execution.ts';
import { authorizeReviewedImages } from './reviewed-image-access.ts';

type Perform = <T>(target: HostingTarget, run: (driver: RailwayInfraProvider,
  credentials: Map<string, RegistryCredential>) => Promise<T>, credentials?: Map<string, RegistryCredential>,
  upstreamRedeploy?: boolean) => Promise<T>;

export function privateRetainedLifecycle(team: string, sources: ReleaseSources, perform: Perform) {
  return async function lifecycle(input: RetainedLifecycleCommand | EnvironmentRemovalCommand) {
    const { target, plan, pin } = input;
    const [recipe] = plan.environments;
    const changed = () => new MarketplaceRecoveryBlocked('recovery-placement-changed');
    if (!target.workspaceId || target.teamId !== team || target.provider !== 'railway' || target.build && target.artifact ||
        plan.teamId !== team || plan.instanceId !== target.id || plan.provider !== 'railway' || plan.environments.length !== 1 ||
        recipe?.name !== pin.environment || plan.planHash !== pin.planHash || recipe.buckets.length ||
        target.build && !buildImagesMatchPlan(plan, pin.environment, target.build.images)) throw changed();

    return perform(target, async (driver, credentials) => {
      if (input.mode === 'review_remove' && !input.stopped) {
        return driver.reviewEnvironmentRemoval(target.id, pin, recipe, input.stopped);
      }
      if (input.mode === 'remove') {
        const { placement } = input.removal;
        if (placement.projectId !== pin.projectId ||
            placement.workloads.length !== recipe.services.length + recipe.databases.length ||
            ![...recipe.services, ...recipe.databases].every(({ name }) =>
              placement.workloads.some((row) => row.name === name))) throw changed();
        return driver.removeAppEnvironment(target.id, pin, input.removal, input.projectName);
      }
      const snapshot = await driver.readState(target.id);
      if (snapshot.projectExternalId !== pin.projectId) throw changed();
      const retained = target.artifact && await sources.retained(target.artifact);
      const resolved = recipe.services.map((service) => {
        const published = service.image + '@' + service.digest;
        const current = snapshot.services.find(({ name, environment }) =>
          environment === recipe.name && name === physicalServiceName(service.name, environment));
        if (!current || !current.image.endsWith('@' + service.digest) ||
            target.artifact && !target.artifact.images.includes(published) ||
            current.image !== published && retained?.images.get(published) !== current.image) throw changed();
        return { ...service, image: current.image.slice(0, current.image.lastIndexOf('@')) };
      });
      const deployed = { ...recipe, services: resolved };
      if (input.mode === 'review_remove') return driver.reviewEnvironmentRemoval(target.id, pin, deployed, input.stopped);
      if (input.mode === 'review_stop') return driver.reviewRetainedEnvironment(target.id, pin, deployed);
      if (input.mode === 'stop') return driver.stopRetainedEnvironment(target.id, pin, deployed, input.saved);

      const images = resolved.map(({ name, image, digest }) => ({ service: name, image: image + '@' + digest }));
      const access = await authorizeReviewedImages(sources, target, images, credentials, input.mode === 'review_resume');
      if (access !== 'ready') throw new MarketplaceRecoveryBlocked('recovery-image-unavailable');
      if (input.mode === 'review_resume') {
        return driver.reviewRetainedResume(target.id, pin, deployed, input.saved, input.bindingVariables);
      }
      return driver.resumeRetainedEnvironment(target.id, pin, deployed, input.saved, input.bindingVariables);
    }, undefined, Boolean(sources.upstream));
  };
}
