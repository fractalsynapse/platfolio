import { X509Certificate } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { join } from 'node:path';
import { runnerDigest, runnerDocumentDigest, type RunnerSchemas as Model } from '../fleet/server-runner-wire.ts';
import { gatewayCertificates } from './gateway-certificate.ts';
import { gatewayLease } from './gateway-lease.ts';
import { prepareGatewayListener, removeGatewayListener } from './gateway-listener.ts';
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
type LegacyHandoff = (workspace: Workspace, identity: GatewayIdentity, material?: Material) => Promise<{ epoch: number } | 'done' | undefined>;
type Vrrp = Awaited<ReturnType<typeof openGatewayVrrp>>;
type Election = { key: string; quorumFingerprint: string; identity: GatewayIdentity; vrrp: Vrrp;
  lease: ReturnType<typeof gatewayLease>; epoch?: number };

/** Keep VRRP and lease renewal running independently from API polling and proxy reloads. */
export function localGatewayFailover(onAddressChange: () => void, pendingHandoff?: LegacyHandoff) {
  const certificates = gatewayCertificates();
  let target: { routes: Routes; workspace: Workspace; floating: Floating; identity: GatewayIdentity; material?: Material } | undefined;
  let election: Election | undefined;
  let inFlight: Promise<void> | undefined;
  let generation = 0;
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
      await removeGatewayListener();
      election = undefined;
      setAddress(undefined);
      await stopGatewayQuorum();
      return;
    }
    const key = runnerDocumentDigest([workspace.revision, network, quorum.token, routes.runnerId]).slice(7);
    if (election?.key === key && election.quorumFingerprint === quorum.fingerprint) return;
    const index = quorum.members.findIndex(member => member.runnerId === routes.runnerId);
    const settings = { directory: join(paths.engine, 'vrrp-' + key), network, address: floating.address,
      peers: quorum.trusted.filter(member => member.runnerId !== routes.runnerId).map(member => member.address),
      router: Number.parseInt(runnerDocumentDigest([routes.fleetId, floating.address]).slice(7, 9), 16) % 255 + 1,
      priority: 150 - 10 * index };
    if (election?.key === key) {
      const existing = election;
      // A peer revocation changes the trust set inside the same Raft group.
      // Keep the existing VRRP process and its exclusive lease identity.
      await existing.vrrp.reconfigure(settings);
      if (expected !== generation) return;
      await convergeGatewayQuorum(quorum, routes.runnerId, identity);
      if (expected === generation && existing === election) {
        existing.quorumFingerprint = quorum.fingerprint;
        existing.identity = identity;
      }
      return;
    }
    if (election) await election.vrrp.close();
    election = undefined;
    setAddress(undefined);
    await convergeGatewayQuorum(quorum, routes.runnerId, identity);
    if (expected !== generation) return;
    if (!await gatewayTools(floating.address)) {
      if (Date.now() < nextToolSetup) return;
      nextToolSetup = Date.now() + 300_000;
      await execute('/usr/bin/systemctl', ['start', 'platfolio-server-vrrp-dependencies.service'], { timeout: 250_000 });
      if (expected !== generation) return;
    }
    await prepareGatewayListener(network, floating.address);
    if (expected !== generation) return;
    const vrrp = await openGatewayVrrp(settings);
    if (expected !== generation) { await vrrp.close(); return; }
    const next: Election = { key, quorumFingerprint: quorum.fingerprint, identity, vrrp,
      lease: gatewayLease((path, body) => gatewayQuorumRequest(next.identity, path, body)) };
    election = next;
  }

  async function tick(current: NonNullable<typeof target>) {
    const currentElection = election, version = generation;
    const isCurrent = () => version === generation && current === target && currentElection === election;
    const { workspace, floating, routes, identity, material } = current;
    const leafDigest = material ? runnerDigest(new X509Certificate(material.cert).raw) : undefined;
    let sample: Evidence = { revision: workspace.revision, dns: 'pending', https: 'pending',
      floating: { state: 'blocked', routesRevision: routes.revision } };
    try {
      if (!currentElection) return;
      if (pendingHandoff) {
        const handoff = await pendingHandoff(workspace, identity, material).catch(() => undefined);
        if (handoff === 'done') pendingHandoff = undefined;
        else if (handoff && isCurrent()) {
          const grant = await currentElection.lease.acquire(handoff.epoch);
          if (grant && isCurrent()) await currentElection.vrrp.eligible(true);
          if (grant && isCurrent() && await currentElection.vrrp.claim(grant, true)) {
            currentElection.epoch = grant.epoch;
            setAddress(floating.address);
            pendingHandoff = undefined;
            console.info('Retained the private gateway address across the legacy engine replacement.');
            // Keep the adopted address while certificate replication has its
            // first opportunity to feed the ordinary gateway loop.
            if (!material) {
              sample = { revision: workspace.revision, dns: 'pending', https: 'verified',
                floating: { state: 'blocked', routesRevision: routes.revision } };
              return;
            }
          }
        }
      }
      if (!material || proxyVersion !== routes.revision || !leafDigest || proxyLeaf !== leafDigest) {
        if (currentElection.vrrp.holdsAddress()) sample = { ...sample, https: 'verified' };
        return;
      }
      await verifyWorkspaceGateway(identity.address, workspace.workspaceDomain, material.cert, 1000);
      if (!isCurrent()) return;
      const role = await currentElection.vrrp.eligible(true);
      if (!isCurrent()) return;
      sample = { revision: workspace.revision, dns: 'pending', https: 'verified',
        floating: { state: 'blocked', routesRevision: routes.revision, leafDigest } };
      // Keepalived nominates a new candidate. An existing healthy owner can
      // retain the IP while its linearizable lease is renewed during an election.
      if (role !== 'MASTER' && !currentElection.vrrp.holdsAddress()) {
        await currentElection.vrrp.remove();
        if (isCurrent()) setAddress(undefined);
        if (role === 'BACKUP' && await gatewayQuorumRequest(currentElection.identity, '/v3/kv/range',
          { key: Buffer.from('/platfolio/gateway/member').toString('base64') }).then(() => true, () => false)) {
          sample.floating!.state = 'standby_ready';
        }
        return;
      }
      const grant = await currentElection.lease.acquire().then(value => ({ value }), () => undefined);
      if (!isCurrent()) return;
      if (grant?.value && await currentElection.vrrp.claim(grant.value)) {
        currentElection.epoch = grant.value.epoch;
        if (isCurrent()) setAddress(floating.address);
      } else if (grant || !currentElection.vrrp.holdsAddress()) {
        // Transient quorum failure cannot renew the address. The previously
        // granted kernel lifetime remains the limit until quorum recovers.
        if (!isCurrent()) return;
        await currentElection.vrrp.remove();
        setAddress(undefined);
        return;
      }
      // Early readback can happen before the first Caddy reload. Keep the lease
      // loop independent of that reload and verify the VIP on subsequent ticks.
      const epoch = currentElection.epoch;
      if (isCurrent() && address === floating.address && vipProxyReady && epoch !== undefined) {
        const [dns, serving] = await Promise.all([
          resolves(floating.address, workspace.workspaceDomain),
          verifyWorkspaceGateway(floating.address, workspace.workspaceDomain, material.cert, 750).then(() => true, () => false),
        ]);
        if (!isCurrent()) return;
        if (serving && currentElection.vrrp.holdsAddress()) {
          vipUnverifiedSince = undefined;
          sample = { revision: workspace.revision, dns: dns ? 'verified' : 'pending', https: 'verified',
            floating: { state: 'active', routesRevision: routes.revision, leafDigest, ownershipEpoch: epoch } };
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
      if (isCurrent()) {
        if (sample.https !== 'verified') {
          await currentElection?.vrrp.eligible(false).catch(() => undefined);
          if (isCurrent()) setAddress(undefined);
        }
      }
      if (isCurrent()) {
        latest = sample;
        lastSample = Date.now();
      }
    }
  }

  // The engine sets this only after a VIP listener has passed local HTTPS.
  let vipProxyReady = false;
  const timer = setInterval(() => {
    if (inFlight || !target) return;
    inFlight = tick(target).finally(() => { inFlight = undefined; });
  }, 1000);
  timer.unref();

  async function withdraw(stopQuorum = true) {
    if (!target) return;
    generation++;
    target = undefined;
    latest = undefined;
    proxyVersion = undefined;
    vipProxyReady = false;
    const retiring = election;
    election = undefined;
    certificates.close();
    await retiring?.vrrp.close();
    setAddress(undefined);
    await starting;
    await inFlight;
    // A successor can claim immediately after confirmed removal. If any
    // readback fails, the existing lease expiration still fences the address.
    if (retiring && await retiring.vrrp.verifyAddressAbsent().catch(() => false)) {
      const released = await retiring.lease.release().catch(() => false);
      if (released) console.info('Released the Server gateway lease after verifying that the local address was absent.');
    }
    if (stopQuorum) {
      await removeGatewayListener();
      await stopGatewayQuorum().catch(() => undefined);
    }
  }

  return {
    async configure(routes: Routes, workspace: Workspace, identity: GatewayIdentity, passiveCertificateRelay = false) {
      if (!workspace.floating) return;
      if (!target || target.workspace.revision !== workspace.revision) {
        generation++;
        target = undefined;
        await election?.vrrp.close();
        election = undefined;
        latest = undefined;
        setAddress(undefined);
      }
      const material = await certificates.update(routes, workspace, identity, passiveCertificateRelay).catch(() => undefined);
      if (!target || routes.revision !== target.routes.revision || !identity.certificate.equals(target.identity.certificate) ||
          (material && target.material ? !material.cert.equals(target.material.cert) : material !== target.material)) {
        generation++;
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
    prepared: () => Boolean(election),
    observation: () => Date.now() - lastSample < 5000 ? latest : undefined,
    withdraw,
    async shutdown() {
      clearInterval(timer);
      // A planned service replacement keeps this host's Raft voter available.
      await withdraw(false);
    },
  };
}

async function resolves(address: string, domain: string) {
  return Promise.race([lookup('platfolio-check.' + domain, { all: true }).then(records =>
    records.length > 0 && records.every(record => record.address === address), () => false),
  new Promise<boolean>(resolve => setTimeout(() => resolve(false), 750))]);
}
