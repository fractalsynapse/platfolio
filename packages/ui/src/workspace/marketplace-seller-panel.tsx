import * as React from 'react';
import type { MarketplaceSeller, MarketplaceSellerSale } from '@platfolio/api-contract/generated/types';
import { ageLabel, useClock } from '../components/freshness.ts';
import { useCommand, useOperation } from '../sdk/use-operation.ts';
import { marketplacePrice } from './marketplace-price.ts';
import { OperationState } from './operation-state.tsx';
import { WorkspaceAction } from './workspace-action.tsx';
import { WorkspacePanel } from './workspace-panel.tsx';

const states: Record<MarketplaceSeller['state'], string> = {
  'not-connected': 'Stripe account setup is available for this sandbox team.',
  disconnected: 'New sales are paused. Existing orders remain available.',
  onboarding: 'Finish onboarding to accept payments.',
  ready: 'Ready to accept sandbox payments.',
  restricted: 'Stripe has restricted this seller account.',
};
const settlements: Record<NonNullable<MarketplaceSellerSale['settlement']>['state'], string> = {
  pending: 'Settlement pending', available: 'Available in Stripe balance', 'paid-out': 'Included in a Stripe payout',
  unavailable: 'Settlement evidence unavailable',
};

export function MarketplaceSellerPanel({ teamId }: { readonly teamId: string }) {
  const params = React.useMemo(() => ({ teamId }), [teamId]);
  const seller = useOperation('getMarketplaceSeller', { params });
  const { state } = seller;
  const [showSales, setShowSales] = React.useState(false);
  const sales = useOperation('listMarketplaceSellerOrders', { params, enabled: showSales });
  const onboard = useCommand('beginMarketplaceSellerOnboarding');
  const disconnect = useCommand('disconnectMarketplaceSeller');
  const [pending, setPending] = React.useState(false);
  const [problem, setProblem] = React.useState('');
  const clock = useClock();
  if (state.status === 'failed' && state.error.status === 404) return null;

  async function update(action: 'onboard' | 'disconnect') {
    setPending(true);
    setProblem('');
    try {
      if (action === 'disconnect') {
        const result = await disconnect({ params });
        if (result.ok) seller.acceptConfirmed(result.value);
        else setProblem(result.error.message);
      } else {
        const result = await onboard({ params });
        if (!result.ok) { setProblem(result.error.message); return; }
        const url = new URL(result.value.url);
        const stripeLink = (url.origin === 'https://accounts.stripe.com' && url.pathname.startsWith('/r/')) ||
          (url.origin === 'https://connect.stripe.com' && url.pathname.startsWith('/setup/s/'));
        if (!stripeLink || url.username || url.password) {
          setProblem('Couldn’t open Stripe onboarding. Try again.');
          return;
        }
        globalThis.location.assign(url.href);
      }
    } finally { setPending(false); }
  }

  return <WorkspacePanel title="Marketplace seller">
    <OperationState status={state.status} pending="Checking seller setup…" failed="Couldn’t check Stripe seller setup." retry={seller.reload}>
      {state.status === 'loaded' && <>
        <p>{states[state.data.state]}</p>
        {state.data.merchant && <p>{state.data.merchant.name}</p>}
        {state.data.requirements.length > 0 && <ul>{state.data.requirements.map(item => <li key={item}>{item}</li>)}</ul>}
        <p className="ui-workspace-meta">{ageLabel(state.freshness, clock().toISOString()).text}</p>
        {state.data.state !== 'ready' && state.data.state !== 'restricted' && <WorkspaceAction disabled={pending} onClick={() => void update('onboard')}>
          {state.data.state === 'onboarding' ? 'Continue Stripe setup' : 'Connect Stripe'}
        </WorkspaceAction>}
        {(state.data.state === 'ready' || state.data.state === 'onboarding' || state.data.state === 'restricted') &&
          <WorkspaceAction disabled={pending} onClick={() => void update('disconnect')}>Pause new sales</WorkspaceAction>}
        <WorkspaceAction onClick={() => setShowSales(!showSales)}>{showSales ? 'Hide recent sales' : 'View recent sales'}</WorkspaceAction>
        {showSales && <OperationState status={sales.state.status} pending="Loading sales…" failed="Couldn’t load recent sales." retry={sales.reload}>
          {sales.state.status === 'loaded' && <>
            <p className="ui-workspace-meta">{ageLabel(sales.state.freshness, clock().toISOString()).text}</p>
            {sales.state.data.length === 0 ? <p>No sandbox sales yet.</p> : <ul className="ui-workspace-list">
              {sales.state.data.map(sale => <li key={sale.id}>
                <strong>{sale.title}</strong>
                <p>{marketplacePrice(sale)} · {sale.payment.replaceAll('-', ' ')}</p>
                <p>Order <code>{sale.id}</code></p>
                <p>Platfolio fee {marketplacePrice({ amountMinor: sale.feeMinor, currency: sale.currency })}</p>
                {sale.settlement && <>
                  <p>{settlements[sale.settlement.state]} {sale.settlement.payoutRef && <code>{sale.settlement.payoutRef}</code>}</p>
                  {sale.settlement.sellerNetMinor !== undefined && <p>Original seller net {marketplacePrice({ amountMinor: sale.settlement.sellerNetMinor, currency: sale.currency })}</p>}
                  {sale.settlement.stripeFeeMinor !== undefined && <p>Processing fee {marketplacePrice({ amountMinor: sale.settlement.stripeFeeMinor, currency: sale.currency })}</p>}
                  {!!sale.settlement.refundedMinor && <p>Buyer refund {marketplacePrice({ amountMinor: sale.settlement.refundedMinor, currency: sale.currency })}</p>}
                  {!!sale.settlement.returnedFeeMinor && <p>Returned Platfolio fee {marketplacePrice({ amountMinor: sale.settlement.returnedFeeMinor, currency: sale.currency })}</p>}
                  {sale.settlement.disputed && <p>Disputed payment. Review it in Stripe.</p>}
                  {sale.settlement.chargeRef && <details><summary>Stripe references</summary>
                    <p>Charge <code>{sale.settlement.chargeRef}</code></p>
                    {sale.settlement.balanceRef && <p>Balance entry <code>{sale.settlement.balanceRef}</code></p>}
                    {sale.settlement.applicationFeeRef && <p>Application fee <code>{sale.settlement.applicationFeeRef}</code></p>}
                    {sale.settlement.applicationFeeRefundRefs?.map(ref => <p key={ref}>Application fee refund <code>{ref}</code></p>)}
                  </details>}
                </>}
              </li>)}
            </ul>}
          </>}
        </OperationState>}
      </>}
    </OperationState>
    {problem && <p role="status">{problem}</p>}
  </WorkspacePanel>;
}
