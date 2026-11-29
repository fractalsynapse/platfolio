import type { HostedCustomDomain } from './infra.ts';

export interface RailwayCustomDomain {
  id?: string;
  domain: string;
  status?: {
    verified?: boolean;
    certificateStatus?: string;
    verificationDnsHost?: string;
    verificationToken?: string;
    dnsRecords?: {
      fqdn: string;
      hostlabel?: string | null;
      zone: string;
      recordType?: string | null;
      requiredValue?: string | null;
      currentValue?: string | null;
      status?: string | null;
      purpose?: string | null;
    }[] | null;
  } | null;
}

export function customHostname(value: string): string | undefined {
  const host = value.trim().toLowerCase();
  if (host.length > 253 || /(?:^|\.)railway\.(?:app|internal)$/.test(host)) return;
  const labels = host.split('.');
  if (labels.length < 2 || !/[a-z]/.test(labels.at(-1) ?? '') ||
      !labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return;
  return host;
}

function dnsRecordName(fqdn: string, zone: string): string {
  const name = fqdn.replace(/\.$/, '');
  if (name === zone) return '@';
  return name.endsWith('.' + zone) ? name.slice(0, -zone.length - 1) : name;
}

function dnsTarget(value: string, type: HostedCustomDomain['records'][number]['type']): string {
  return type === 'CNAME' || type === 'NS' ? value.toLowerCase().replace(/\.$/, '') : value;
}

export function readRailwayCustomDomain(domain: RailwayCustomDomain): HostedCustomDomain {
  const raw = domain.status?.dnsRecords ?? [];
  const records: HostedCustomDomain['records'] = raw.flatMap((record) => {
    const { fqdn, zone, requiredValue, currentValue, recordType, status, purpose } = record;
    const type = recordType?.endsWith('_CNAME') ? 'CNAME' : recordType?.endsWith('_TXT') ? 'TXT'
      : recordType?.endsWith('_A') ? 'A' : recordType?.endsWith('_NS') ? 'NS' : undefined;
    if (!type || !fqdn || !zone || !requiredValue) return [];
    const mismatch = currentValue && dnsTarget(currentValue, type) !== dnsTarget(requiredValue, type);
    return [{
      host: dnsRecordName(record.hostlabel || fqdn, zone.replace(/\.$/, '')), fqdn, zone, type, value: requiredValue,
      ...(currentValue ? { current: currentValue } : {}),
      status: mismatch || status === 'DNS_RECORD_STATUS_REQUIRES_UPDATE' ? 'requires-update'
        : status === 'DNS_RECORD_STATUS_PROPAGATED' ? 'propagated' : 'unspecified',
      purpose: purpose?.endsWith('TRAFFIC_ROUTE') ? 'traffic' : purpose?.endsWith('ACME_DNS01_CHALLENGE') ? 'challenge' : 'unspecified',
    }];
  });
  const verificationHost = domain.status?.verificationDnsHost;
  const verificationValue = domain.status?.verificationToken;
  const zone = raw.find((record) => record.zone)?.zone.replace(/\.$/, '');
  if (verificationHost && verificationValue && zone) {
    const host = dnsRecordName(verificationHost, zone);
    const fqdn = host === '@' ? zone : `${host}.${zone}`;
    const index = records.findIndex((record) => record.type === 'TXT' && record.fqdn.replace(/\.$/, '') === fqdn && record.value === verificationValue);
    if (index === -1) records.push({ host, fqdn, zone, type: 'TXT', value: verificationValue,
      status: domain.status?.verified ? 'propagated' : 'requires-update', purpose: 'ownership' });
    else records[index]!.purpose = 'ownership';
  }
  const certificate = domain.status?.certificateStatus;
  const failed = certificate === 'CERTIFICATE_STATUS_TYPE_ISSUE_FAILED';
  return {
    host: domain.domain, records,
    dnsStatus: domain.status?.verified ? 'verified' : failed ? 'failed' : 'pending',
    certificateStatus: certificate === 'CERTIFICATE_STATUS_TYPE_VALID' ? 'issued' : failed ? 'failed' : 'pending',
  };
}
