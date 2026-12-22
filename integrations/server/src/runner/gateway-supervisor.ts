import { readFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import type { SpecDocument } from '@platfolio/api-contract';
import type { RunnerSchemas as Model } from '../fleet/server-runner-wire.ts';
import { checkIngressCertificate } from './certificates.ts';
import { jsonFile, loadManagedEngineConfiguration } from './config.ts';
import { localFleetPeer } from './local-fleet-peer.ts';
import { localGatewayFailover } from './local-gateway-failover.ts';
import { readLegacyGatewayHandoff } from './legacy-gateway-handoff.ts';

const statusFile = '/run/platfolio-server-gateway/status.json';
const stateLifetime = 5000;
type Observation = NonNullable<Model['SharedServerFleetProxyObservation']['workspaceIngress']>;
type Status = { observedAt: number; revision?: number; address?: string; observation?: Observation;
  material?: { cert: string; key: string } };

export async function gatewayStatus() {
  const document = await readFile(statusFile, 'utf8').then(value => JSON.parse(value) as Status, (error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (document && Date.now() - document.observedAt < stateLifetime) return document;
}

export function gatewayMaterial(status: Status | undefined, workspace: { workspaceDomain: string; revision: number } | undefined) {
  if (!workspace || status?.revision !== workspace.revision || !status.material) return;
  const { cert, key } = status.material;
  return checkIngressCertificate(workspace.workspaceDomain, Buffer.from(cert), Buffer.from(key));
}

/** Keep the fenced VIP and gateway certificates alive across execution engine and enrollment restarts. */
export async function superviseGateway(contract: SpecDocument) {
  const config = await loadManagedEngineConfiguration();
  const { fleetId, runnerId, bindingRevision } = config;
  if (!fleetId || !runnerId || !bindingRevision) return;
  const peer = await localFleetPeer(contract, { ...config, fleetId, runnerId, bindingRevision });
  const gateway = localGatewayFailover(() => {});
  let legacyHandoff = await readLegacyGatewayHandoff(config).catch(() => undefined);
  let stopping = false;
  const stop = () => { stopping = true; };
  process.once('SIGTERM', stop);
  try {
    while (!stopping) {
      try {
        const next = await peer.current();
        const workspace = next?.configuration.workspaceIngress;
        if (!next || workspace?.role !== 'gateway' || !workspace.floating) {
          await gateway.withdraw();
          await jsonFile(statusFile, { observedAt: Date.now() } satisfies Status);
        } else {
          if (legacyHandoff && await legacyHandoff(workspace, next.material).catch(() => false)) legacyHandoff = undefined;
          const material = await gateway.configure(next.configuration, workspace, next.material);
          const address = gateway.address();
          // The gateway probes the actual direct and floating Caddy listeners
          // before reporting them verified. Neither probe needs the engine socket.
          gateway.verified(next.configuration.revision, material, address);
          const observation = gateway.observation();
          await jsonFile(statusFile, { observedAt: Date.now(), revision: workspace.revision,
            ...(address ? { address } : {}), ...(observation ? { observation } : {}),
            ...(material ? { material: { cert: material.cert.toString(), key: material.key.toString() } } : {}),
          } satisfies Status);
        }
      } catch {
        // The previous bounded observation expires if local verification stops.
        await gateway.withdraw().catch(() => undefined);
      }
      if (!stopping) await wait(500);
    }
  } finally {
    await gateway.shutdown();
    process.off('SIGTERM', stop);
  }
}
