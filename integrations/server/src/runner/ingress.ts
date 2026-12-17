import { request as localRequest, type RequestListener } from 'node:http';
import { createServer } from 'node:https';
import { readIngressCertificate } from './certificates.ts';
import type { ServerConfig } from './config.ts';

export type Destinations = Record<string, number>;

type IngressSettings = Pick<ServerConfig, 'domain' | 'certificate' | 'certificateKey' | 'listenAddress'>;

export async function openIngress(settings: IngressSettings, destinations: Destinations | (() => Destinations), listenPort = 443) {
  const proxy: RequestListener = (request, response) => {
    const host = request.headers.host?.toLowerCase();
    const port = host && (typeof destinations === 'function' ? destinations() : destinations)[host];
    if (!host || typeof port !== 'number' || !request.url?.startsWith('/') || request.url.startsWith('//')) {
      response.writeHead(404).end();
      return;
    }
    const { connection: _connection, upgrade: _upgrade, forwarded: _forwarded, ...headers } = request.headers;
    for (const name of Object.keys(headers)) if (name.startsWith('x-forwarded-')) delete headers[name];
    const upstream = localRequest({ hostname: '127.0.0.1', port, path: request.url, method: request.method,
      headers: { ...headers, host, 'x-forwarded-host': host, 'x-forwarded-proto': 'https', 'x-forwarded-port': '443',
        'x-forwarded-for': request.socket.remoteAddress ?? '127.0.0.1' } }, result => {
      response.writeHead(result.statusCode ?? 502, result.headers);
      result.pipe(response);
    });
    upstream.on('error', () => { if (!response.headersSent) response.writeHead(502); response.end(); });
    response.on('close', () => upstream.destroy());
    request.pipe(upstream);
  };
  async function bind(tls: Awaited<ReturnType<typeof readIngressCertificate>>, address: string, port: number) {
    const listener = createServer({ ...tls, minVersion: 'TLSv1.2' }, proxy);
    await new Promise<void>((resolve, reject) => listener.once('error', reject).listen(port, address, () => {
      listener.off('error', reject);
      resolve();
    }));
    return listener;
  }
  let active = await readIngressCertificate(settings);
  let address = settings.listenAddress;
  let listener = await bind(active, address, listenPort);
  const endpoint = listener.address();
  if (!endpoint || typeof endpoint === 'string') throw new Error('Server ingress requires a TCP listener.');
  const port = endpoint.port;
  return {
    port,
    close: () => listener.close(),
    async reload(next: IngressSettings) {
      const replacement = await readIngressCertificate(next);
      if (address === next.listenAddress && active.cert.equals(replacement.cert) && active.key.equals(replacement.key)) return false;
      // Bun does not support replacing a node:https TLS context in place. Stop accepting new
      // connections on the old listener, leaving its in-flight requests to finish.
      listener.close();
      try { listener = await bind(replacement, next.listenAddress, port); } catch (error) {
        listener = await bind(active, address, port);
        throw error;
      }
      active = replacement;
      address = next.listenAddress;
      return true;
    },
  };
}
