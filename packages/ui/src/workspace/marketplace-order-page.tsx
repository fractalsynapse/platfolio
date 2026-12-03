import * as React from 'react';
import type { SuccessOf } from '@platfolio/api-contract/generated/types';
import { ageLabel, useClock } from '../components/freshness.ts';
import { useCommand, useOperation } from '../sdk/use-operation.ts';
import { marketplacePrice } from './marketplace-price.ts';
import { OperationState } from './operation-state.tsx';
import { workspacePaths } from './routes.ts';
import { WorkspaceAction } from './workspace-action.tsx';
import { WorkspaceLink } from './workspace-link.tsx';
import { WorkspaceModelContext } from './workspace-model.ts';
import { WorkspacePanel } from './workspace-panel.tsx';

const paymentLabels: Record<SuccessOf<'getMarketplaceOrder'>['payment'], string> = {
  'awaiting-payment': 'Awaiting payment', failed: 'Payment failed', expired: 'Checkout expired',
  paid: 'Payment confirmed', 'refund-pending': 'Refund pending', 'partially-refunded': 'Partially refunded', refunded: 'Refunded',
};

export function MarketplaceOrderPage() {
  const model = React.useContext(WorkspaceModelContext);
  const route = model?.route.kind === 'order' ? model.route : undefined;
  const teamId = route?.teamId ?? '';
  const orderId = route?.orderId ?? '';
  const params = React.useMemo(() => ({ teamId, orderId }), [teamId, orderId]);
  const order = useOperation('getMarketplaceOrder', { params, key: 'marketplace-order-' + orderId, enabled: !!route });
  const reconcile = useCommand('reconcileMarketplaceOrder');
  const [updating, setUpdating] = React.useState(false);
  const [problem, setProblem] = React.useState('');
  const clock = useClock();
  const { state } = order;
  if (!route) return null;

  async function refreshPayment() {
    setUpdating(true);
    setProblem('');
    try {
      const result = await reconcile({ params });
      if (result.ok) order.acceptConfirmed(result.value);
      else setProblem('Couldn’t check payment. Try again shortly.');
    } finally { setUpdating(false); }
  }

  return <WorkspacePanel title="Order status">
    <OperationState status={state.status} pending="Loading the order…" retry={order.reload}
      failed="Couldn’t open the order. Check that you’re signed in as an owner of the purchasing team.">
      {state.status === 'loaded' && <>
        <h2>{state.data.quote.offer.title}</h2>
        <p>{marketplacePrice(state.data.quote.offer.price)}</p>
        {state.data.quote.offer.kind === 'release' && state.data.quote.offer.connectedSeller &&
          <p>Sold by {state.data.quote.offer.connectedSeller.name} · <a href={state.data.quote.offer.connectedSeller.supportUrl} rel="noreferrer">Seller support</a></p>}
        <p role="status">{paymentLabels[state.data.payment]}</p>
        {state.data.fulfillment.state === 'fulfilled' && <>
          {state.data.fulfillment.receipt && <p>Release receipt <code>{state.data.fulfillment.receipt.id}</code></p>}
          {state.data.payment === 'refunded' ? <p>The refund ended the coverage from this order.</p>
            : <p>{new Date(state.data.fulfillment.through) <= clock() ? 'Coverage ended on'
              : state.data.quote.offer.kind === 'release' ? 'Maintenance through' : 'Access through'}{' '}
              <time dateTime={state.data.fulfillment.through}>{new Date(state.data.fulfillment.through).toLocaleString()}</time></p>}
        </>}
        {state.data.payment === 'paid' && state.data.fulfillment.state === 'pending' && <p>Payment is confirmed. Access is still being prepared.</p>}
        <p className="ui-workspace-meta">{ageLabel(state.freshness, clock().toISOString()).text}</p>
        <WorkspaceAction variant="secondary" disabled={updating} onClick={() => void refreshPayment()}>
          {updating ? 'Checking payment…' : 'Check payment'}
        </WorkspaceAction>
        {state.data.quote.offer.kind === 'release'
          ? <WorkspaceLink href={workspacePaths.marketplacePlatform(state.data.quote.offer.release.platformId)}>View release offers</WorkspaceLink>
          : <WorkspaceLink href={workspacePaths.marketplace}>Back to Marketplace</WorkspaceLink>}
      </>}
    </OperationState>
    {problem && <p role="status">{problem}</p>}
  </WorkspacePanel>;
}
