import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';

export function interruptedRegistryProxy(port: number, backendPort: number) {
  let blobsCommitted = 0;
  let interrupted = false;
  let reusedBlob = false;
  const server = createServer((incoming, outgoing) => {
    const path = incoming.url ?? '/';
    const release = path.startsWith('/v2/platfolio/') && path.includes('/releases/');
    if (release && incoming.method === 'PUT' && path.includes('/manifests/') && !interrupted) {
      interrupted = true;
      incoming.resume();
      outgoing.writeHead(503).end();
      return;
    }
    const forward = request({ hostname: '127.0.0.1', port: backendPort, path, headers: incoming.headers,
      ...(incoming.method ? { method: incoming.method } : {}) }, (reply) => {
      if (release && incoming.method === 'PUT' && path.includes('/blobs/uploads/') && reply.statusCode === 201) blobsCommitted++;
      if (release && interrupted && incoming.method === 'HEAD' && path.includes('/blobs/sha256:') && reply.statusCode === 200) reusedBlob = true;
      outgoing.writeHead(reply.statusCode ?? 502, reply.headers);
      reply.pipe(outgoing);
    });
    forward.on('error', () => outgoing.writeHead(503).end());
    incoming.pipe(forward);
  });
  return {
    start: () => new Promise<void>((ready, fail) => {
      server.once('error', fail);
      server.listen(port, '127.0.0.1', ready);
    }),
    stop: () => new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections(); }),
    verify() {
      assert.equal(interrupted, true, 'The transfer must fail once before the manifest is published');
      assert.equal(reusedBlob, true, 'The retry must find the committed blob');
      assert.equal(blobsCommitted, 1, 'The same verified blob must be sent only once');
    },
  };
}
