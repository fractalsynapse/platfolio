import { request } from 'node:http';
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
  function checkEvent(line: string) {
    if (!line.trim()) return;
    const event = JSON.parse(line) as { error?: unknown; errorDetail?: unknown };
    if (event.error || event.errorDetail) throw new Error('Docker could not pull the reviewed private image');
  }

  let pending = '';
  stream.setEncoding('utf8');
  try {
    for await (const chunk of stream) {
      signal.throwIfAborted();
      const events = (pending + chunk).split('\n');
      pending = events.pop()!;
      if (pending.length > 65_536) throw new Error('Docker returned oversized private pull progress');
      for (const event of events) checkEvent(event);
    }
    checkEvent(pending);
    signal.throwIfAborted();
    if (!stream.complete) throw new Error('Docker did not complete the private image pull');
  } finally {
    stream.destroy();
  }
}
