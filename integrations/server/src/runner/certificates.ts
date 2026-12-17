import { createPrivateKey, X509Certificate } from 'node:crypto';
import { constants } from 'node:fs';
import { open, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { connect } from 'node:tls';
import { atomicFile, secureDirectory, type ServerConfig } from './config.ts';
import { docker, execute } from './preflight.ts';

const state = '/var/lib/platfolio-server-acme';
const config = join(state, 'config');
const work = join(state, 'work');
const logs = join(state, 'logs');
const certificateName = 'platfolio-server-runner';
const image = 'docker.io/certbot/dns-cloudflare@sha256:6f4e0deeddedbff99d785a14a65fbe1e3e1a5d0486f8ad270a49a8d4113f2d0a';
const engineService = 'platfolio-server-engine.service';
export const managedCertificate = {
  certificate: join(config, 'live', certificateName, 'fullchain.pem'),
  certificateKey: join(config, 'live', certificateName, 'privkey.pem'),
};
export class ServerCertificateError extends Error {}

export async function readIngressCertificate(settings: Pick<ServerConfig, 'domain' | 'certificate' | 'certificateKey'>) {
  const [cert, key] = await Promise.all([readFile(settings.certificate), readFile(settings.certificateKey)]);
  const leaf = new X509Certificate(cert);
  const now = Date.now();
  if (!leaf.checkHost('platfolio-check.' + settings.domain, { subject: 'never' }) ||
      Date.parse(leaf.validFrom) > now || Date.parse(leaf.validTo) <= now || !leaf.checkPrivateKey(createPrivateKey(key))) {
    throw new ServerCertificateError('Check that the wildcard TLS certificate is current and matches the private key.');
  }
  return { cert, key };
}

async function certbot(args: string[]) {
  try {
    await execute(docker, ['run', '--rm', '--name', 'platfolio-server-certbot', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
      '--tmpfs', '/tmp:rw,nosuid,nodev,noexec', '-v', config + ':/etc/letsencrypt:Z',
      '-v', work + ':/var/lib/letsencrypt:Z', '-v', logs + ':/var/log/letsencrypt:Z', image,
      ...args, '--non-interactive', '--no-directory-hooks', '--cert-name', certificateName],
    { timeout: 600_000, maxBuffer: 256 * 1024 });
  } catch {
    throw new ServerCertificateError('Cloudflare DNS-01 failed. Check the zone token, outbound HTTPS and root-only logs in ' + logs + '.');
  }
}

export async function issueCloudflareCertificate(settings: ServerConfig, credentials: string) {
  const input = await open(credentials, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(() => {
    throw new ServerCertificateError('Check that the Cloudflare credentials path is a regular file readable by root.');
  });
  let token: string;
  try {
    const info = await input.stat();
    if (!info.isFile() || info.uid !== 0 || (info.mode & 0o077) || info.size > 4096) {
      throw new ServerCertificateError('Use a root-owned Cloudflare token file readable only by root.');
    }
    const lines = (await input.readFile('utf8')).split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'));
    const matched = lines.length === 1 && /^dns_cloudflare_api_token\s*=\s*([A-Za-z0-9_-]+)$/.exec(lines[0]!);
    if (!matched) throw new ServerCertificateError('The credentials file must contain only dns_cloudflare_api_token and optional comments.');
    token = matched[1]!;
  } finally { await input.close(); }
  await secureDirectory(state);
  await Promise.all([config, work, logs].map(secureDirectory));
  await atomicFile(join(config, 'cloudflare.ini'), 'dns_cloudflare_api_token = ' + token + '\n');
  await certbot(['certonly', '--agree-tos', '--email', settings.ownerEmail, '--keep-until-expiring', '--dns-cloudflare',
    '--dns-cloudflare-credentials', '/etc/letsencrypt/cloudflare.ini', '--dns-cloudflare-propagation-seconds', '30',
    '-d', '*.' + settings.domain]);
  await readIngressCertificate(settings);
}

export async function renewCloudflareCertificate(settings: ServerConfig) {
  if (settings.tlsMode !== 'cloudflare') return;
  await certbot(['renew']);
  const { cert } = await readIngressCertificate(settings);
  const active = await execute('/usr/bin/systemctl', ['show', '--property=ActiveState', '--value', engineService], { timeout: 10_000 });
  if (active.stdout.trim() !== 'active') return;
  await execute('/usr/bin/systemctl', ['reload', engineService], { timeout: 15_000 }).catch(() => {
    throw new ServerCertificateError('The HTTPS listener could not reload. Check the Server engine service journal.');
  });
  const expected = new X509Certificate(cert).fingerprint256;
  for (let attempt = 0; attempt < 10; attempt++) {
    if (await servesCertificate(settings, expected)) return;
    await delay(300);
  }
  throw new ServerCertificateError('The HTTPS listener did not present the renewed certificate. Check the Server engine service journal.');
}

function servesCertificate(settings: ServerConfig, fingerprint: string) {
  return new Promise<boolean>(resolve => {
    const socket = connect({ host: settings.listenAddress, port: 443, servername: 'platfolio-check.' + settings.domain });
    const finish = (matches: boolean) => { resolve(matches); socket.destroy(); };
    socket.setTimeout(1500, () => finish(false));
    socket.once('error', () => finish(false));
    socket.once('secureConnect', () => finish(socket.getPeerCertificate().fingerprint256 === fingerprint));
    socket.once('close', () => resolve(false));
  });
}
