import { customerDeploymentCommands } from '@platfolio/deployments/hosting/customer-deployment-commands';
import { ReleaseSwitchBlocked } from '../../../../packages/contracts/src/marketplace-release-update.ts';
import { MarketplaceRecoveryBlocked } from '../../../../packages/contracts/src/marketplace-recovery.ts';
import { runPrivateImageChange } from '@platfolio/deployments/hosting/private-railway-execution';
import { registryAlias } from '../runtime.ts';
import type { KernelContext } from '@platfolio/kernel';
import type { RegisterCommand } from '../commands.ts';
import type { InstallationRuntime, SpokeHosting } from '../runtime.ts';

type Dependencies = Pick<InstallationRuntime & SpokeHosting,
  'hosting' | 'gatewayOrigin' | 'registryRetention' | 'bao' | 'team'>;

export function registerHosting(on: RegisterCommand, dependencies: Dependencies, context: KernelContext) {
  const { hosting, gatewayOrigin, registryRetention, bao, team } = dependencies;
  const deploy = customerDeploymentCommands(team, hosting, (target) => context.infra.forInstance(target), bao);
  on('hosting-staging-release', async (command, reply) => {
    const { target, plan, previous, bindingVariables, recovery, readOnly } = command.body;
    try { reply(200, await hosting.switchStagingRelease(target, plan, previous, bindingVariables, recovery, readOnly)); }
    catch (error) {
      if (!(error instanceof MarketplaceRecoveryBlocked || error instanceof ReleaseSwitchBlocked)) throw error;
      reply(409, { code: error.code });
    }
  });
  on([
    'hosting-rollback-images',
    'hosting-stage-build',
    'hosting-promote-build',
    'hosting-promote-release',
  ], async (command, reply) => {
    try { reply(200, await runPrivateImageChange(hosting, command)); }
    catch (error) {
      if (!(error instanceof ReleaseSwitchBlocked || error instanceof MarketplaceRecoveryBlocked)) throw error;
      reply(409, { code: error.code });
    }
  });
  on('hosting-app-backups', async (command, reply) => {
    try { reply(200, await hosting.backups(command.body)); }
    catch (error) {
      if (!(error instanceof MarketplaceRecoveryBlocked)) throw error;
      reply(409, { code: error.code });
    }
  });
  on('hosting-recovery-inventory', async (command, reply) => {
    const { target, plan, pin, verifyImages, probe } = command.body;
    try {
      const inventory = await hosting.readRecoveryInventory(target, plan, pin, async (artifact) => {
        if (!gatewayOrigin) return;
        const local = await (verifyImages ? registryRetention?.recoveryCopy(artifact) : registryRetention?.deploymentCopy(artifact));
        return local && new Map(local.images.map(({ published, retained }) => [published, registryAlias(gatewayOrigin, retained)]));
      }, probe);
      reply(200, inventory);
    } catch (error) {
      if (!(error instanceof MarketplaceRecoveryBlocked)) throw error;
      reply(409, { code: error.code });
    }
  });
  on('hosting-recovery-apply', async (command, reply) => {
    try {
      reply(200, await hosting.restoreRecovery(command.body, async (artifact) => Boolean(await registryRetention?.recoveryCopy(artifact))));
    } catch (error) {
      if (!(error instanceof MarketplaceRecoveryBlocked || error instanceof ReleaseSwitchBlocked)) throw error;
      reply(409, { code: error.code });
    }
  });
  on('hosting-redeploy-reviewed', async (command, reply) => {
    reply(200, await hosting.redeployReviewed(command.body));
  });
  on(['hosting-retained-lifecycle', 'hosting-environment-removal'], async (command, reply) => {
    try {
      reply(200, await hosting.retainedLifecycle(command.body));
    } catch (error) {
      if (!(error instanceof MarketplaceRecoveryBlocked)) throw error;
      reply(409, { code: error.code });
    }
  });
  on('hosting-volume-check', async (command, reply) => {
    reply(200, await hosting.verifyVolumes(command.body));
  });
  on('hosting-volume-choices', async (command, reply) => {
    const choices = await hosting.listVolumes(command.body).catch(() => undefined);
    reply(choices ? 200 : 503, choices ?? null);
  });
  on([
    'hosting-apply',
    'hosting-observe',
    'hosting-app-domains',
    'hosting-remove',
    'hosting-redeploy',
    'hosting-secret-presence',
    'hosting-draft-secret-presence',
    'hosting-draft-secret-save',
    'hosting-secret-place',
  ], async (command, reply) => {
    const outcome = await deploy(command);
    reply(outcome.status, outcome.body);
  });
}
