import { request as localRequest } from 'node:http';
import { createServer } from 'node:https';
import { readFile } from 'node:fs/promises';
import type { ServerConfig } from './config.ts';

export type Destinations = Record<string, number>;

export async function openIngress(settings: ServerConfig, destinations: Destinations) {
  const [cert, key] = await Promise.all([readFile(settings.certificate), readFile(settings.certificateKey)]);
  const server = createServer({ cert, key, minVersion: 'TLSv1.2' }, (request, response) => {
    const host = request.headers.host?.toLowerCase();
    const port = host && destinations[host];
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
  });
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(443, settings.listenAddress, resolve));
  return server;
}
