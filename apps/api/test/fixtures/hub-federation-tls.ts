import { createHash, X509Certificate } from 'node:crypto';
import { chmod, readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import { fixtureSpokeOrigin } from './marketplace-launch.ts';

export async function prepareFederationTls(directory: string, port: number, openssl: (args: string[]) => Promise<unknown>) {
  const cert = join(directory, 'hub-identity-cert.pem');
  const key = join(directory, 'hub-identity-key.pem');
  const origin = 'https://127.0.0.1:' + port;
  const callback = new URL('/callback', fixtureSpokeOrigin);
  await openssl(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1',
    '-addext', `subjectAltName=IP:127.0.0.1,DNS:${callback.hostname}`, '-keyout', key, '-out', cert]);
  // In the private rehearsal directory, allow the unprivileged Keycloak container to read its key.
  await chmod(key, 0o644);
  const certificate = await readFile(cert, 'utf8');
  const publicKey = new X509Certificate(certificate).publicKey.export({ type: 'spki', format: 'der' });
  const browserPin = createHash('sha256').update(publicKey).digest('base64');
  // Chromium follows a login redirect without calling the Playwright route handler again.
  const receiver = createServer({ cert: certificate, key: await readFile(key) }, (request, response) => {
    if (request.headers.host !== callback.host || request.method !== 'GET' || (request.url ?? '').split('?')[0] !== callback.pathname) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
      .end('Local managed callback');
  });
  await new Promise<void>((resolve, reject) => { receiver.once('error', reject); receiver.listen(0, '127.0.0.1', resolve); });
  const address = receiver.address();
  if (!address || typeof address === 'string') throw new Error('The local managed callback did not listen on loopback');
  const previousTrust = getCACertificates('default');
  setDefaultCACertificates([...previousTrust, certificate]);
  const browserEnv = { NODE_EXTRA_CA_CERTS: cert, PLAYWRIGHT_HUB_BROWSER_ARGS: JSON.stringify([
    '--ignore-certificate-errors-spki-list=' + browserPin, '--no-proxy-server',
    `--host-resolver-rules=MAP ${callback.hostname} 127.0.0.1:${address.port}`,
  ]) };
  return { origin, env: { NODE_EXTRA_CA_CERTS: cert }, browserEnv,
    service: { ports: ['127.0.0.1:' + port + ':8443'], volumes: [cert + ':/hub-cert.pem:ro', key + ':/hub-key.pem:ro'],
      command: ['start-dev', '--hostname=' + origin, '--https-certificate-file=/hub-cert.pem', '--https-certificate-key-file=/hub-key.pem'] },
    async close() {
      setDefaultCACertificates(previousTrust);
      await new Promise<void>((resolve) => { receiver.close(() => resolve()); receiver.closeAllConnections(); });
    },
  };
}
