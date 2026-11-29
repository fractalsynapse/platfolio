import * as React from 'react';
import type { HostedCustomDomain } from '@platfolio/api-contract/generated/types';

export function DomainDnsRecords({ records }: { readonly records: HostedCustomDomain['records'] }): React.ReactElement {
  if (records.length === 0) return <p>Railway hasn’t returned DNS instructions yet. Check again in a moment.</p>;
  return <>
    <ol>
      <li>Open the DNS settings where your domain is managed. Add every record below in its listed zone, including ownership records.</li>
      <li>Enter the record name as shown if your DNS provider adds the zone automatically. Use the full hostname if it asks for one.</li>
      <li>Save the records, then select <strong>Check DNS now</strong>. Once Railway verifies DNS, it can issue the HTTPS certificate.</li>
    </ol>
    {records.some(({ host }) => host === '@') && <p>Use <code>@</code> for the root of a zone. For a root CNAME, your DNS provider needs to support flattening or a dynamic ALIAS record.</p>}
    <ul className="ui-workspace-list" aria-label="DNS records">
      {records.map(({ host, fqdn, zone, type, value, current, status, purpose }) => <li key={`${type}.${fqdn}.${purpose}`}>
        <p><strong>{type} for {purpose === 'traffic' ? 'routing' : purpose === 'ownership' ? 'ownership' : purpose === 'challenge' ? 'certificate verification' : 'DNS'}</strong>
          {' · '}{status === 'propagated' ? 'Verified' : 'Waiting for DNS'}</p>
        <p className="ui-workspace-meta">Zone <code>{zone}</code>{' · '}Full hostname <code>{fqdn}</code></p>
        <p><label>Record name <input readOnly value={host} onFocus={(event) => event.currentTarget.select()} /></label></p>
        <p><label>Value <input readOnly value={value} onFocus={(event) => event.currentTarget.select()} /></label></p>
        {current && current !== value && <p className="ui-workspace-meta">Railway currently sees <code>{current}</code>.</p>}
      </li>)}
    </ul>
  </>;
}
