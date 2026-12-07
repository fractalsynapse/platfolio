import { isDeepStrictEqual } from 'node:util';
import {
  MarketplaceRecoveryBlocked, type AppBackupCommand, type AppBackupInventory, type AppCheckpointResult,
  type HostingTarget, type RailwayInfraProvider,
} from '@platfolio/contracts';
import { buildImagesMatchPlan } from '../../../packages/contracts/src/spoke-registry-key.ts';
import type { ReleaseSources } from './private-railway-execution.ts';

type Result = AppBackupInventory | AppCheckpointResult | Awaited<ReturnType<RailwayInfraProvider['configureAppBackupSchedule']>>;
type Perform = (target: HostingTarget, execute: (driver: RailwayInfraProvider) => Promise<Result>) => Promise<Result>;

export function privateAppBackups(team: string, sources: ReleaseSources, perform: Perform) {
  return async (input: AppBackupCommand) => {
    const { target, plan, pin } = input;
    const recipe = plan.environments[0];
    if (!target.workspaceId || target.teamId !== team || target.provider !== 'railway' ||
        plan.teamId !== team || plan.instanceId !== target.id || plan.provider !== 'railway' ||
        plan.environments.length !== 1 || recipe?.name !== pin.environment || plan.planHash !== pin.planHash) {
      throw new MarketplaceRecoveryBlocked('recovery-placement-changed');
    }
    return perform(target, async (driver) => {
      if (input.mode === 'inventory') return driver.readAppBackupInventory(target.id, pin, recipe);
      if (input.mode === 'schedule') return driver.configureAppBackupSchedule(target.id, pin, recipe, input);
      try {
        if (target.artifact && !target.build) {
          const artifact = target.artifact;
          const retained = await sources.retained(artifact, true);
          if (!retained || recipe.services.some(({ image, digest }) => {
            const releaseImage = image + '@' + digest;
            return !artifact.images.includes(releaseImage) || !retained.images.get(releaseImage)?.endsWith('@' + digest);
          })) throw new Error('Missing retained release');
        } else if (target.build && !target.artifact && sources.verifyBuild && buildImagesMatchPlan(plan, pin.environment, target.build.images)) {
          await sources.verifyBuild(target);
        } else throw new Error('Missing verified release or build');
      } catch { throw new MarketplaceRecoveryBlocked('recovery-image-unavailable'); }
      if (input.mode === 'scheduled') return driver.readAppBackupInventory(target.id, pin, recipe, true);
      const expected = input.mode === 'checkpoint' ? input.checkpoint.data : undefined;
      const data = input.probe && await driver.readRecoveryProbe(await driver.readState(target.id), input.probe, pin.environment);
      if (input.mode === 'prepare') {
        const inventory = await driver.readAppBackupInventory(target.id, pin, recipe);
        return { ...inventory, ...(data ? { data } : {}) };
      }
      if (!isDeepStrictEqual(expected, data)) throw new MarketplaceRecoveryBlocked('recovery-data-mismatch');
      const captured = await driver.captureAppCheckpoint(target.id, pin, recipe, input.checkpoint);
      if (input.probe && captured.volumes.every(({ backup }) => backup)) {
        const after = await driver.readRecoveryProbe(await driver.readState(target.id), input.probe, pin.environment);
        if (!isDeepStrictEqual(data, after)) throw new MarketplaceRecoveryBlocked('recovery-data-mismatch');
      }
      return { ...captured, ...(data ? { data } : {}) };
    });
  };
}
