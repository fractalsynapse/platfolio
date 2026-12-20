import { createPrivateKey, X509Certificate } from 'node:crypto';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import type { ServerConfig } from './config.ts';

export class ServerCertificateError extends Error {}

export async function readIngressCertificate(settings: Pick<ServerConfig, 'domain' | 'certificate' | 'certificateKey'>) {
  async function material(path: string, privateKey = false) {
    const descriptor = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await descriptor.stat();
      if (!stat.isFile() || stat.size > 1_048_576 || (privateKey && Boolean(stat.mode & 0o022))) throw new ServerCertificateError('Use protected, regular TLS files.');
      return await descriptor.readFile();
    } finally { await descriptor.close(); }
  }
  const [cert, key] = await Promise.all([material(settings.certificate), material(settings.certificateKey, true)]);
  return checkIngressCertificate(settings.domain, cert, key);
}

export function checkIngressCertificate(domain: string, cert: Buffer, key: Buffer) {
  const leaf = new X509Certificate(cert);
  const now = Date.now();
  if (!leaf.checkHost('platfolio-check.' + domain, { subject: 'never' }) ||
      Date.parse(leaf.validFrom) > now || Date.parse(leaf.validTo) <= now || !leaf.checkPrivateKey(createPrivateKey(key))) {
    throw new ServerCertificateError('Check that the wildcard TLS certificate is current and matches the private key.');
  }
  return { cert, key };
}
