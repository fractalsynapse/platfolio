import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RunnerSchemas as Model } from '../fleet/server-runner-wire.ts';
import { paths, type ManagedEngineConfig } from './config.ts';
import type { FleetUpdaterState } from './fleet-update.ts';
import { releaseLegacyGatewayEpoch } from './gateway-lease.ts';
import { gatewayQuorumRequest, type GatewayIdentity } from './gateway-quorum.ts';
import { gatewayAddressPresent } from './gateway-vrrp.ts';
import { ingressInterface } from './ingress-network.ts';
import { runnerVersion, runsInstalledRunner } from './preflight.ts';

type Workspace = NonNullable<Model['SharedServerFleetRouteConfiguration']['workspaceIngress']>;
type ApplyingSample = { assignmentId: string; observation: Model['SharedServerFleetObservation'] };

export async function readLegacyGatewayHandoff(config: ManagedEngineConfig) {
  const [state, sample] = await Promise.all([
    readFile(join(paths.updater, 'state.json'), 'utf8').then(value => JSON.parse(value) as FleetUpdaterState),
    readFile(join(paths.updater, 'observation.json'), 'utf8').then(value => JSON.parse(value) as ApplyingSample),
  ]);
  const intent = state.intent;
  if (intent?.phase !== 'installing' || intent.previous.release.version !== '0.13.16' ||
      intent.assignment.desiredRelease.version !== runnerVersion || intent.assignment.id !== sample.assignmentId ||
      intent.assignment.runnerId !== config.runnerId || intent.assignment.fleetId !== config.fleetId ||
      intent.assignment.bindingRevision !== config.bindingRevision || !(Date.parse(intent.assignment.expiresAt) > Date.now())) return;
  const { update, artifactDigest, bindingRevision, observedAt, proxy } = sample.observation;
  const ingress = proxy.workspaceIngress;
  const floating = ingress?.floating;
  const age = Date.now() - Date.parse(observedAt);
  if (update?.state !== 'applying' || update.assignmentId !== intent.assignment.id ||
      update.generation !== intent.assignment.generation || bindingRevision !== config.bindingRevision || !(age >= 0 && age <= 30_000) ||
      artifactDigest !== intent.previous.native.artifactDigest || proxy.state !== 'verified' ||
      ingress?.https !== 'verified' || floating?.state !== 'active' || !floating.ownershipEpoch) return;

  const epoch = floating.ownershipEpoch;
  return async (workspace: Workspace, identity: GatewayIdentity) => {
    const target = workspace.floating;
    if (!target || workspace.revision !== ingress.revision || Date.now() - Date.parse(observedAt) > 30_000) return 'done' as const;
    // The old engine must have exited. An unchanged package path alone is
    // not enough because dpkg has already replaced the executable inode.
    if (!await runsInstalledRunner('platfolio-server-engine.service')) return;
    const network = ingressInterface(identity.address);
    if (!network || network.prefixLength !== target.prefixLength) return;
    const present = await gatewayAddressPresent(network, target.address);
    if (present === undefined) return;
    if (present) return { epoch };
    const released = await releaseLegacyGatewayEpoch((path, body) => gatewayQuorumRequest(identity, path, body), epoch);
    if (released) console.info('Released the stopped legacy Server gateway lease after verifying that the local address was absent.');
    return 'done' as const;
  };
}
