import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { installationDeploymentControlVariable } from '../../../packages/contracts/src/installation-provider.ts';
import { bindOperatorReader } from './operator-reader.ts';

type Availability = components['schemas']['WorkspaceUpdateAvailability'];

export function bindWorkspaceUpdateAvailability(contract: ProductContract, context: KernelContext,
  config: Pick<BootConfig, 'customerLaunch' | 'build'>, env: NodeJS.ProcessEnv) {
  const teamId = config.customerLaunch?.teamId;
  const version = config.build.version;
  const provenance = env[installationDeploymentControlVariable];
  const status: Availability = provenance === 'repository_ci'
    ? { deploymentControl: 'repository_ci', status: 'repository_ci' }
    : provenance === 'hub_managed'
      ? { deploymentControl: 'hub_managed', status: 'binding_required' }
      : { deploymentControl: 'unverified', status: 'unverified' };

  return bindOperatorReader(contract, context, 'getWorkspaceUpdates', async (personId) => {
    const owner = teamId && await context.store.getTeamMember(teamId, personId);
    if (!owner || !owner.ok || owner.value.role !== 'owner') return { status: 403 };
    return { status: 200, body: { ...status, ...(version ? { installedVersion: version } : {}) } };
  });
}
