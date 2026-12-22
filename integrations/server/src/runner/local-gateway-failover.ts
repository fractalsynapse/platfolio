import { X509Certificate } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { join } from 'node:path';
import { runnerDigest, runnerDocumentDigest, type RunnerSchemas as Model } from '../fleet/server-runner-wire.ts';
import { gatewayCertificates } from './gateway-certificate.ts';
import { gatewayLease } from './gateway-lease.ts';
import { convergeGatewayQuorum, gatewayQuorumPlan, gatewayQuorumRequest, stopGatewayQuorum, type GatewayIdentity } from './gateway-quorum.ts';
import { gatewayTools, openGatewayVrrp } from './gateway-vrrp.ts';
import { ingressInterface } from './ingress-network.ts';
import { verifyWorkspaceGateway } from './compose-proxy.ts';
import { paths } from './config.ts';
import { execute } from './preflight.ts';

type Routes = Model['SharedServerFleetRouteConfiguration'];
type Workspace = NonNullable<Routes['workspaceIngress']>;
type Floating = NonNullable<Workspace['floating']>;
type Evidence = NonNullable<Model['SharedServerFleetProxyObservation']['workspaceIngress']>;
type Material = NonNullable<Awaited<ReturnType<ReturnType<typeof gatewayCertificates>['update']>>>;
type Vrrp = Awaited<ReturnType<typeof openGatewayVrrp>>;

/** Keep VRRP and lease renewal running independently from API polling and proxy reloads. */
export function localGatewayFailover(onAddressChange: () => void) {
  const certificates = gatewayCertificates();
  let target: { routes: Routes; workspace: Workspace; floating: Floating; identity: GatewayIdentity; material?: Material } | undefined;
  let election: { fingerprint: string; vrrp: Vrrp; lease: ReturnType<typeof gatewayLease> } | undefined;
  let inFlight = false, generation = 0;
  let starting: Promise<void> | undefined;
  let address: string | undefined;
  let latest: Evidence | undefined;
  let proxyVersion: number | undefined;
  let proxyLeaf: string | undefined;
  let lastSample = 0;
  let nextToolSetup = 0;
  let vipUnverifiedSince: number | undefined;

  function setAddress(next: string | undefined) {
    if (address === next) return;
    address = next;
    vipUnverifiedSince = undefined;
    onAddressChange();
  }

  async function prepare(value: NonNullable<typeof target>, expected: number) {
    const { routes, workspace, floating, identity } = value;
    const network = ingressInterface(identity.address);
    const quorum = network?.prefixLength === floating.prefixLength && await gatewayQuorumPlan(paths.engine, routes, floating, identity);
    if (expected !== generation) return;
    if (!network || !quorum) {
      await election?.vrrp.close();
      election = undefined;
      setAddress(undefined);
      await stopGatewayQuorum();
      return;
    }
    const key = runnerDocumentDigest([workspace.revision, network.name, quorum.fingerprint]).slice(7);
    if (election?.fingerprint === key) return;
    if (election) await election.vrrp.close();
    election = undefined;
    setAddress(undefined);
    const directory = join(paths.engine, 'vrrp-' + key);
    const index = quorum.members.findIndex(member => member.runnerId === routes.runnerId);
    await convergeGatewayQuorum(quorum, routes.runnerId, identity);
    if (expected !== generation) { await stopGatewayQuorum(); return; }
    if (!await gatewayTools(floating.address)) {
      if (Date.now() < nextToolSetup) return;
      nextToolSetup = Date.now() + 300_000;
      await execute('/usr/bin/systemctl', ['start', 'platfolio-server-vrrp-dependencies.service'], { timeout: 250_000 });
      if (expected !== generation) return;
    }
    const vrrp = await openGatewayVrrp({ directory, network, address: floating.address,
      peers: quorum.trusted.filter(member => member.runnerId !== routes.runnerId).map(member => member.address),
      router: Number.parseInt(runnerDocumentDigest([routes.fleetId, floating.address]).slice(7, 9), 16) % 255 + 1,
      priority: 150 - 10 * index });
    if (expected !== generation) { await vrrp.close(); await stopGatewayQuorum(); return; }
    election = { fingerprint: key, vrrp, lease: gatewayLease((path, body) => gatewayQuorumRequest(identity, path, body)) };
  }

  async function tick() {
    if (inFlight || !target) return;
    inFlight = true;
    const current = target, currentElection = election, version = generation;
    const { workspace, floating, routes, identity, material } = current;
    const leafDigest = material ? runnerDigest(new X509Certificate(material.cert).raw) : undefined;
    let sample: Evidence = { revision: workspace.revision, dns: 'pending', https: 'pending',
      floating: { state: 'blocked', routesRevision: routes.revision } };
    try {
      if (!currentElection || !material || proxyVersion !== routes.revision || !leafDigest || proxyLeaf !== leafDigest) return;
      await Promise.all([
        verifyWorkspaceGateway(identity.address, workspace.workspaceDomain, material.cert, 1000),
        gatewayQuorumRequest(identity, '/v3/kv/range', { key: Buffer.from('/platfolio/gateway/member').toString('base64') }),
      ]);
      if (version !== generation || current !== target || currentElection !== election) return;
      const role = await currentElection.vrrp.eligible(true);
      sample = { revision: workspace.revision, dns: 'pending', https: 'verified',
        floating: { state: role === 'BACKUP' ? 'standby_ready' : 'blocked', routesRevision: routes.revision, leafDigest } };
      if (role !== 'MASTER') {
        await currentElection.vrrp.remove();
        setAddress(undefined);
        return;
      }
      const grant = await currentElection.lease();
      if (!grant || version !== generation || current !== target || currentElection !== election || !await currentElection.vrrp.claim(grant)) {
        await currentElection.vrrp.remove();
        setAddress(undefined);
        return;
      }
      setAddress(floating.address);
      // Early readback can happen before the first Caddy reload. Keep the lease
      // loop independent of that reload and verify the VIP on subsequent ticks.
      if (address === floating.address && vipProxyReady) {
        const dns = await resolves(floating.address, workspace.workspaceDomain);
        const serving = await verifyWorkspaceGateway(floating.address, workspace.workspaceDomain, material.cert, 750)
          .then(() => true, () => false);
        if (serving) {
          vipUnverifiedSince = undefined;
          sample = { revision: workspace.revision, dns: dns ? 'verified' : 'pending', https: 'verified',
            floating: { state: 'active', routesRevision: routes.revision, leafDigest, ownershipEpoch: grant.epoch } };
        } else {
          vipUnverifiedSince ??= Date.now();
          if (Date.now() - vipUnverifiedSince >= 5000) throw new Error('The floating proxy listener did not verify');
        }
      }
    } catch {
      sample = { revision: workspace.revision, dns: 'pending', https: 'pending',
        floating: { state: 'blocked', routesRevision: routes.revision } };
    }
    finally {
      if (currentElection && sample.https !== 'verified') {
        await currentElection.vrrp.eligible(false).catch(() => undefined);
      }
      if (version === generation) {
        if (sample.https !== 'verified') setAddress(undefined);
        latest = sample;
        lastSample = Date.now();
      }
      inFlight = false;
    }
  }

  // The engine sets this only after a VIP listener has passed local HTTPS.
  let vipProxyReady = false;
  const timer = setInterval(() => void tick(), 1000);
  timer.unref();

  return {
    async configure(routes: Routes, workspace: Workspace, identity: GatewayIdentity) {
      if (!workspace.floating) return;
      if (!target || target.routes.revision !== routes.revision) generation++;
      if (!target || target.workspace.revision !== workspace.revision) {
        await election?.vrrp.close();
        election = undefined;
        latest = undefined;
        setAddress(undefined);
      }
      const material = await certificates.update(routes, workspace, identity).catch(() => undefined);
      if (!target || routes.revision !== target.routes.revision || !identity.certificate.equals(target.identity.certificate) ||
          (material && target.material ? !material.cert.equals(target.material.cert) : material !== target.material)) {
        target = { routes, workspace, identity, floating: workspace.floating, ...(material ? { material } : {}) };
      }
      if (!starting) {
        starting = prepare(target, generation).catch(() => undefined).finally(() => { starting = undefined; });
      }
      return material;
    },
    verified(revision: number, material: Material | undefined, verifiedAddress?: string) {
      proxyVersion = revision;
      proxyLeaf = material ? runnerDigest(new X509Certificate(material.cert).raw) : undefined;
      vipProxyReady = Boolean(verifiedAddress && verifiedAddress === address);
    },
    address: () => address,
    observation: () => Date.now() - lastSample < 5000 ? latest : undefined,
    async withdraw() {
      if (!target) return;
      generation++;
      target = undefined;
      latest = undefined;
      proxyVersion = undefined;
      vipProxyReady = false;
      certificates.close();
      await election?.vrrp.close();
      election = undefined;
      setAddress(undefined);
      await starting;
      await stopGatewayQuorum().catch(() => undefined);
    },
  };
}

async function resolves(address: string, domain: string) {
  return Promise.race([lookup('platfolio-check.' + domain, { all: true }).then(records =>
    records.length > 0 && records.every(record => record.address === address), () => false),
  new Promise<boolean>(resolve => setTimeout(() => resolve(false), 750))]);
}
