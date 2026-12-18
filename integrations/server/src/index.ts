import { canRollbackFleetApp, observeFleetApp, queueFleetApp, reviewFleetApp } from './fleet/app-deployments.ts';
import { queueFleetDecision } from './fleet/delegation.ts';
import { applyFleetReview, reviewFleetChange, reviewInboundFleetOffer } from './fleet/review.ts';
import { prepareFleetDownload, takeFleetDownload, verifyFleetLauncher } from './fleet/shared-fleet-installer.ts';
import { admittedFleetRelease } from './fleet/admitted-release.ts';
import { claimFleetOffer, convergeFleetRelease, fleetInventory, fleetPeerConfiguration, fleetRollout, issueFleetUpdate, listFleetOffers, observeFleetRunner, readFleetExecutionPlan, readFleetRecipe, submitFleetOffer, readFleetWorkload } from './fleet/shared-server-fleet.ts';
import { serverPayload, type ServerPayload } from '../../../packages/contracts/src/app-provider-integrations.ts';
import { openSshServerRunner } from './ssh.ts';
import { serverConnection, serverDeployment, observedDeployment, type ServerConnection, type ServerDeployment } from './contract.ts';
export type { ServerConnection, ServerDeployment } from './contract.ts';
import { defineRuntimeIntegration } from '../../../packages/plugin-sdk/src/runtime-integration.ts';

export interface ServerRunner {
  /** The installation verifies this key before starting the brokered SSH session. */
  hostKey(target: ServerConnection): Promise<string>;
  /** Invoke the operator-installed Compose runner using a structured, scoped request. */
  invoke(target: ServerConnection, command: 'deploy' | 'status' | 'rollback' | 'preview' | 'rollback-check' | 'redeploy', deployment: ServerDeployment, payload?: ServerPayload): Promise<unknown>;
}

function connect(input: ServerConnection, runner: ServerRunner) {
  const target = serverConnection.parse(input);
  async function run(action: Parameters<ServerRunner['invoke']>[1], selected: ServerDeployment, payload?: ServerPayload) {
    const plan = serverDeployment.parse(selected);
    if (await runner.hostKey(target) !== target.hostKeyFingerprint) throw new Error('SSH host key verification failed');
    const result = observedDeployment.parse(await runner.invoke(target, action, plan, payload && serverPayload.parse(payload)));
    if (result.project !== plan.project || result.planDigest !== plan.planDigest ||
        JSON.stringify([...result.images].sort()) !== JSON.stringify([...plan.images].sort())) {
      throw new Error('Server reported a different deployment');
    }
    return result;
  }
  return {
    deploy: (plan: ServerDeployment, payload?: ServerPayload) => run('deploy', plan, payload),
    preview: (plan: ServerDeployment, payload: ServerPayload) => run('preview', plan, payload),
    rollbackCheck: (plan: ServerDeployment, payload: ServerPayload) => run('rollback-check', plan, payload),
    redeploy: (plan: ServerDeployment, payload: ServerPayload) => run('redeploy', plan, payload),
    status: (plan: ServerDeployment, payload?: ServerPayload) => run('status', plan, payload),
    rollback: (plan: ServerDeployment, payload?: ServerPayload) => run('rollback', plan, payload),
  };
}

function workspaceOrigins(name: string, suffix: string) {
  const origins = [name, name + '-api', name + '-identity', name + '-registry'].map(label => {
    if (!/^[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(label) || label.length + 1 + suffix.length > 253) {
      throw new Error('Use a shorter DNS-compatible workspace name for this host');
    }
    return new URL('https://' + label + '.' + suffix).origin;
  });
  return { site: origins[0]!, api: origins[1]!, identity: origins[2]!, registry: origins[3]! };
}

export default defineRuntimeIntegration(() => ({
  installation: { workspaceOrigins, fleetInventory, fleetRollout, fleet: { canRollbackFleetApp, observeFleetApp, queueFleetApp, reviewFleetApp, admittedFleetRelease, claimFleetOffer, convergeFleetRelease, issueFleetUpdate, listFleetOffers, observeFleetRunner, readFleetExecutionPlan, readFleetRecipe, submitFleetOffer, readFleetWorkload, fleetPeerConfiguration,
    prepareFleetDownload, takeFleetDownload, verifyFleetLauncher, applyFleetReview, reviewFleetChange, queueFleetDecision, reviewInboundFleetOffer } },
  hosting: { connect, openSshServerRunner },
}));
