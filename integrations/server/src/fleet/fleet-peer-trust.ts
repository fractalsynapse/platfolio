import { X509Certificate } from 'node:crypto';
import { privateDiscoveryAddress, runnerDigest, type RunnerSchemas as Model } from './server-runner-wire.ts';

export const fleetPeerPort = 9443;
export const fleetPeerName = (runnerId: string) => runnerId + '.peer.internal';
export const fleetPeerFingerprint = (certificate: X509Certificate) => 'peer-' + runnerDigest(certificate.raw).slice(7);

export function readFleetPeer(peer: Model['SharedServerFleetPeer'], now: number) {
  try {
    const url = new URL(peer.endpoint);
    const address = url.hostname.replace(/^\[|\]$/g, '');
    const bytes = Buffer.from(peer.certificate, 'base64');
    const certificate = new X509Certificate(bytes);
    if (url.protocol !== 'https:' || url.username || url.password || !privateDiscoveryAddress(address) ||
        Number(url.port) !== fleetPeerPort || url.pathname !== '/' || url.search || url.hash ||
        peer.serverName !== fleetPeerName(peer.runnerId) || bytes.toString('base64') !== peer.certificate ||
        certificate.ca || !certificate.checkIssued(certificate) || !certificate.verify(certificate.publicKey) ||
        !certificate.checkHost(peer.serverName, { subject: 'never', wildcards: false }) ||
        Date.parse(certificate.validFrom) > now || Date.parse(certificate.validTo) <= now) return;
    return { address, port: fleetPeerPort, serverName: peer.serverName, certificate };
  } catch { return; }
}

export function verifiedFleetPeer(peer: Model['SharedServerFleetPeer'], binding: {
  runnerId: string; bindingRevision: number; privateAddress: string;
}, now: number) {
  const validated = readFleetPeer(peer, now);
  return Boolean(validated && validated.address === binding.privateAddress &&
    peer.runnerId === binding.runnerId && peer.bindingRevision === binding.bindingRevision);
}
