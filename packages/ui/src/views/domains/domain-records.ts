import type { components } from '@platfolio/api-contract/product-types';

export function recordPurpose(record: components['schemas']['DnsRecord'], hostname: string) {
  if (record.type === 'CNAME' && record.fullName?.replace(/\.$/, '').toLowerCase() === hostname) return 'routing';
  if (record.type === 'TXT' && /^_railway-verify(?:\.|$)/i.test(record.name)) return 'ownership';
}
