import { z } from 'zod';
import { defineRuntimeIntegration } from '../../../packages/plugin-sdk/src/runtime-integration.ts';

type ScopedRequest = (path: string, options?: { method: 'POST' | 'PATCH'; body: Record<string, unknown> }) => Promise<unknown>;
const dnsRecord = z.object({
  id: z.string().regex(/^[a-f0-9]{32}$/), name: z.string(), type: z.literal('CNAME'), content: z.string(), proxied: z.boolean(),
});
const bucket = z.object({ name: z.string() });

function host(value: string) {
  const name = value.toLowerCase().replace(/\.$/, '');
  if (name.length > 253 || !name.includes('.') || name.split('.').some(label =>
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) throw new Error('Expected a fully qualified DNS name');
  return name;
}

function resource(value: string) {
  if (!/^[a-f0-9]{32}$/.test(value)) throw new Error('Expected a Cloudflare resource ID');
  return value;
}

function dnsConnection({ zoneId, zoneName, request }: { zoneId: string; zoneName: string; request: ScopedRequest }) {
  const zone = host(zoneName);
  const path = '/zones/' + resource(zoneId) + '/dns_records';
  function withinZone(input: string) {
    const name = host(input);
    if (name !== zone && !name.endsWith('.' + zone)) throw new Error('The hostname is outside the authorized DNS zone');
    return name;
  }
  async function list(input: string) {
    const name = withinZone(input);
    const filter = new URLSearchParams({ type: 'CNAME', 'name.exact': name, per_page: '2' });
    const response = z.object({ success: z.literal(true), result: z.array(dnsRecord) })
      .parse(await request(path + '?' + String(filter)));
    if (response.result.some(record => host(record.name) !== name)) throw new Error('Cloudflare returned a different record name');
    return response.result;
  }
  return {
    list,
    async reconcile(input: { name: string; target: string; recordId?: string; recordTarget?: string }) {
      const name = withinZone(input.name);
      const content = host(input.target);
      const matches = await list(name);
      if (matches.length > 1 || matches[0]?.id !== input.recordId ||
          (input.recordTarget !== undefined && matches[0]?.content !== input.recordTarget)) {
        throw new Error('The current DNS record differs from the reviewed selection');
      }
      if (matches[0] && host(matches[0].content) === content && !matches[0].proxied) return matches[0];
      const update = input.recordId !== undefined;
      const result = z.object({ success: z.literal(true), result: dnsRecord }).parse(await request(
        update ? path + '/' + resource(input.recordId!) : path,
        { method: update ? 'PATCH' : 'POST', body: { type: 'CNAME', name, content, proxied: false, ttl: 1 } },
      ));
      const [observed, extra] = await list(name);
      if (!observed || extra || observed.id !== result.result.id || host(observed.content) !== content || observed.proxied) {
        throw new Error('Cloudflare did not report the requested DNS record');
      }
      return observed;
    },
  };
}

async function bindBucket(input: { accountId: string; bucketName: string; credentialRef: string; request: ScopedRequest }) {
  const account = resource(input.accountId);
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(input.bucketName)) throw new Error('Invalid R2 bucket name');
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(input.credentialRef)) throw new Error('An installation credential reference is required');
  const verified = z.object({ success: z.literal(true), result: bucket }).parse(
    await input.request('/accounts/' + account + '/r2/buckets/' + input.bucketName),
  );
  if (verified.result.name !== input.bucketName) throw new Error('Cloudflare returned a different R2 bucket');
  return { bucket: verified.result.name, endpoint: 'https://' + account + '.r2.cloudflarestorage.com',
    region: 'auto', credentialRef: input.credentialRef };
}

export default defineRuntimeIntegration(() => ({ dns: { connect: dnsConnection }, 'object-storage': { bindBucket } }));
