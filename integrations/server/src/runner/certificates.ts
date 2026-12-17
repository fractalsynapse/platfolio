import { createPrivateKey, X509Certificate } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { ServerConfig } from './config.ts';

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
