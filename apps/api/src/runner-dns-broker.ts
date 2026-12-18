import { Resolver } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { RunnerDnsBroker, RunnerDnsChallengeRecord } from '../../../packages/contracts/src/runner-dns-challenge.ts';

export type DnsProofScope = { value?: string; record?: RunnerDnsChallengeRecord };

export function exactTxtQuery(owner: string) {
  return new URLSearchParams({ type: 'TXT', 'name.exact': owner, per_page: '100' });
}

export function scopedRunnerDns(input: {
  zone: string; provider: string; collection: string; owner: string; proof: DnsProofScope; token(): string | undefined;
}, request: typeof fetch) {
  const { zone, collection, owner, proof, token } = input;
  const provider = new URL(input.provider);
  const resolver = new Resolver({ timeout: 1000, tries: 2 });
  const records = collection + '?' + exactTxtQuery(owner);
  const broker: RunnerDnsBroker = {
    async request(path, action) {
      const list = !action && path === records;
      const present = action?.method === 'POST' && path === collection && Boolean(proof.value) &&
        action.body.type === 'TXT' && action.body.name === owner && action.body.content === proof.value &&
        Object.keys(action.body).every(field => ['type', 'name', 'content', 'ttl'].includes(field));
      const remove = action?.method === 'DELETE' && proof.record && /^[A-Za-z0-9_-]{1,128}$/.test(proof.record.id) &&
        path === collection + '/' + proof.record.id;
      if (!list && !present && !remove) throw new Error('The DNS request is outside the reviewed TXT challenge');
      const credential = token();
      if (!credential) throw new Error('The DNS authorization has ended');
      const url = new URL(provider.pathname.replace(/\/$/, '') + path, provider.origin);
      const response = await request(url, { method: action?.method ?? 'GET', redirect: 'error', signal: AbortSignal.timeout(7000),
        headers: { authorization: 'Bearer ' + credential, ...(action?.method === 'POST' ? { 'content-type': 'application/json' } : {}) },
        ...(action?.method === 'POST' ? { body: JSON.stringify(action.body) } : {}) });
      if (!response.ok) throw new Error('The DNS provider did not confirm the challenge');
      return response.json() as Promise<unknown>;
    },
  };
  return { owner, broker, async authoritative(record: RunnerDnsChallengeRecord) {
    if (record.owner !== owner) return false;
    const names = await resolver.resolveNs(zone);
    const addresses = (await Promise.all(names.slice(0, 8).map(async server => await resolver.resolve4(server).catch(() => [])))).flat();
    const publicAddresses = addresses.filter(address => isIP(address) === 4 &&
      !/^(?:0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(address));
    if (!publicAddresses.length) return false;
    const matches = await Promise.all(publicAddresses.map(async address => {
      const authoritative = new Resolver({ timeout: 1000, tries: 2 });
      authoritative.setServers([address]);
      const values = await authoritative.resolveTxt(owner).catch(() => []);
      return values.some(parts => parts.join('') === record.value);
    }));
    return matches.every(Boolean);
  } };
}
