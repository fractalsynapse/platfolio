import { readFile } from 'node:fs/promises';
import { X509Certificate } from 'node:crypto';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { runnerDigest, type RunnerSchemas as Model } from '../fleet/server-runner-wire.ts';
import { loadManagedEngineConfiguration, paths, type ManagedEngineConfig } from './config.ts';
import { verifyWorkspaceGateway } from './compose-proxy.ts';
import type { FleetUpdaterState } from './fleet-update.ts';
import { releaseLegacyGatewayEpoch } from './gateway-lease.ts';
import { gatewayQuorumRequest, type GatewayIdentity } from './gateway-quorum.ts';
import { gatewayAddressPresent } from './gateway-vrrp.ts';
import { ingressInterface } from './ingress-network.ts';
import { execute, runnerVersion, runsInstalledRunner } from './preflight.ts';

type Workspace = NonNullable<Model['SharedServerFleetRouteConfiguration']['workspaceIngress']>;
type ApplyingSample = { assignmentId: string; observation: Model['SharedServerFleetObservation'] };

/** Warm the separate controller while the legacy engine is still serving. */
export async function prepareLegacyGatewayService() {
  const config = await loadManagedEngineConfiguration().catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!config || !await readLegacyGatewayHandoff(config).catch(() => undefined)) return;
  await execute('/usr/bin/systemctl', ['start', '--no-block', 'platfolio-server-gateway.service'], { timeout: 5000 });
  const deadline = Date.now() + 12_000;
  do {
    const readiness = await readFile('/run/platfolio-server-gateway/status.json', 'utf8')
      .then(value => JSON.parse(value) as { prepared?: boolean; material?: { cert: string }; observedAt: number }, () => undefined);
    if (readiness?.prepared && readiness.material?.cert && Date.now() - readiness.observedAt < 2000) return;
    await wait(200);
  } while (Date.now() < deadline);
  throw new Error('The replacement gateway was not ready to receive the active address');
}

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
  return async (workspace: Workspace, identity: GatewayIdentity, material?: { cert: Buffer }) => {
    const target = workspace.floating;
    if (!target || workspace.revision !== ingress.revision || Date.now() - Date.parse(observedAt) > 30_000) return 'done' as const;
    // The old engine must have exited. An unchanged package path alone is
    // not enough because dpkg has already replaced the executable inode.
    if (!await runsInstalledRunner('platfolio-server-engine.service')) return;
    const network = ingressInterface(identity.address);
    if (!network || network.prefixLength !== target.prefixLength) return;
    const present = await gatewayAddressPresent(network, target.address);
    if (present === undefined) return;
    if (present) {
      // The issuing gateway uses its local certificate slot. Only
      // other gateways use the peer certificate cache.
      if (!material) return;
      const certificate = new X509Certificate(material.cert);
      if (runnerDigest(certificate.raw) !== floating.leafDigest) return;
      await verifyWorkspaceGateway(identity.address, workspace.workspaceDomain, material.cert, 400);
      return { epoch };
    }
    const released = await releaseLegacyGatewayEpoch((path, body) => gatewayQuorumRequest(identity, path, body), epoch);
    if (released) console.info('Released the stopped legacy Server gateway lease after verifying that the local address was absent.');
    return 'done' as const;
  };
}
