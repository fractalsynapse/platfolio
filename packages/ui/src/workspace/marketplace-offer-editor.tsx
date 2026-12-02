import * as React from 'react';
import type { MarketplaceOfferRevision } from '@platfolio/api-contract/generated/types';
import { ageLabel, useClock } from '../components/freshness.ts';
import { useCommand, useOperation } from '../sdk/use-operation.ts';
import { OperationState } from './operation-state.tsx';
import { WorkspaceAction } from './workspace-action.tsx';
import { WorkspaceField } from './workspace-field.tsx';
import { WorkspacePanel } from './workspace-panel.tsx';

export function MarketplaceOfferEditor({ platformId, teamId, offers, onSaved }: {
  readonly platformId: string; readonly teamId: string; readonly offers: readonly MarketplaceOfferRevision[];
  readonly onSaved: () => void;
}) {
  const params = React.useMemo(() => ({ platformId }), [platformId]);
  const releases = useOperation('listMarketplacePlatformReleases', { params });
  const sellerParams = React.useMemo(() => ({ teamId }), [teamId]);
  const seller = useOperation('getMarketplaceSeller', { params: sellerParams });
  const publish = useCommand('putMarketplaceOfferRevision');
  const clock = useClock();
  const [version, setVersion] = React.useState('');
  const [connected, setConnected] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [result, setResult] = React.useState('');
  const request = React.useRef<{ terms: string; id: string; revision: number }>(undefined);
  const { state } = releases;
  const gated = state.status === 'loaded' ? state.data.filter(({ offer }) => offer === 'maintenance') : [];
  const release = gated.find((entry) => entry.version === version);
  const merchant = seller.state.status === 'loaded' && seller.state.data.state === 'ready' ? seller.state.data.merchant : undefined;
  const previous = release && offers.find(({ offer }) => offer.kind === 'release' && offer.release.descriptorDigest === release.descriptorDigest &&
    !!offer.connectedSeller === connected && (!connected || offer.connectedSeller?.name === merchant?.name && offer.connectedSeller?.supportUrl === merchant?.supportUrl));

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !release || (connected && !merchant)) return;
    const fields = new FormData(event.currentTarget);
    const title = String(fields.get('title') ?? '').trim();
    const amountMinor = Math.round(Number(fields.get('price')) * 100);
    const maintenanceDays = Number(fields.get('days'));
    const body = { kind: 'release' as const, title, price: { amountMinor, currency: 'USD' },
      available: true, maintenanceDays, release: { platformId, version: release.version, descriptorDigest: release.descriptorDigest },
      ...(connected && merchant ? { connectedSeller: merchant } : {}) };
    if (!title || !Number.isInteger(amountMinor) || amountMinor < 50 || !Number.isInteger(maintenanceDays) || maintenanceDays < 1) return;
    const terms = JSON.stringify(body);
    if (request.current?.terms !== terms) request.current = {
      terms, id: previous?.id ?? globalThis.crypto.randomUUID(), revision: previous ? previous.revision + 1 : 1,
    };
    setPending(true);
    setResult('');
    try {
      const saved = await publish({ params: { teamId, offerId: request.current.id, revision: request.current.revision }, body });
      if (!saved.ok) { setResult(saved.error.message); return; }
      setResult('Offer published.');
      onSaved();
    } finally { setPending(false); }
  }

  return <WorkspacePanel title="Publish a maintenance offer">
    <OperationState status={state.status} pending="Loading releases…" failed="Couldn’t load releases." retry={releases.reload}>
      {state.status === 'loaded' && <>
        <p className="ui-workspace-meta">{ageLabel(state.freshness, clock().toISOString()).text}</p>
        {gated.length ? <form className="ui-workspace-form" onSubmit={(event) => void submit(event)}>
          <WorkspaceField id="sale-release" label="Release">
            <select id="sale-release" required value={version} disabled={pending} onChange={(event) => setVersion(event.target.value)}>
              <option value="">Choose a maintenance release</option>
              {gated.map((item) => <option key={item.version} value={item.version}>{item.version}</option>)}
            </select>
          </WorkspaceField>
          {merchant && <label><input type="checkbox" checked={connected} disabled={pending}
            onChange={event => setConnected(event.target.checked)} /> Sell through Stripe as {merchant.name}</label>}
          {release && <React.Fragment key={`${release.version}-${connected}`}>
            <WorkspaceField id="sale-title" label="Offer title"><input id="sale-title" name="title" maxLength={160} required disabled={pending}
              defaultValue={previous?.offer.title ?? 'Release maintenance'} /></WorkspaceField>
            <WorkspaceField id="sale-price" label="Price in USD"><input id="sale-price" name="price" type="number" step=".01" min=".50" max="999999.99" required
              disabled={pending} defaultValue={previous ? previous.offer.price.amountMinor / 100 : undefined} /></WorkspaceField>
            <WorkspaceField id="sale-days" label="Maintenance days"><input id="sale-days" name="days" type="number" min="1" max="3650" required disabled={pending}
              defaultValue={previous?.offer.kind === 'release' ? previous.offer.maintenanceDays : 30} /></WorkspaceField>
          </React.Fragment>}
          <WorkspaceAction type="submit" variant="secondary" disabled={!release || pending || (connected && !merchant)}>
            {pending ? 'Publishing…' : previous ? 'Publish revised offer' : 'Publish offer'}
          </WorkspaceAction>
        </form> : <p>Publish a release with maintenance required to offer it here.</p>}
      </>}
    </OperationState>
    {result && <p role="status">{result}</p>}
  </WorkspacePanel>;
}
