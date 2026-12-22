import { X509Certificate } from 'node:crypto';
import { createServer, request } from 'node:https';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TLSSocket } from 'node:tls';
import type { RunnerSchemas as Model } from '../fleet/server-runner-wire.ts';
import { readFleetPeer } from '../fleet/fleet-peer-trust.ts';
import { checkIngressCertificate, readIngressCertificate } from './certificates.ts';
import { jsonFile, paths, secureDirectory } from './config.ts';

const port = 9444;
const limit = 64 * 1024;
type Material = { cert: Buffer; key: Buffer };
type Peer = NonNullable<ReturnType<typeof readFleetPeer>>;
type Routes = Model['SharedServerFleetRouteConfiguration'];
type Workspace = NonNullable<Routes['workspaceIngress']>;
type Identity = { certificate: Buffer; key: Buffer; address: string };

function decode(body: string, domain: string): Material {
  const value: unknown = JSON.parse(body);
  if (!value || typeof value !== 'object' || !('cert' in value) || !('key' in value) ||
      typeof value.cert !== 'string' || typeof value.key !== 'string') throw new Error('Missing gateway TLS material.');
  return checkIngressCertificate(domain, Buffer.from(value.cert), Buffer.from(value.key));
}

function readPeer(endpoint: Peer, identity: Identity, scope: string, domain: string) {
  return new Promise<Material | undefined>(resolve => {
    const operation = request({ host: endpoint.address, port, servername: endpoint.serverName, ca: endpoint.certificate.toString(),
      cert: identity.certificate, key: identity.key, path: scope, signal: AbortSignal.timeout(1500), agent: false }, response => {
      const socket = response.socket as TLSSocket;
      if (response.statusCode !== 200 || !socket.getPeerCertificate().raw?.equals(endpoint.certificate.raw)) {
        response.destroy();
        resolve(undefined);
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size <= limit) chunks.push(chunk);
        else response.destroy(new Error('Gateway certificate exceeds its limit.'));
      });
      response.on('error', () => resolve(undefined));
      response.on('end', () => {
        try { resolve(decode(Buffer.concat(chunks).toString(), domain)); }
        catch { resolve(undefined); }
      });
    });
    operation.on('error', () => resolve(undefined));
    operation.end();
  });
}

const encode = ({ cert, key }: Material) => ({ cert: cert.toString(), key: key.toString() });
const expires = ({ cert }: Material) => new Date(new X509Certificate(cert).validTo).getTime();

async function verifiedIssuerCertificate(slot: string, domain: string) {
  const value: unknown = JSON.parse(await readFile(join(slot, 'active-certificate.json'), 'utf8'));
  if (!value || typeof value !== 'object' || !('certificate' in value) || !('key' in value) ||
      typeof value.certificate !== 'string' || typeof value.key !== 'string') return;
  return checkIngressCertificate(domain, Buffer.from(value.certificate), Buffer.from(value.key));
}

/** Replicate the wildcard only over direct links with reviewed gateway identities. */
export function gatewayCertificates() {
  let server: ReturnType<typeof createServer> | undefined;
  let allowed: Peer[] = [];
  let material: Material | undefined;
  let scope = '';
  let serves = false;

  function closeListener() {
    if (!server) return;
    const closing = server;
    server = undefined;
    closing.closeAllConnections();
    closing.close();
  }

  return {
    async update(routes: Routes, workspace: Workspace, identity: Identity, passive = false) {
      const authorized = workspace.floating?.members;
      if (!authorized?.some(member => member.runnerId === routes.runnerId)) return;
      const issuer = authorized[0];
      if (!issuer) return;
      serves = issuer.runnerId === routes.runnerId;
      const next = authorized.flatMap(member => {
        const admission = routes.approvedPeers?.find(peer => peer.runnerId === member.runnerId &&
          peer.bindingRevision === member.bindingRevision);
        const endpoint = admission && readFleetPeer(admission, Date.now());
        return endpoint ? [endpoint] : [];
      });
      if (scope && scope !== '/' + routes.fleetId + '/' + workspace.revision) material = undefined;
      scope = '/' + routes.fleetId + '/' + workspace.revision;
      allowed = next;
      const tls = { cert: identity.certificate, key: identity.key, ca: allowed.map(peer => peer.certificate.toString()),
        minVersion: 'TLSv1.2' as const };
      if (passive) closeListener();
      else if (server) server.setSecureContext(tls);
      else {
        const listener = createServer({ ...tls, requestCert: true, rejectUnauthorized: true }, (req, res) => {
          const client = (req.socket as TLSSocket).getPeerCertificate().raw;
          const body = serves && req.method === 'GET' && req.url === scope && client &&
            allowed.some(peer => peer.certificate.raw.equals(client)) && material;
          res.writeHead(body ? 200 : 404, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json', Connection: 'close' });
          res.end(body ? JSON.stringify(encode(body)) : undefined);
        });
        listener.requestTimeout = 2000;
        const listening = await new Promise<boolean>((resolve, reject) => {
          const failed = (error: NodeJS.ErrnoException) => {
            // A running legacy engine can own the relay while its replacement
            // prewarms. It does not prevent reading the verified local cache.
            if (error.code === 'EADDRINUSE') resolve(false);
            else reject(error);
          };
          listener.once('error', failed);
          listener.listen(port, identity.address, () => { listener.off('error', failed); resolve(true); });
        });
        if (listening) server = listener;
      }
      const slot = join('/var/lib/platfolio-server-runner', 'fleet-ingress-' + workspace.revision);
      const directory = join(paths.engine, 'gateway-certificate');
      await secureDirectory(directory);
      const cache = join(directory, workspace.revision + '.json');
      const issuerPeer = routes.approvedPeers?.find(peer => peer.runnerId === issuer.runnerId && peer.bindingRevision === issuer.bindingRevision);
      const endpoint = issuerPeer && readFleetPeer(issuerPeer, Date.now());
      const [issued, verified, retained, received] = await Promise.all([
        serves ? readIngressCertificate({ domain: workspace.workspaceDomain, certificate: join(slot, 'listener-certificate.pem'),
          certificateKey: join(slot, 'listener-key.pem') }).catch(() => undefined) : undefined,
        serves ? verifiedIssuerCertificate(slot, workspace.workspaceDomain).catch(() => undefined) : undefined,
        readFile(cache, 'utf8').then(body => decode(body, workspace.workspaceDomain)).catch(() => undefined),
        !serves && endpoint ? readPeer(endpoint, identity, scope, workspace.workspaceDomain) : undefined,
      ]);
      const previous = material;
      material = serves ? verified :
        [received, retained].flatMap(value => value ? [value] : []).sort((a, b) => expires(b) - expires(a))[0];
      if (!serves && material && !previous?.cert.equals(material.cert)) await jsonFile(cache, encode(material));
      // Only the issuing gateway can try a candidate before its managed TLS
      // service has recorded a successful Caddy readback. Peers get verified bytes.
      return serves ? issued : material;
    },
    close() {
      allowed = [];
      material = undefined;
      scope = '';
      serves = false;
      closeListener();
    },
  };
}
