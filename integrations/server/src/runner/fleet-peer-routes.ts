import { X509Certificate } from 'node:crypto';
import { validateAgainst, type SpecDocument } from '@platfolio/api-contract';
import {
  privateDiscoveryAddress, runnerDigest, runnerDocumentDigest, verifyFleetRoutes, type RunnerSchemas as Model,
} from '../fleet/server-runner-wire.ts';
import { readFleetPeer } from '../fleet/fleet-peer-trust.ts';
import { proxyHostPattern, type PeerProxyConfiguration } from './compose-proxy.ts';

type Configuration = Model['SharedServerFleetRouteConfiguration'];
type TrustedEndpoint = { address: string; port: number; serverName: string; certificate: X509Certificate };

export const fleetPeerIdentity = (certificate: X509Certificate) => 'peer-' + runnerDigest(certificate.raw).slice(7);

/** Validate per-runner signed routes against independently admitted peer endpoints and TLS identities. */
export function acceptFleetRoutes(spec: SpecDocument, envelope: string, local: {
  fleetId: string;
  runnerId: string;
  issuerKey: string;
  domain: string;
  admittedPeers?: ReadonlyMap<string, TrustedEndpoint>;
  active?: Configuration;
}) {
  const payload = verifyFleetRoutes(envelope, local.issuerKey);
  if (!validateAgainst(spec, { $ref: '#/components/schemas/SharedServerFleetRouteConfiguration' }, payload).ok) return;
  const configuration = payload as Configuration;
  if (configuration.fleetId !== local.fleetId || configuration.runnerId !== local.runnerId ||
      local.active && (configuration.revision < local.active.revision ||
        configuration.revision === local.active.revision && runnerDocumentDigest(configuration) !== runnerDocumentDigest(local.active))) return;

  const admitted = new Map(local.admittedPeers);
  const peerIds = new Set<string>();
  for (const peer of configuration.approvedPeers ?? []) {
    const endpoint = readFleetPeer(peer, Date.now());
    if (!endpoint || peerIds.has(peer.runnerId)) return;
    admitted.set(fleetPeerIdentity(endpoint.certificate), endpoint);
    peerIds.add(peer.runnerId);
  }
  const hosts = new Set<string>();
  const previous = new Map(local.active?.entries.map(entry => [entry.host, entry]));
  const remote: PeerProxyConfiguration['remote'] = [];
  for (const entry of configuration.entries) {
    const { host, backend, backendIdentity } = entry;
    const endpoint = admitted.get(backendIdentity);
    const url = URL.parse(backend);
    const old = previous.get(host);
    if (!endpoint || !url || url.protocol !== 'https:' || url.username || url.password || url.hash || url.search || url.pathname !== '/' ||
        !proxyHostPattern.test(host) || !(host.endsWith('.' + local.domain) ||
        configuration.workspaceIngress?.role === 'gateway' && host.endsWith('.' + configuration.workspaceIngress.workspaceDomain)) || host === 'platfolio-check.' + local.domain || hosts.has(host) ||
        !privateDiscoveryAddress(endpoint.address) || !Number.isInteger(endpoint.port) || endpoint.port < 1 || endpoint.port > 65535 ||
        url.hostname.replace(/^\[|\]$/g, '') !== endpoint.address || Number(url.port || 443) !== endpoint.port ||
        fleetPeerIdentity(endpoint.certificate) !== backendIdentity || !proxyHostPattern.test(endpoint.serverName) ||
        !endpoint.certificate.checkHost(endpoint.serverName, { subject: 'never', wildcards: false }) ||
        old && (entry.placementRevision < old.placementRevision ||
          entry.placementRevision === old.placementRevision && runnerDocumentDigest(entry) !== runnerDocumentDigest(old))) return;
    hosts.add(host);
    const { address, port, serverName, certificate } = endpoint;
    remote.push({ host, address, port, serverName, certificate: certificate.raw.toString('base64') });
  }
  return { configuration, remote };
}
