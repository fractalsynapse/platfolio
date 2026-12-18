import { z } from 'zod';
import {
  runnerDnsOwner, runnerDnsValue, runnerDnsZone,
  type RunnerDnsBinding, type RunnerDnsChallengeRecord,
} from '../../../packages/contracts/src/runner-dns-challenge.ts';

const cloudflareId = z.string().regex(/^[a-f0-9]{32}$/);
const txt = z.object({ id: cloudflareId, name: z.string(), type: z.literal('TXT'), content: z.string() });
const created = z.object({ success: z.literal(true), result: txt });
const listed = z.object({ success: z.literal(true), result: z.array(txt).max(99) });
const removed = z.object({ success: z.literal(true), result: z.object({ id: cloudflareId }) });

export const connectChallenge: RunnerDnsBinding['connectChallenge'] = input => {
  const zone = runnerDnsZone.parse(input.zone);
  const owner = runnerDnsOwner.parse(input.owner);
  if (!owner.endsWith('.' + zone.name)) throw new Error('The challenge owner is outside the authorized zone');
  const path = '/zones/' + cloudflareId.parse(zone.id) + '/dns_records';
  const filter = new URLSearchParams({ type: 'TXT', 'name.exact': owner, per_page: '100' });

  const canonical = (record: z.infer<typeof txt>) => ({
    id: record.id, owner: record.name.toLowerCase().replace(/\.$/, ''), value: record.content.replace(/^"([^"]+)"$/, '$1'),
  });
  const display = async () => {
    const records = listed.parse(await input.broker.request(path + '?' + filter)).result.map(canonical);
    if (records.some(record => record.owner !== owner)) throw new Error('Unexpected TXT record owner');
    return records;
  };
  async function observed(record: RunnerDnsChallengeRecord) {
    if (record.owner !== owner) throw new Error('Unexpected TXT record owner');
    const id = cloudflareId.parse(record.id);
    const value = runnerDnsValue.parse(record.value);
    const current = (await display()).find(entry => entry.id === id);
    if (current && current.value !== value) throw new Error('The TXT record no longer matches this proof');
    return Boolean(current);
  }
  return {
    async present(rawValue) {
      const value = runnerDnsValue.parse(rawValue);
      const result = canonical(created.parse(await input.broker.request(path, {
        method: 'POST', body: { name: owner, type: 'TXT', content: value, ttl: 120 },
      })).result);
      if (result.owner !== owner || result.value !== value) throw new Error('Provider created a different TXT record');
      return result;
    },
    observed,
    async remove(record) {
      if (!await observed(record)) return;
      const result = removed.parse(await input.broker.request(path + '/' + record.id, { method: 'DELETE' }));
      if (result.result.id !== record.id || await observed(record)) throw new Error('Provider did not remove the challenge value');
    },
  };
};
