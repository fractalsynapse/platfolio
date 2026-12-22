import { access, readFile } from 'node:fs/promises';
import { createPrivateKey, randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import type { SpecDocument } from '@platfolio/api-contract';
import type { RunnerSchemas as Model } from '../fleet/server-runner-wire.ts';
import { checkIngressCertificate } from './certificates.ts';
import { nvidiaRunnerGpus, runnerCapacity } from './capacity.ts';
import { jsonFile, loadManagedEngineConfiguration } from './config.ts';
import type { FleetUpdaterState } from './fleet-update.ts';
import { engineRequest, fleetRunnerHttp } from './http.ts';
import { localFleetPeer } from './local-fleet-peer.ts';
import { localGatewayFailover } from './local-gateway-failover.ts';
import { readLegacyGatewayHandoff } from './legacy-gateway-handoff.ts';

const statusFile = '/run/platfolio-server-gateway/status.json';
export const packagedGatewayUnit = '/usr/lib/systemd/system/platfolio-server-gateway.service';
const stateLifetime = 5000;
type Observation = NonNullable<Model['SharedServerFleetProxyObservation']['workspaceIngress']>;
type Status = { observedAt: number; prepared?: boolean; legacyEngine?: boolean; revision?: number; address?: string; observation?: Observation;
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
  const binding = { fleetId, runnerId, bindingRevision };
  const key = createPrivateKey({ key: Buffer.from(config.privateKey, 'base64url'), format: 'der', type: 'pkcs8' });
  const http = fleetRunnerHttp(config.settings.api, contract, binding, key);
  const capacity = runnerCapacity('/var/lib', nvidiaRunnerGpus);
  const legacyHandoff = await readLegacyGatewayHandoff(config).catch(() => undefined);
  const gateway = localGatewayFailover(() => {}, legacyHandoff);
  let stopping = false;
  let legacyReporting = false;
  let nextLegacyReport = 0;
  async function reportLegacyOwnership(observation: Observation) {
    const installed = JSON.parse(await engineRequest('/installed-release')) as FleetUpdaterState['installed'];
    if (installed.release.version !== '0.13.16') return;
    const current = await capacity();
    if (!current) return;
    const proxy = JSON.parse(await engineRequest('/proxy')) as Model['SharedServerFleetProxyObservation'];
    if (proxy.state !== 'verified' || proxy.imageDigest !== installed.release.proxyDigest ||
        proxy.workspaceIngress?.revision !== observation.revision) return;
    await http('recordSharedServerFleetObservation', 'observations', {
      bindingRevision: binding.bindingRevision, observedAt: new Date().toISOString(), capacity: current,
      installedRelease: installed.release, artifactDigest: installed.native.artifactDigest,
      proxy: { ...proxy, workspaceIngress: observation },
    } satisfies Model['SharedServerFleetObservation'], randomUUID());
  }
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
          // During a native rollback the legacy engine must bind the
          // certificate relay before it starts publishing its proxy routes.
          // Keep the VIP, cached certificate and Caddy listeners running.
          const legacyEngine = await access(packagedGatewayUnit).then(() => false, (error: NodeJS.ErrnoException) => {
            if (error.code !== 'ENOENT') throw error;
            return true;
          });
          const material = await gateway.configure(next.configuration, workspace, next.material, legacyEngine);
          const address = gateway.address();
          // The gateway probes the actual direct and floating Caddy listeners
          // before reporting them verified. Neither probe needs the engine socket.
          gateway.verified(next.configuration.revision, material, address);
          const observation = gateway.observation();
          await jsonFile(statusFile, { observedAt: Date.now(), revision: workspace.revision, prepared: gateway.prepared(), legacyEngine,
            ...(address ? { address } : {}), ...(observation ? { observation } : {}),
            ...(material ? { material: { cert: material.cert.toString(), key: material.key.toString() } } : {}),
          } satisfies Status);
          if (observation?.https === 'verified' && Date.now() >= nextLegacyReport && !legacyReporting) {
            // An old engine reports its local proxy, but cannot describe
            // active ownership or standby readiness from the retained service.
            nextLegacyReport = Date.now() + 5000;
            legacyReporting = true;
            void reportLegacyOwnership(observation).catch(() => {}).finally(() => { legacyReporting = false; });
          }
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
