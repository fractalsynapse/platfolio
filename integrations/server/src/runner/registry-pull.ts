import { request } from 'node:http';
import { createInterface } from 'node:readline';
import { fleetRegistryImageAt, fleetRegistryUser } from '../../../../packages/contracts/src/fleet-registry-pull.ts';

export async function pullFleetRegistryImage(reference: string, scope: { origin: string; teamId: string; credential: string },
  signal: AbortSignal, socketPath = '/var/run/docker.sock') {
  const image = fleetRegistryImageAt(scope.origin, scope.teamId, reference);
  if (!image) throw new Error('The private image is outside the assigned registry');
  const url = new URL(scope.origin);
  const fromImage = url.host + '/' + image.repo + '@' + image.digest;
  // Docker expects the padded form of RFC 4648 base64url for this header.
  const auth = Buffer.from(JSON.stringify({
    username: fleetRegistryUser, password: scope.credential, serveraddress: url.host,
  })).toString('base64').replaceAll('+', '-').replaceAll('/', '_');
  const path = '/images/create?' + new URLSearchParams({ fromImage }).toString();
  const stream = await new Promise<import('node:http').IncomingMessage>((resolve, reject) => {
    const command = request({ socketPath, path, method: 'POST', signal, headers: { 'X-Registry-Auth': auth } }, resolve);
    command.once('error', reject);
    command.end();
  });
  if (stream.statusCode !== 200) {
    stream.destroy();
    throw new Error('Docker refused the reviewed private image pull');
  }
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      signal.throwIfAborted();
      if (!line) continue;
      const event = JSON.parse(line) as { error?: unknown; errorDetail?: unknown };
      if (event.error || event.errorDetail) throw new Error('Docker could not pull the reviewed private image');
    }
    signal.throwIfAborted();
    if (!stream.complete) throw new Error('Docker did not complete the private image pull');
  } finally {
    lines.close();
    stream.destroy();
  }
}
