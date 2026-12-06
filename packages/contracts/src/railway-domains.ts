import type { HostedCustomDomain } from './infra.ts';
import type { RailwayAccess } from './railway-template.ts';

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
    dnsStatus: domain.status?.verified ? 'verified' : 'pending',
    certificateStatus: certificate === 'CERTIFICATE_STATUS_TYPE_VALID' ? 'issued' : failed ? 'failed' : 'pending',
  };
}

export function presentDnsRecords(records: HostedCustomDomain['records']) {
  return records.flatMap(({ type, host, value, zone, fqdn, status }) => type === 'NS' ? [] : [{
    type, name: host, value, zone, fullName: fqdn,
    status: status === 'propagated' ? 'verified' as const : status === 'requires-update' ? 'action_needed' as const : 'pending' as const,
  }]).slice(0, 30);
}

type DomainScope = { projectId: string; environmentId: string; serviceId: string };

/** Mutations settle against the approved provider service, including when the mutation response is lost. */
export function railwayServiceDomains({ transport, credential }: RailwayAccess, scope: DomainScope, label: 'starter' | 'workspace' | 'app') {
  async function list() {
    type Instances = { pageInfo?: { hasNextPage: boolean }; edges: { node: { serviceId: string; domains: { customDomains: RailwayCustomDomain[] } } }[] };
    const { environment } = await transport.graphql<{ environment: { serviceInstances: Instances } }>({
      operation: `${label} custom domain status`, credential,
      query: 'query($projectId:String!,$environmentId:String!){environment(projectId:$projectId,id:$environmentId){serviceInstances(first:100){edges{node{serviceId domains{customDomains{id domain status{verified certificateStatus verificationDnsHost verificationToken dnsRecords{fqdn hostlabel zone recordType requiredValue currentValue status purpose}}}}}} pageInfo{hasNextPage}}}}',
      variables: { projectId: scope.projectId, environmentId: scope.environmentId },
    });
    const instances = environment.serviceInstances;
    if (instances.pageInfo?.hasNextPage) throw new Error('Railway did not return the entire verified environment');
    const selected = instances.edges.find(({ node }) => node.serviceId === scope.serviceId);
    if (!selected) throw new Error('Railway did not return the approved service');
    return selected.node.domains.customDomains;
  }

  async function attach(host: string, port: number, beforeWrite: () => Promise<void>) {
    const domains = await list();
    const existing = domains.find(({ domain }) => domain === host);
    if (existing) return { outcome: 'attached' as const, domain: existing };
    if (label !== 'app' && domains.length > 0) return { outcome: 'conflict' as const };
    await beforeWrite();
    const accepted = await transport.graphql<{ customDomainCreate: { domain: string } }>({
      operation: `attach ${label} custom domain`, credential,
      query: 'mutation($input:CustomDomainCreateInput!){customDomainCreate(input:$input){id domain}}',
      variables: { input: { ...scope, domain: host, targetPort: port } },
    }).then(({ customDomainCreate }) => customDomainCreate.domain === host, () => false);
    const attached = (await list()).find(({ domain }) => domain === host);
    if (!attached && !accepted) return { outcome: 'not-available' as const };
    if (!attached) throw new Error('Railway did not confirm the requested domain');
    return { outcome: 'attached' as const, domain: attached };
  }

  async function detach(host: string, beforeWrite: () => Promise<void>, expectedId?: string) {
    const existing = (await list()).find(({ domain }) => domain === host);
    if (!existing) return { outcome: 'detached' as const };
    if (!existing.id || (expectedId && existing.id !== expectedId)) throw new Error('The custom domain changed after review');
    await beforeWrite();
    await transport.graphql<{ customDomainDelete: boolean }>({ operation: `detach ${label} custom domain`, credential,
      query: 'mutation($id:String!){customDomainDelete(id:$id)}', variables: { id: existing.id },
    }).catch(() => undefined);
    if ((await list()).some(({ domain }) => domain === host)) throw new Error('Railway still reports the domain');
    return { outcome: 'detached' as const };
  }
  return { list, attach, detach };
}
