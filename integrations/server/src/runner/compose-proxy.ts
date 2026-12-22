import { X509Certificate } from 'node:crypto';
import { request } from 'node:https';
import { setTimeout as wait } from 'node:timers/promises';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { isIP } from 'node:net';
import { privateDiscoveryAddress, runnerDocumentDigest, type RunnerSchemas as Model } from '../fleet/server-runner-wire.ts';
import { atomicFile, jsonFile, secureDirectory, serverConfig } from './config.ts';
import { readIngressCertificate } from './certificates.ts';
import { docker, execute } from './preflight.ts';

export const serverProxyImage = 'docker.io/library/caddy@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0';
const project = 'platfolio-server-ingress';
const admin = 'unix//run/caddy/admin.sock';
export const proxyHostPattern = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export type WorkspaceProxy = { domain: string; role: 'gateway' | 'backend'; certificateId?: string; virtualAddress?: string };
export type ProxyDestination = { host: string; port: number };
type RemoteDestination = { host: string; address: string; port: number; serverName: string; certificate: string };
export type PeerProxyConfiguration = {
  address: string;
  port: number;
  certificateId: string;
  clients: string[];
  remote: RemoteDestination[];
};
type ProxySettings = Parameters<typeof readIngressCertificate>[0] & { listenAddress: string };
const localAddress = (ip: string, port: number) => isIP(ip) === 6 ? '[' + ip + ']:' + port : ip + ':' + port;

export function renderProxyConfiguration(address: string, port: number, domain: string, destinations: ProxyDestination[], certificateId: string, peer?: PeerProxyConfiguration, workspace?: WorkspaceProxy) {
  serverConfig.shape.listenAddress.parse(address);
  if (!Number.isInteger(port) || port <= 0 || port > 65535 || !/^[0-9a-f]{64}$/.test(certificateId)) {
    throw new Error('Invalid proxy listener or certificate identity');
  }
  if (workspace && (!proxyHostPattern.test(workspace.domain) || workspace.domain === domain ||
      workspace.certificateId && (!/^[0-9a-f]{64}$/.test(workspace.certificateId) || workspace.role !== 'gateway') ||
      workspace.virtualAddress && (!workspace.certificateId || workspace.virtualAddress === address ||
        !privateDiscoveryAddress(workspace.virtualAddress)))) {
    throw new Error('Invalid shared workspace listener');
  }
  const shared = (host: string) => Boolean(workspace && host.endsWith('.' + workspace.domain));
  const exposed = (host: string) => host.endsWith('.' + domain) || Boolean(shared(host) && workspace?.certificateId);
  const hosts = new Set<string>();
  const routes = [...destinations].sort((left, right) => left.host.localeCompare(right.host)).map(destination => {
    const { host, port: backend } = destination;
    if (!proxyHostPattern.test(host) || !(host.endsWith('.' + domain) || peer && shared(host)) || host === 'platfolio-check.' + domain ||
        workspace && host === 'platfolio-check.' + workspace.domain || hosts.has(host) ||
        !Number.isInteger(backend) || backend <= 0 || backend > 65535 || backend === port) {
      throw new Error('Invalid or repeated local proxy route');
    }
    hosts.add(host);
    return { match: [{ host: [host] }], handle: [{ handler: 'reverse_proxy', upstreams: [{ dial: '127.0.0.1:' + backend }],
      headers: { request: { delete: ['Forwarded'], set: { 'X-Forwarded-Port': [String(port)] } } } }], terminal: true };
  });
  if (peer && (!privateDiscoveryAddress(peer.address) || !Number.isInteger(peer.port) || peer.port <= 0 || peer.port > 65535 ||
      peer.port === port || !/^[0-9a-f]{64}$/.test(peer.certificateId) || !peer.clients.length)) {
    throw new Error('Invalid authenticated peer listener');
  }
  const notFound = { handle: [{ handler: 'static_response', status_code: 404 }], terminal: true };
  const trust = (certificates: string[]) => ({ provider: 'inline', trusted_ca_certs: certificates });
  const tlsFiles = (id: string) => ({ certificate: '/source/' + id + '.pem', key: '/source/' + id + '.key' });
  const certificatePolicy = (tag: string) => ({ protocol_min: 'tls1.2', certificate_selection: { any_tag: [tag] } });
  const listener = { automatic_https: { disable: true }, protocols: ['h1', 'h2'] };
  const forwarding = (peer?.remote ?? []).filter(remote => exposed(remote.host)).map(remote => {
    if (hosts.has(remote.host) || !proxyHostPattern.test(remote.host) || !exposed(remote.host)) {
      throw new Error('Invalid or repeated peer proxy route');
    }
    hosts.add(remote.host);
    const files = tlsFiles(peer!.certificateId);
    return { match: [{ host: [remote.host] }], handle: [{ handler: 'reverse_proxy',
      upstreams: [{ dial: localAddress(remote.address, remote.port) }],
      transport: { protocol: 'http', tls: { server_name: remote.serverName, ca: trust([remote.certificate]),
        client_certificate_file: files.certificate, client_certificate_key_file: files.key } },
      headers: { request: { delete: ['Forwarded'], set: { Host: ['{http.request.host}'] } } },
    }], terminal: true };
  });
  return {
    admin: { listen: admin, config: { persist: false } },
    apps: {
      tls: { certificates: { load_files: [{ ...tlsFiles(certificateId), tags: ['public'] },
        ...(peer ? [{ ...tlsFiles(peer.certificateId), tags: ['peer'] }] : []),
        ...(workspace?.certificateId ? [{ ...tlsFiles(workspace.certificateId), tags: ['workspace'] }] : [])] } },
      http: { servers: { fleet: {
        ...listener, listen: [localAddress(address, port), ...(workspace?.virtualAddress ? [localAddress(workspace.virtualAddress, port)] : [])],
        tls_connection_policies: [
          ...(workspace?.certificateId ? [{ match: { sni: ['*.' + workspace.domain] }, ...certificatePolicy('workspace') }] : []),
          certificatePolicy('public'),
        ],
        routes: [...routes.filter(route => exposed(route.match[0]!.host[0]!)), ...forwarding, notFound],
      }, ...(peer ? { peer: {
        ...listener, listen: [localAddress(peer.address, peer.port)], strict_sni_host: false,
        tls_connection_policies: [{ ...certificatePolicy('peer'),
          client_authentication: { mode: 'require_and_verify', ca: trust(peer.clients) } }],
        routes: [...routes, notFound],
      } } : {}) } },
    },
  };
}

function proxyCompose(image: string, directory: string, owner: { uid: number; gid: number }) {
  return { services: { proxy: {
    image, user: owner.uid + ':' + owner.gid, restart: 'unless-stopped', network_mode: 'host', read_only: true, cap_drop: ['ALL'],
    cap_add: ['NET_BIND_SERVICE'], security_opt: ['no-new-privileges:true'],
    command: ['caddy', 'run', '--config', '/source/active.json'],
    volumes: [{ type: 'bind', source: directory, target: '/source', read_only: true }],
    tmpfs: ['/run/caddy', '/data', '/config'].map(path => path + ':mode=0700,uid=' + owner.uid + ',gid=' + owner.gid),
  } } };
}

/** Manage a local-only proxy project without transferring Docker authority to the enrollment process. */
export async function composeServerProxy(directory: string, settings: ProxySettings, destinations: ProxyDestination[],
  port = 443, image = serverProxyImage, peer?: PeerProxyConfiguration & { certificate: Buffer; key: Buffer },
  workspace?: Omit<WorkspaceProxy, 'certificateId'> & { tls?: Pick<ProxySettings, 'domain' | 'certificate' | 'certificateKey'>;
    material?: Awaited<ReturnType<typeof readIngressCertificate>> }) {
  if (!/^docker\.io\/library\/caddy@sha256:[0-9a-f]{64}$/.test(image)) throw new Error('Use an admitted digest-pinned Caddy image');
  const projectDirectory = join(directory, 'ingress');
  await secureDirectory(projectDirectory);
  const { cert, key } = await readIngressCertificate(settings);
  const certificateId = runnerDocumentDigest([cert.toString('base64'), key.toString('base64')]).slice(7);
  const additional = workspace?.material ?? (workspace?.tls ? await readIngressCertificate(workspace.tls).catch(() => undefined) : undefined);
  const workspaceId = additional && runnerDocumentDigest([additional.cert.toString('base64'), additional.key.toString('base64')]).slice(7);
  if (additional && workspaceId) {
    await atomicFile(join(projectDirectory, workspaceId + '.pem'), additional.cert);
    await atomicFile(join(projectDirectory, workspaceId + '.key'), additional.key);
  }
  const configuration = renderProxyConfiguration(settings.listenAddress, port, settings.domain, destinations, certificateId, peer,
    workspace ? { domain: workspace.domain, role: workspace.role, ...(workspaceId ? { certificateId: workspaceId,
      ...(workspace.virtualAddress ? { virtualAddress: workspace.virtualAddress } : {}) } : {}) } : undefined);
  const verify = async () => {
    await verifyProxyListener(settings, port, cert);
    if (workspace && additional) await verifyProxyListener({ ...settings, domain: workspace.domain }, port, additional.cert);
    if (workspace?.virtualAddress && additional) await verifyWorkspaceGateway(workspace.virtualAddress, workspace.domain, additional.cert);
  };
  await atomicFile(join(projectDirectory, certificateId + '.pem'), cert);
  await atomicFile(join(projectDirectory, certificateId + '.key'), key);
  if (peer) {
    await atomicFile(join(projectDirectory, peer.certificateId + '.pem'), peer.certificate);
    await atomicFile(join(projectDirectory, peer.certificateId + '.key'), peer.key);
  }
  const compose = join(projectDirectory, 'compose.json');
  await jsonFile(compose, proxyCompose(image, projectDirectory, await stat(projectDirectory)));
  const command = (args: string[]) => execute(docker, ['compose', '-f', compose, '--project-name', project, ...args], { timeout: 90_000 });

  // Validate with the pinned image before any live configuration or on-disk startup file changes.
  await jsonFile(join(projectDirectory, 'candidate.json'), configuration);
  await command(['run', '--rm', '--no-deps', 'proxy', 'caddy', 'validate', '--config', '/source/candidate.json']);
  const running = await command(['ps', '--status', 'running', '--quiet', 'proxy']);
  if (running.stdout.trim()) {
    const liveImage = await execute(docker, ['inspect', '--format', '{{.Config.Image}}', running.stdout.trim()], { timeout: 10_000 });
    if (liveImage.stdout.trim() !== image) throw new Error('Review the proxy image replacement before changing the running service');
    const reload = (file: string) => command(['exec', '-T', 'proxy', 'caddy', 'reload', '--address', admin, '--config', '/source/' + file]);
    await reload('candidate.json');
    try {
      await verify();
      await jsonFile(join(projectDirectory, 'active.json'), configuration);
    } catch (error) {
      await reload('active.json');
      throw error;
    }
  } else {
    await jsonFile(join(projectDirectory, 'active.json'), configuration);
    await command(['up', '--detach', '--no-deps', 'proxy']);
    await verify();
  }
  return { imageDigest: image.slice(image.indexOf('@') + 1), configurationDigest: runnerDocumentDigest(configuration),
    observedAt: new Date().toISOString(), state: 'verified',
    ...(additional ? { workspaceHttps: true } : {}) } satisfies Model['SharedServerFleetProxyObservation'] & { workspaceHttps?: true };
}


async function verifyProxyListener(settings: ProxySettings, port: number, certificate: Buffer) {
  await verifyProxyResponse(settings, port, certificate, 'platfolio-check.' + settings.domain, '/', code => code === 404);
}

export function verifyWorkspaceGateway(address: string, domain: string, certificate: Buffer, timeoutMs?: number) {
  return verifyProxyResponse({ listenAddress: address }, 443, certificate, 'platfolio-check.' + domain, '/', code => code === 404, timeoutMs);
}

export async function verifyFleetAppIngress(settings: ProxySettings, host: string, healthPath: string) {
  const { cert } = await readIngressCertificate(settings);
  await verifyProxyResponse(settings, 443, cert, host, healthPath, code => code >= 200 && code < 300);
}

async function verifyProxyResponse(settings: Pick<ProxySettings, 'listenAddress'>, port: number, certificate: Buffer, host: string, path: string,
  expectedStatus: (code: number) => boolean, timeoutMs = 10_000) {
  const presented = new X509Certificate(certificate);
  if (!presented.checkHost(host, { subject: 'never' })) throw new Error('The Server certificate does not cover the approved hostname');
  const deadline = Date.now() + timeoutMs;
  do {
    const verified = await new Promise<boolean>(resolve => {
      // Connect to the host-owned listener and pin the exact configured certificate leaf.
      const probe = request({ host: settings.listenAddress, port, servername: host, headers: { Host: host }, path,
        rejectUnauthorized: false, signal: AbortSignal.timeout(Math.max(1, Math.min(1500, deadline - Date.now()))) }, response => {
        response.resume();
        const socket = response.socket as import('node:tls').TLSSocket;
        resolve(expectedStatus(response.statusCode ?? 0) && probe.socket === socket &&
          typeof socket.getPeerCertificate === 'function' &&
          presented.raw.equals(socket.getPeerCertificate().raw ?? Buffer.alloc(0)));
      });
      probe.once('error', () => resolve(false));
      probe.end();
    });
    if (verified) return;
    await wait(200);
  } while (Date.now() < deadline);
  throw new Error('The Server proxy did not verify the approved HTTPS endpoint');
}
