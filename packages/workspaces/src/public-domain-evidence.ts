import { Resolver } from 'node:dns/promises';
import type { InstallationDomainEvidence } from '../../contracts/src/installation-journal.ts';
import type { InstallationDomainTarget } from '../../contracts/src/installation-provider.ts';
import type { probeWorkspaceEndpoint } from './domains.ts';

type Record = InstallationDomainEvidence['records'][number];
type Lookup = (record: Record) => Promise<string[]>;
const resolver = new Resolver({ timeout: 1500, tries: 1 });

function lookup(record: Record): Promise<string[]> {
  switch (record.type) {
    case 'A': return resolver.resolve4(record.fqdn);
    case 'CNAME': return resolver.resolveCname(record.fqdn);
    case 'NS': return resolver.resolveNs(record.fqdn);
    case 'TXT': return resolver.resolveTxt(record.fqdn).then((values) => values.map((parts) => parts.join('')));
  }
}

async function checkRecord(record: Record, read: Lookup): Promise<Record> {
  const comparable = (value: string) => record.type === 'CNAME' || record.type === 'NS'
    ? value.toLowerCase().replace(/\.$/, '') : value;
  try {
    const answers = await read(record);
    const current = answers.find((value) => comparable(value) === comparable(record.value));
    return current
      ? { ...record, current, status: 'propagated' }
      : { ...record, current: answers[0], status: 'requires-update' };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return { ...record, current: undefined, status: code === 'ENOTFOUND' || code === 'ENODATA' ? 'requires-update' : 'unspecified' };
  }
}

/** Check only the saved provider instructions and the service's pinned ingress. */
export async function observePublishedDomain(domain: InstallationDomainEvidence, target: InstallationDomainTarget,
  revision: string, probe: typeof probeWorkspaceEndpoint, read: Lookup = lookup) {
  const [records, observed] = await Promise.all([
    Promise.all(domain.records.map((record) => checkRecord(record, read))),
    probe(domain.host, domain.ingressOrigin ?? target.siteOrigin, revision, domain.id, domain.service),
  ]);
  // Ownership records alone do not prove traffic is routed. Flattened CNAMEs may need provider evidence.
  const hasRoute = records.some(({ fqdn, type }) => fqdn.toLowerCase().replace(/\.$/, '') === domain.host &&
    (type === 'A' || type === 'CNAME'));
  const dnsVerified = hasRoute && records.every(({ status }) => status === 'propagated');
  const tlsVerified = observed.tls === true || observed.reachable;
  const signIn = domain.identityConfigured || domain.identityManaged ? observed.signIn : undefined;
  const evidence: InstallationDomainEvidence = {
    ...domain, records, observedAt: new Date().toISOString(),
    dnsStatus: dnsVerified ? 'verified' : 'pending',
    certificateStatus: tlsVerified ? 'issued' : 'pending',
    endpoint: observed.reachable ? 'verified' : tlsVerified ? 'failed' : 'pending',
    identityConfigured: domain.identityConfigured === true || Boolean(signIn),
    identityVerified: signIn === 'verified',
  };
  return { evidence, needsRailway: !dnsVerified || !tlsVerified };
}
