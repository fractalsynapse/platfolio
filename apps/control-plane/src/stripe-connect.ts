import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { MarketplaceSeller, MarketplaceSellerSale } from '@platfolio/api-contract/generated/types';
import type { MarketplaceOrder, MarketplacePaymentObservation } from '@platfolio/contracts';
import { workspacePaths } from './provider-return-paths.ts';
import { stripeCheckout, stripeConnection, type StripeCheckoutConfig } from './stripe-checkout.ts';

const capability = z.object({ status: z.string() }).nullish();
const connectedAccount = z.object({
  id: z.string(), livemode: z.literal(false), closed: z.boolean().nullish(), dashboard: z.string().nullish(),
  display_name: z.string().trim().min(1).max(160).nullish(),
  defaults: z.object({ currency: z.string().nullish(), responsibilities: z.object({ fees_collector: z.string().nullish(),
    losses_collector: z.string().nullish(), requirements_collector: z.string().nullish() }).nullish() }).nullish(),
  identity: z.object({ country: z.string().nullish() }).nullish(),
  configuration: z.object({ merchant: z.object({ capabilities: z.object({ card_payments: capability,
    stripe_balance: z.object({ payouts: capability }).nullish() }).nullish() }).nullish() }).nullish(),
});
const charge = z.object({ id: z.string().regex(/^ch_[A-Za-z0-9]+$/), livemode: z.literal(false), currency: z.literal('usd'),
  disputed: z.boolean(), amount_refunded: z.number().int().nonnegative(), balance_transaction: z.string().regex(/^txn_[A-Za-z0-9]+$/).nullish() });
const transaction = z.object({ id: z.string(), source: z.string(), created: z.number().int().positive(), currency: z.literal('usd'), amount: z.number().int(), net: z.number().int(),
  status: z.enum(['available', 'pending']), fee_details: z.array(z.object({ type: z.string(), amount: z.number().int() })) });
const fee = z.object({ id: z.string().regex(/^fee_[A-Za-z0-9]+$/), account: z.string(), charge: z.string(), livemode: z.literal(false),
  currency: z.literal('usd'), amount: z.number().int().positive(), amount_refunded: z.number().int().nonnegative(),
  refunds: z.object({ data: z.array(z.object({ id: z.string().regex(/^fr_[A-Za-z0-9]+$/) })) }).optional() });
const payouts = z.object({ data: z.array(z.object({ id: z.string().regex(/^po_[A-Za-z0-9]+$/), status: z.string(),
  automatic: z.boolean(), currency: z.string() })) });
const payoutTransactions = z.object({ has_more: z.boolean(), data: z.array(z.object({ id: z.string(), source: z.string().nullish() })) });

type Settlement = NonNullable<MarketplaceSellerSale['settlement']>;

export function stripeConnect(config: StripeCheckoutConfig, fetchImpl: typeof fetch = fetch) {
  if (!config.connect || config.mode !== 'sandbox') return;
  const { account: accountId, teamId, supportUrl, webhookSecret } = config.connect;
  const platform = stripeConnection(config, fetchImpl);
  const seller = stripeConnection(config, fetchImpl, accountId);
  const provider = stripeCheckout({ account: config.account, mode: config.mode, apiKey: config.apiKey,
    siteOrigin: config.siteOrigin, webhookSecret }, fetchImpl, Date.now, accountId);

  async function status(): Promise<MarketplaceSeller> {
    await platform.verifyAccount();
    const query = new URLSearchParams([['include[0]', 'defaults'], ['include[1]', 'identity'], ['include[2]', 'configuration.merchant']]);
    const account = connectedAccount.parse(await platform.core('accounts/' + accountId + '?' + query));
    const responsibility = account.defaults?.responsibilities;
    if (account.id !== accountId || account.closed || account.dashboard !== 'full' ||
        responsibility?.fees_collector !== 'stripe' || responsibility.losses_collector !== 'stripe' ||
        responsibility.requirements_collector !== 'stripe' || account.defaults?.currency !== 'usd' || account.identity?.country !== 'US') {
      return { state: 'restricted', requirements: ['Check the approved US seller account and its Stripe settings.'] };
    }
    const capabilities = account.configuration?.merchant?.capabilities;
    const requirements: string[] = [];
    if (!account.display_name) requirements.push('Set your public business name in Stripe.');
    if (capabilities?.card_payments?.status !== 'active') requirements.push('Finish Stripe verification to accept cards.');
    if (capabilities?.stripe_balance?.payouts?.status !== 'active') requirements.push('Enable USD payouts in Stripe.');
    return { state: requirements.length ? 'onboarding' : 'ready', requirements,
      ...(account.display_name ? { merchant: { name: account.display_name, supportUrl } } : {}) };
  }

  async function onboardFlow(team: string, key?: string, destination: 'connections' | 'seller' = 'connections') {
    const path = destination === 'seller' ? workspacePaths.team(encodeURIComponent(team)) + '/seller' : workspacePaths.teamConnections(team);
    const back = new URL(path, config.siteOrigin).href;
    const result = z.object({ account: z.literal(accountId), livemode: z.literal(false), url: z.string().url(), expires_at: z.iso.datetime({ offset: true }).optional() }).parse(await platform.core('account_links', {
      account: accountId, use_case: { type: 'account_onboarding', account_onboarding: {
        return_url: back, refresh_url: back,
      } },
    }, key));
    const url = new URL(result.url);
    const stripeLink = (url.origin === 'https://accounts.stripe.com' && url.pathname.startsWith('/r/')) ||
      (url.origin === 'https://connect.stripe.com' && url.pathname.startsWith('/setup/s/'));
    if (!stripeLink || url.username || url.password) throw new Error('Unexpected Stripe onboarding URL.');
    return { href: url.href, expiresAt: result.expires_at };
  }

  async function onboard(team: string) {
    return (await onboardFlow(team)).href;
  }

  async function paymentCharge(paymentRef: string) {
    if (!/^pi_[A-Za-z0-9]+$/.test(paymentRef)) throw new Error('Unexpected Stripe payment reference.');
    return z.object({ id: z.literal(paymentRef), latest_charge: charge }).parse(await seller.call(
      'payment_intents/' + paymentRef + '?' + new URLSearchParams([['expand[]', 'latest_charge']]))).latest_charge;
  }

  async function findFee(chargeId: string, amount: number) {
    const result = z.object({ has_more: z.boolean(), data: z.array(fee) }).parse(await platform.call(
      'application_fees?' + new URLSearchParams({ charge: chargeId, limit: '2' })));
    const entry = result.data[0];
    if (result.has_more || result.data.length > 1 || (entry &&
        (entry.account !== accountId || entry.charge !== chargeId || entry.amount !== amount || entry.amount_refunded > amount))) {
      throw new Error('Stripe fee differs from the saved seller and order.');
    }
    return entry;
  }

  async function refundFee(order: MarketplaceOrder, payment: MarketplacePaymentObservation) {
    if (!order.connectFeeMinor || !('paymentRef' in payment) || !payment.refundedMinor) return;
    const captured = await paymentCharge(payment.paymentRef);
    const entry = await findFee(captured.id, order.connectFeeMinor);
    if (!entry) throw new Error('Stripe is still preparing the application fee.');
    const target = Math.round(order.connectFeeMinor * payment.refundedMinor / order.quote.offer.price.amountMinor);
    if (target > order.connectFeeMinor) throw new Error('Stripe refund exceeds the captured order.');
    if (target > entry.amount_refunded) {
      const amount = target - entry.amount_refunded;
      z.object({ fee: z.literal(entry.id), amount: z.literal(amount), id: z.string().regex(/^fr_[A-Za-z0-9]+$/) }).parse(
        await platform.call(`application_fees/${entry.id}/refunds`, new URLSearchParams({ amount: String(amount) }),
          `platfolio-connect-refund-${entry.id}-${entry.amount_refunded}-${target}`));
    }
  }

  async function refund(order: MarketplaceOrder, paymentRef: string, sessionRef: string, planId: string,
    amountMinor: number, observedRefunds: number, reason: 'duplicate' | 'requested_by_customer' | 'seller_decision') {
    await platform.verifyAccount();
    if (!order.connectFeeMinor || order.quote.sellerTeamId !== teamId) throw new Error('Seller scope changed.');
    const current = await provider.read(sessionRef, order);
    if (!('paymentRef' in current) || current.paymentRef !== paymentRef) throw new Error('The charge changed.');
    const captured = await paymentCharge(paymentRef);
    const refundSchema = z.object({
      id: z.string().regex(/^re_[A-Za-z0-9]+$/), charge: z.literal(captured.id), payment_intent: z.literal(paymentRef),
      currency: z.literal('usd'), amount: z.number().int().positive(), status: z.string(), metadata: z.record(z.string(), z.string()),
    });
    const prior = z.object({ has_more: z.literal(false), data: z.array(refundSchema) }).parse(await seller.call(
      'refunds?' + new URLSearchParams({ charge: captured.id, limit: '100' })));
    const replay = prior.data.find(item => item.metadata.platfolio_refund_plan === planId);
    if (replay) {
      return replay.amount === amountMinor && ['succeeded', 'pending', 'requires_action'].includes(replay.status) ? replay : undefined;
    }
    if (captured.disputed || prior.data.some(item => ['pending', 'requires_action'].includes(item.status)) ||
        captured.amount_refunded !== observedRefunds || amountMinor > order.quote.offer.price.amountMinor - captured.amount_refunded) return;
    const params = new URLSearchParams({ payment_intent: paymentRef, amount: String(amountMinor), 'metadata[platfolio_refund_plan]': planId });
    if (reason !== 'seller_decision') params.set('reason', reason);
    const created = refundSchema.parse(await seller.call('refunds', params, 'platfolio-refund-' + planId));
    const result = refundSchema.parse(await seller.call('refunds/' + created.id));
    if (result.id !== created.id) throw new Error('Unexpected Stripe refund reference.');
    return result.amount === amountMinor && result.metadata.platfolio_refund_plan === planId &&
      ['succeeded', 'pending', 'requires_action'].includes(result.status) ? result : undefined;
  }

  async function settlement(order: MarketplaceOrder, paymentRef: string): Promise<Settlement> {
    await platform.verifyAccount();
    const captured = await paymentCharge(paymentRef);
    const applicationFee = await findFee(captured.id, order.connectFeeMinor!);
    const observations = { chargeRef: captured.id, disputed: captured.disputed, refundedMinor: captured.amount_refunded,
      ...(applicationFee ? { returnedFeeMinor: applicationFee.amount_refunded, applicationFeeRef: applicationFee.id,
        ...(applicationFee.refunds ? { applicationFeeRefundRefs: applicationFee.refunds.data.map(row => row.id) } : {}) } : {}) };
    if (!captured.balance_transaction || !applicationFee) return { state: 'pending', ...observations };
    const balance = transaction.parse(await seller.call('balance_transactions/' + captured.balance_transaction));
    if (balance.id !== captured.balance_transaction || balance.source !== captured.id || balance.amount !== order.quote.offer.price.amountMinor) {
      throw new Error('Stripe balance entry differs from the saved order.');
    }
    const amounts = { ...observations, sellerNetMinor: balance.net, balanceRef: balance.id,
      stripeFeeMinor: balance.fee_details.filter(item => item.type === 'stripe_fee').reduce((sum, item) => sum + item.amount, 0) };
    if (balance.status === 'pending') return { state: 'pending', ...amounts };
    const history = payouts.parse(await seller.call('payouts?status=paid&limit=10'));
    for (const payout of history.data.filter(item => item.automatic && item.status === 'paid' && item.currency === 'usd')) {
      // Stripe forbids combining payout and source. Narrow by the verified ledger timestamp,
      // then match both the balance transaction and its charge in the payout's transactions.
      const query = new URLSearchParams({ payout: payout.id, created: String(balance.created), limit: '100' });
      while (true) {
        const details = payoutTransactions.parse(await seller.call('balance_transactions?' + query));
        if (details.data.some(item => item.id === balance.id && item.source === captured.id)) {
          return { state: 'paid-out', ...amounts, payoutRef: payout.id };
        }
        if (!details.has_more) break;
        const cursor = details.data.at(-1)?.id;
        if (!cursor || cursor === query.get('starting_after')) throw new Error('Stripe returned an invalid automatic payout cursor.');
        query.set('starting_after', cursor);
      }
    }
    return { state: 'available', ...amounts };
  }

  async function canSell(order: MarketplaceOrder) {
    const observed = await status();
    const { offer } = order.quote;
    return order.quote.sellerTeamId === teamId && offer.kind !== 'service' && observed.state === 'ready' &&
      isDeepStrictEqual(offer.connectedSeller, observed.merchant);
  }

  return { teamId, provider, status, onboard, onboardFlow, canSell, settlement, refundFee, refund };
}

export type StripeConnect = NonNullable<ReturnType<typeof stripeConnect>>;
