import { X509Certificate } from 'node:crypto';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { SpecDocument } from '@platfolio/api-contract';
import { fleetPeerFingerprint, fleetPeerName, fleetPeerPort, readFleetPeer } from '../fleet/fleet-peer-trust.ts';
import type { RunnerSchemas as Model } from '../fleet/server-runner-wire.ts';
import { jsonFile, paths, secureDirectory, type ManagedEngineConfig } from './config.ts';
import { acceptFleetRoutes } from './fleet-peer-routes.ts';
import { execute } from './preflight.ts';

type LocalBinding = ManagedEngineConfig & { fleetId: string; runnerId: string; bindingRevision: number };

async function readIdentity(directory: string, config: LocalBinding) {
  const [certificate, key] = await Promise.all([readFile(join(directory, 'certificate.pem')), readFile(join(directory, 'private.pem'))]);
  const ip = config.settings.listenAddress;
  const host = ip.includes(':') ? '[' + ip + ']' : ip;
  const claims = { runnerId: config.runnerId, bindingRevision: config.bindingRevision,
    endpoint: 'https://' + host + ':' + fleetPeerPort, serverName: fleetPeerName(config.runnerId),
    certificate: new X509Certificate(certificate).raw.toString('base64'),
  } satisfies Model['SharedServerFleetPeer'];
  const peer = readFleetPeer(claims, Date.now());
  return peer && { claims, certificate, key, validTo: Date.parse(peer.certificate.validTo) };
}

export async function localFleetPeer(spec: SpecDocument, config: LocalBinding) {
  const directory = join(paths.engine, 'peer-' + config.runnerId);
  await secureDirectory(directory);
  const latestFile = join(directory, 'latest.json');
  type Identity = NonNullable<Awaited<ReturnType<typeof readIdentity>>>;
  const localIdentities = async () => {
    const identities: Identity[] = [];
    for (const name of await readdir(directory)) {
      if (!/^key-[A-Za-z0-9]+$/.test(name)) continue;
      const identity = await readIdentity(join(directory, name), config).catch(() => undefined);
      if (identity) identities.push(identity);
    }
    return identities.sort((left, right) => right.validTo - left.validTo);
  };
  async function peer() {
    const identities = await localIdentities();
    const recent = identities[0];
    if (recent && recent.validTo - Date.now() > 7 * 24 * 3600_000 &&
        new X509Certificate(recent.certificate).checkIP(config.settings.listenAddress)) return recent.claims;
    const material = await mkdtemp(join(directory, 'key-'));
    await execute('/usr/bin/openssl', ['req', '-new', '-newkey', 'ed25519', '-nodes', '-x509', '-days', '90',
      '-subj', '/CN=' + fleetPeerName(config.runnerId), '-addext',
      'subjectAltName=DNS:' + fleetPeerName(config.runnerId) + ',IP:' + config.settings.listenAddress,
      '-addext', 'basicConstraints=critical,CA:FALSE', '-addext', 'extendedKeyUsage=serverAuth,clientAuth',
      '-keyout', join(material, 'private.pem'), '-out', join(material, 'certificate.pem')], { timeout: 10_000 });
    const identity = await readIdentity(material, config);
    if (!identity) throw new Error('The local peer certificate failed validation');
    return identity.claims;
  }

  const readCurrent = async () => readFile(latestFile, 'utf8')
    .then(value => (JSON.parse(value) as { envelope: string }).envelope, (error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return undefined;
    });

  async function validate(envelope: string, active?: Model['SharedServerFleetRouteConfiguration']) {
    const { fleetId, runnerId, settings: { jobKey: issuerKey, domain } } = config;
    const scope = { fleetId, runnerId, issuerKey, domain, ...(active ? { active } : {}) };
    const accepted = acceptFleetRoutes(spec, envelope, scope);
    if (!accepted) return;
    const own = accepted.configuration.approvedPeers?.find(peer => peer.runnerId === runnerId && peer.bindingRevision === config.bindingRevision);
    const identity = own && (await localIdentities()).find(candidate => candidate.claims.certificate === own.certificate);
    if (!own || !identity) return;
    const { certificate, key } = identity;
    return { configuration: accepted.configuration, material: { certificate, key, address: config.settings.listenAddress, port: fleetPeerPort,
      certificateId: fleetPeerFingerprint(new X509Certificate(certificate)).slice(5),
      clients: accepted.configuration.approvedPeers!.map(peer => peer.certificate), remote: accepted.remote } };
  }

  return { peer, validate, async current() {
    const envelope = await readCurrent();
    return envelope ? validate(envelope) : undefined;
  }, async publish(envelope: string) { await jsonFile(latestFile, { envelope }); } };
}
