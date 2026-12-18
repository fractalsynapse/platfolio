import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { isIP } from 'node:net';
import { runnerDocumentDigest, type RunnerSchemas as Model } from '../fleet/server-runner-wire.ts';
import { atomicFile, jsonFile, secureDirectory, serverConfig } from './config.ts';
import { readIngressCertificate } from './certificates.ts';
import { docker, execute } from './preflight.ts';

export const serverProxyImage = 'docker.io/library/caddy@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0';
const project = 'platfolio-server-ingress';
const admin = 'unix//run/caddy/admin.sock';
const hostPattern = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

type Destination = { host: string; port: number };
type ProxySettings = Parameters<typeof readIngressCertificate>[0] & { listenAddress: string };
const localAddress = (ip: string, port: number) => isIP(ip) === 6 ? '[' + ip + ']:' + port : ip + ':' + port;

export function renderProxyConfiguration(address: string, port: number, domain: string, destinations: Destination[], certificateId: string) {
  serverConfig.shape.listenAddress.parse(address);
  if (!Number.isInteger(port) || port <= 0 || port > 65535 || !/^[0-9a-f]{64}$/.test(certificateId)) {
    throw new Error('Invalid proxy listener or certificate identity');
  }
  const hosts = new Set<string>();
  const routes = [...destinations].sort((left, right) => left.host.localeCompare(right.host)).map(destination => {
    const { host, port: backend } = destination;
    if (!hostPattern.test(host) || !host.endsWith('.' + domain) || hosts.has(host) ||
        !Number.isInteger(backend) || backend <= 0 || backend > 65535 || backend === port) {
      throw new Error('Invalid or repeated local proxy route');
    }
    hosts.add(host);
    return { match: [{ host: [host] }], handle: [{ handler: 'reverse_proxy', upstreams: [{ dial: '127.0.0.1:' + backend }],
      headers: { request: { delete: ['Forwarded'], set: { 'X-Forwarded-Port': [String(port)] } } } }], terminal: true };
  });
  return {
    admin: { listen: admin, config: { persist: false } },
    apps: {
      tls: { certificates: { load_files: [{ certificate: '/source/' + certificateId + '.pem', key: '/source/' + certificateId + '.key' }] } },
      http: { servers: { fleet: {
        listen: [localAddress(address, port)], automatic_https: { disable: true }, protocols: ['h1', 'h2'],
        tls_connection_policies: [{ protocol_min: 'tls1.2' }],
        routes: [...routes, { handle: [{ handler: 'static_response', status_code: 404 }], terminal: true }],
      } } },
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
export async function composeServerProxy(directory: string, settings: ProxySettings, destinations: Destination[],
  port = 443, image = serverProxyImage) {
  if (!/^docker\.io\/library\/caddy@sha256:[0-9a-f]{64}$/.test(image)) throw new Error('Use an admitted digest-pinned Caddy image');
  const projectDirectory = join(directory, 'ingress');
  await secureDirectory(projectDirectory);
  const { cert, key } = await readIngressCertificate(settings);
  const certificateId = runnerDocumentDigest([cert.toString('base64'), key.toString('base64')]).slice(7);
  await atomicFile(join(projectDirectory, certificateId + '.pem'), cert);
  await atomicFile(join(projectDirectory, certificateId + '.key'), key);
  const configuration = renderProxyConfiguration(settings.listenAddress, port, settings.domain, destinations, certificateId);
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
    await command(['exec', '-T', 'proxy', 'caddy', 'reload', '--address', admin, '--config', '/source/candidate.json']);
    await jsonFile(join(projectDirectory, 'active.json'), configuration);
  } else {
    await jsonFile(join(projectDirectory, 'active.json'), configuration);
    await command(['up', '--detach', '--no-deps', 'proxy']);
  }
  return { imageDigest: image.slice(image.indexOf('@') + 1), configurationDigest: runnerDocumentDigest(configuration),
    observedAt: new Date().toISOString(), state: 'checking' } satisfies Model['SharedServerFleetProxyObservation'];
}
