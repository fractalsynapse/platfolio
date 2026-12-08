import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { createServer } from 'node:net';

export async function loopbackPorts(count: number) {
  const servers: ReturnType<typeof createServer>[] = [];
  try {
    // Use ports below the usual Linux ephemeral range so a build's outgoing connections cannot claim them.
    for (let attempt = 0; servers.length < count && attempt < count * 5; attempt++) {
      const server = createServer();
      try {
        await new Promise<void>((ready, reject) => {
          server.once('error', reject);
          server.listen(randomInt(20_000, 30_000), '127.0.0.1', ready);
        });
        servers.push(server);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
      }
    }
    assert.equal(servers.length, count, 'Could not allocate loopback ports for the fixture');
    return servers.map((server) => {
      const address = server.address();
      assert.ok(address && typeof address !== 'string');
      return address.port;
    });
  } finally {
    await Promise.all(servers.map((server) => new Promise<void>((done) => server.close(() => done()))));
  }
}
