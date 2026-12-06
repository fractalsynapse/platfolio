import assert from 'node:assert/strict';
import { createServer as createHttpServer, request, type RequestListener } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';

export function interruptedRegistryProxy(port: number, backendPort: number,
  secured?: { cert: Buffer; key: Buffer; authorization: string }) {
  const committed = new Map<string, { digest: string; uploads: number }>();
  let interrupted: string | undefined;
  let reusedBlob = false;
  const handle: RequestListener = (incoming, outgoing) => {
    const headers = { ...incoming.headers };
    if (secured) {
      if (headers.authorization !== secured.authorization) {
        incoming.resume();
        outgoing.writeHead(401, { 'www-authenticate': 'Basic realm="Registry fixture"' }).end();
        return;
      }
      delete headers.authorization;
    }
    const path = incoming.url ?? '/';
    const repository = /^\/v2\/(platfolio\/.+\/releases\/.+)\/(?:manifests|blobs)\//.exec(path)?.[1];
    if (repository && incoming.method === 'PUT' && path.includes('/manifests/') && !interrupted) {
      interrupted = repository;
      incoming.resume();
      outgoing.writeHead(503).end();
      return;
    }
    const forward = request({ hostname: '127.0.0.1', port: backendPort, path, headers,
      ...(incoming.method ? { method: incoming.method } : {}) }, (reply) => {
      if (repository && incoming.method === 'PUT' && path.includes('/blobs/uploads/') && reply.statusCode === 201) {
        const digest = new URL(path, 'http://localhost').searchParams.get('digest');
        assert.ok(digest, 'The fixture must identify the committed content');
        committed.set(repository, { digest, uploads: (committed.get(repository)?.uploads ?? 0) + 1 });
      }
      if (repository && repository === interrupted && incoming.method === 'HEAD' && reply.statusCode === 200 &&
        path.endsWith('/blobs/' + committed.get(repository)?.digest)) reusedBlob = true;
      outgoing.writeHead(reply.statusCode ?? 502, reply.headers);
      reply.pipe(outgoing);
    });
    forward.on('error', () => outgoing.writeHead(503).end());
    incoming.pipe(forward);
  };
  const server = secured ? createHttpsServer({ cert: secured.cert, key: secured.key }, handle) : createHttpServer(handle);
  return {
    start: () => new Promise<void>((ready, fail) => {
      server.once('error', fail);
      server.listen(port, '127.0.0.1', ready);
    }),
    stop: () => new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections(); }),
    verify() {
      assert.ok(interrupted, 'The transfer must fail once before the manifest is published');
      assert.equal(reusedBlob, true, 'The retry must find the committed blob');
      assert.equal(committed.get(interrupted)?.uploads, 1, 'The interrupted release must upload its verified blob only once');
    },
  };
}
