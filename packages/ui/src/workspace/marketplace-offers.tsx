import * as React from 'react';
import type { MarketplaceOfferRevision, SuccessOf } from '@platfolio/api-contract/generated/types';
import { ageLabel, useClock } from '../components/freshness.ts';
import { useCommand, useOperation } from '../sdk/use-operation.ts';
import { MarketplaceOfferEditor } from './marketplace-offer-editor.tsx';
import { followStripeCheckout, marketplacePrice } from './marketplace-price.ts';
import { OperationState } from './operation-state.tsx';
import { workspacePaths } from './routes.ts';
import { WorkspaceAction } from './workspace-action.tsx';
import { WorkspaceField } from './workspace-field.tsx';
import { WorkspaceLink } from './workspace-link.tsx';
import { useWorkspaceModel } from './workspace-model.ts';
import { WorkspacePanel } from './workspace-panel.tsx';

export function MarketplaceOffers({ platform }: { readonly platform: SuccessOf<'listMarketplacePlatforms'>[number] }) {
  const { teams } = useWorkspaceModel();
  const buyers = teams.data.filter(({ role }) => role === 'owner');
  const publisher = buyers.find(({ teamId }) => teamId === platform.publisherTeamId);
  const params = React.useMemo(() => ({ projectId: platform.id }), [platform.id]);
  const offers = useOperation('listMarketplaceOffers', { params });
  const checkout = useCommand('beginMarketplaceCheckout');
  const clock = useClock();
  const [selected, select] = React.useState('');
  const [teamId, setTeamId] = React.useState(buyers.length === 1 ? buyers[0]?.teamId ?? '' : '');
  const [purpose, setPurpose] = React.useState<'purchase' | 'renew-maintenance'>('purchase');
  const [pending, setPending] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [orderPath, setOrderPath] = React.useState('');
  const request = React.useRef<{ selection: string; id: string }>(undefined);
  const { state } = offers;
  const options = state.status === 'loaded' ? state.data : [];
  const offer = options.find(({ id }) => id === selected) ?? (options.length === 1 ? options[0] : undefined);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !offer || !buyers.some((buyer) => buyer.teamId === teamId)) return;
    const selection = JSON.stringify([teamId, offer.id, offer.revision, purpose]);
    if (request.current?.selection !== selection) request.current = { selection, id: globalThis.crypto.randomUUID() };
    setPending(true);
    setMessage('');
    setOrderPath('');
    try {
      const result = await checkout({ params: { teamId },
        body: { requestId: request.current.id, offerId: offer.id, revision: offer.revision, purpose } });
      if (!result.ok) { setMessage(result.error.message); return; }
      const value = result.value;
      if (value.state !== 'order') {
        setMessage(value.state === 'entitled' ? 'Your team already has active access to this service.'
          : 'Your team already has access to this release. Open your connected private Platfolio to install it.');
        return;
      }
      setOrderPath(workspacePaths.marketplaceOrder(teamId, value.order.id));
      if (value.order.quote.id !== offer.id || value.order.quote.revision !== offer.revision) {
        setMessage('Your team already started checkout with earlier terms. Open the order to review it.');
      } else if (!value.checkoutUrl || !followStripeCheckout(value.checkoutUrl)) setMessage('Open the order to check its payment status.');
    } finally { setPending(false); }
  }

  const offerName = ({ offer }: MarketplaceOfferRevision) => offer.kind === 'release' ? `${offer.title} · ${offer.release.version}` : offer.title;
  return <>
    <WorkspacePanel title="Offers">
      <OperationState status={state.status} pending="Loading offers…" retry={offers.reload} failed="Couldn’t load offers. Try again.">
        {state.status === 'loaded' && <>
          <p className="ui-workspace-meta">{ageLabel(state.freshness, clock().toISOString()).text}</p>
          {options.length === 0 ? <p>There are no paid offers for this platform.</p>
            : <form className="ui-workspace-form" onSubmit={(event) => void submit(event)}>
              {options.length > 1 && <WorkspaceField id="marketplace-offer" label="Offer">
                <select id="marketplace-offer" required disabled={pending} value={selected}
                  onChange={(event) => { select(event.target.value); setPurpose('purchase'); setMessage(''); setOrderPath(''); }}>
                  <option value="">Choose an offer</option>
                  {options.map((option) => <option key={option.id} value={option.id}>{offerName(option)}</option>)}
                </select>
              </WorkspaceField>}
              {offer && <>
                <p><strong>{offerName(offer)}</strong></p>
                <p>{marketplacePrice(offer.offer.price)} · {offer.offer.kind === 'release'
                  ? `${offer.offer.maintenanceDays} ${offer.offer.maintenanceDays === 1 ? 'day' : 'days'} of maintenance` : 'One month of development participation'}</p>
                {offer.offer.kind === 'release' && offer.offer.connectedSeller
                  ? <p>Sold by {offer.offer.connectedSeller.name} · <a href={offer.offer.connectedSeller.supportUrl} rel="noreferrer">Seller support</a></p>
                  : <p>Seller {teams.data.find(({ teamId: id }) => id === offer.sellerTeamId)?.name ?? offer.sellerTeamId}</p>}
                {buyers.length ? <>
                  <WorkspaceField id="marketplace-buyer" label="Purchasing team">
                    <select id="marketplace-buyer" required value={teamId} disabled={pending} onChange={(event) => setTeamId(event.target.value)}>
                      <option value="">Choose a team you own</option>
                      {buyers.map((buyer) => <option key={buyer.teamId} value={buyer.teamId}>{buyer.name}</option>)}
                    </select>
                  </WorkspaceField>
                  {offer.offer.kind === 'release' && <WorkspaceField id="marketplace-purpose" label="Purchase type">
                    <select id="marketplace-purpose" value={purpose} disabled={pending}
                      onChange={(event) => setPurpose(event.target.value === 'renew-maintenance' ? 'renew-maintenance' : 'purchase')}>
                      <option value="purchase">Buy this release</option>
                      <option value="renew-maintenance">Renew maintenance for an acquired release</option>
                    </select>
                  </WorkspaceField>}
                  <WorkspaceAction variant="primary" type="submit" disabled={pending || !teamId}>
                    {pending ? 'Opening checkout…' : 'Continue to Stripe Checkout'}
                  </WorkspaceAction>
                </> : <p>Ask an owner of your team to complete the purchase.</p>}
              </>}
            </form>}
          {message && <p role="status">{message}</p>}
          {orderPath && <WorkspaceLink href={orderPath}>Open order</WorkspaceLink>}
        </>}
      </OperationState>
    </WorkspacePanel>
    {publisher && state.status === 'loaded' && <MarketplaceOfferEditor platformId={platform.id} teamId={publisher.teamId}
      offers={options} onSaved={offers.reload} />}
  </>;
}
