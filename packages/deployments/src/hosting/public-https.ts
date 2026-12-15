import { Resolver } from 'node:dns/promises';
import { request as https } from 'node:https';
import { BlockList, isIPv4 } from 'node:net';
import { Readable } from 'node:stream';

const blocked = new BlockList();
for (const [address, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) blocked.addSubnet(address, bits);

export function publicHttpsRequest(methods: readonly string[], resolve: (host: string) => Promise<string[]> = (host) =>
  new Resolver({ timeout: 3500, tries: 1 }).resolve4(host), invalid = 'Unexpected public HTTPS request'): typeof fetch {
  return async (input, init) => {
    if (typeof input !== 'string') throw new Error('Use a verified public HTTPS URL');
    const url = new URL(input);
    const method = init?.method ?? 'GET';
    if (url.protocol !== 'https:' || url.username || url.password || url.hash || !methods.includes(method) ||
        init?.body != null && typeof init.body !== 'string') throw new Error(invalid);
    const addresses = await resolve(url.hostname);
    if (!addresses.length || addresses.some((ip) => !isIPv4(ip) || blocked.check(ip))) throw new Error('Use a public HTTPS address');
    const ip = addresses[0]!;
    const headers = new Headers(init?.headers);
    if (headers.has('host')) throw new Error('Use the verified HTTPS hostname');
    return new Promise<Response>((resolve, reject) => {
      const outgoing = https(url, { method, agent: false, family: 4, signal: init?.signal ?? undefined,
        headers: Object.fromEntries(headers), lookup: (_name, _opts, done) => done(null, ip, 4) }, (response) => {
        const status = response.statusCode ?? 502;
        const received = new Headers();
        for (const [name, value] of Object.entries(response.headers)) {
          if (value !== undefined) received.set(name, Array.isArray(value) ? value.join(', ') : value);
        }
        const empty = method === 'HEAD' || [204, 205, 304].includes(status);
        if (empty) response.resume();
        resolve(new Response(empty ? null : Readable.toWeb(response) as ReadableStream<Uint8Array>, { status, headers: received }));
      });
      outgoing.once('error', reject);
      outgoing.end(init?.body ?? undefined);
    });
  };
}
