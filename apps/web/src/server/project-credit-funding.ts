import { randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import { creditProjectName, type ProjectCreditFunding as Funding } from '@platfolio/ui/views/proposals/project-credit-funding.ts';
import type { readTeamPage } from './team.ts';
import { redirect } from './session.ts';

type TeamScope = Extract<Awaited<ReturnType<typeof readTeamPage>>, { state: 'ready' }>;
type Model = components['schemas'];
const unitAmountMinor = 50;
const maxQuantity = 1000;
const month = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
const date = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', dateStyle: 'long' });

function stripeLink(href: string | undefined, host: string) {
  const link = href && URL.parse(href);
  return link && link.origin === 'https://' + host && !link.username && !link.password ? link.href : undefined;
}

export async function projectCreditFunding({ team, client }: TeamScope, budget: Model['Credits'], base: string, request: Request) {
  const url = new URL(request.url);
  const { projectId } = budget;
  const path = { teamId: team.id };
  const result = await client.GET('/teams/{teamId}/subscriptions', { params: { path, query: { projectId } } }).catch(() => null);
  if (result?.response.status === 404) return {};
  if (!result?.data) return { status: 503, failure: 'Platfolio couldn’t load this project’s subscription.' };
  const subscription = result.data.items.find(row => row.projectId === projectId && row.status !== 'ended');
  const outstanding = subscription?.outstandingInvoice;
  const renewal = Boolean(subscription && subscription.revision !== undefined && subscription.renewsAt);
  const raw = url.searchParams.get('quantity');
  const quantity = raw && /^\d+$/.test(raw) ? Number(raw) : undefined;
  const valid = quantity !== undefined && quantity >= (renewal && subscription?.status !== 'ending' ? 0 : 1) && quantity <= maxQuantity;
  const selected = url.searchParams.get('funding');
  const href = (funding: Funding['step'], keepQuantity = false) => base + '?' + new URLSearchParams({
    funding, ...(keepQuantity && valid ? { quantity: String(quantity) } : {}),
  });
  let step: Funding['step'] = selected === 'quantity' || selected === 'review' || selected === 'expired' || selected === 'pending' || selected === 'paid'
    ? selected : selected === 'paused' ? 'review' : 'overview';
  if (step === 'review' && !valid) step = 'quantity';
  if (step === 'review' && selected === 'review' && request.method === 'GET' &&
      result.data.checkoutPaused && quantity !== 0 && !outstanding) {
    return { response: redirect(base + '?' + new URLSearchParams({ funding: 'paused', quantity: String(quantity) })) };
  }
  if (outstanding && (step === 'quantity' || step === 'review')) step = 'pending';
  if (step === 'paid' && !subscription?.currentCreditTerms) step = 'pending';
  if (step === 'pending' && subscription?.currentCreditTerms && !outstanding) return { response: redirect(href('paid')) };
  if (step === 'pending' && !subscription) step = 'overview';

  const offerId = 'development-' + projectId;
  const loadQuote = async () => quantity !== undefined && quantity > 0
    ? (await client.GET('/teams/{teamId}/offers/{offerId}/quote', {
      params: { path: { ...path, offerId }, query: { paidCreditQuantity: quantity } },
    }).catch(() => null))?.data : undefined;
  let refreshed: Model['OfferPreview'] | undefined;
  let status: number | undefined;
  let failure: string | undefined;
  if (request.method === 'POST' && selected === 'review') {
    if (!valid) return { status: 400, failure: 'Review the monthly quantity before continuing.' };
    const form = await request.formData().catch(() => undefined);
    const action = form?.get('fundingAction');
    const key = form?.get('key');
    const effectiveAt = form?.get('effectiveAt');
    const revision = form?.get('offerRevision');
    const amount = form?.get('amount');
    const currency = form?.get('currency');
    if (!key || typeof key !== 'string' || typeof effectiveAt !== 'string' || typeof revision !== 'string' ||
        typeof amount !== 'string' || typeof currency !== 'string') {
      return { status: 400, failure: 'Review the current subscription terms before continuing.' };
    }
    if (action === 'issue' && quantity > 0 && (!renewal || outstanding)) {
      const started = await client.POST('/teams/{teamId}/orders', {
        params: { path, header: { 'Idempotency-Key': key } },
        body: { offerId, offerRevision: Number(revision), paidCreditQuantity: quantity,
          expectedCreditPeriodStart: effectiveAt, expectedPrice: { amountMinor: Number(amount), currency } },
      }).catch(() => null);
      if (started?.data) {
        const checkout = stripeLink(started.data.checkout?.href, 'checkout.stripe.com');
        return { response: redirect(checkout ?? href('pending')) };
      }
      status = started?.response.status ?? 503;
      failure = started?.error?.detail ?? started?.error?.title ?? 'Platfolio couldn’t start payment. Check the project’s subscription before trying again.';
      if (status === 409 && !outstanding) {
        refreshed = await loadQuote();
        if (refreshed?.developmentCredits && refreshed.developmentCredits.effectiveAt !== effectiveAt) {
          return { response: redirect(href('expired', true)) };
        }
      }
    } else if (action === 'renew' && renewal && subscription && !outstanding && step === 'review') {
      const expectedRevision = Number(form?.get('subscriptionRevision'));
      const terms = { effectiveAt, expectedRevision };
      const command: Model['SubscriptionChange'] = quantity === 0 ? { ...terms, action: 'stop_renewal' } : {
        ...terms, action: subscription.status === 'ending' ? 'resume_renewal' : 'change_next_quantity',
        offerId, offerRevision: Number(revision), paidCreditQuantity: quantity, expectedPrice: { amountMinor: Number(amount), currency },
      };
      const plan = await client.POST('/teams/{teamId}/subscriptions/{subscriptionId}/plans', {
        params: { path: { ...path, subscriptionId: subscription.id }, header: { 'Idempotency-Key': key } }, body: command,
      }).catch(() => null);
      if (plan?.data) return { response: redirect('/dashboard/changes/' + encodeURIComponent(plan.data.id)) };
      status = plan?.response.status ?? 503;
      failure = plan?.error?.detail ?? 'Platfolio couldn’t prepare the renewal review.';
    } else {
      status = 409;
      failure = 'Review the current status of this project’s subscription.';
    }
  }

  const quote = step === 'review' ? refreshed ?? await loadQuote() : undefined;
  const terms = quote?.developmentCredits;
  const expires = !renewal && terms?.initialPayment ? terms.initialPayment.periodEndsAt : budget.endsAt;
  const renews = renewal ? subscription?.renewsAt : terms?.initialPayment?.nextRenewalAt;
  const receipt = step === 'paid' && subscription?.currentCreditTerms ? subscription.currentCreditTerms : undefined;
  const invoice = step === 'pending' ? outstanding : undefined;
  const paidInvoice = receipt && subscription ? (await client.GET('/teams/{teamId}/orders/{orderId}/invoices', {
    params: { path: { ...path, orderId: subscription.id }, query: { limit: 100 } },
  }).catch(() => null))?.data?.items.find(row => row.state === 'paid' && row.periodStartsAt === receipt.effectiveAt) : undefined;
  const displayedQuantity = invoice ? Math.floor(invoice.amount.amountMinor / unitAmountMinor)
    : receipt ? subscription?.capacity
      : valid ? quantity : undefined;
  const reviewPrice = terms?.monthlyPrice ?? { amountMinor: 0, currency: 'usd' };
  const reviewAt = renewal ? subscription?.renewsAt : terms?.effectiveAt;
  const submit = step === 'review' && reviewAt && (terms || (renewal && quantity === 0)) ? {
    key: randomUUID(), offerRevision: quote?.offerRevision ?? 1, effectiveAt: reviewAt, currency: reviewPrice.currency,
    amountMinor: reviewPrice.amountMinor, ...(subscription?.revision === undefined ? {} : { subscriptionRevision: subscription.revision }),
  } : undefined;
  const blocked = step === 'review' && (quantity !== 0 && (!quote || quote.eligibility !== 'eligible'));
  const invoiceHref = stripeLink(invoice?.paymentRecovery?.href, 'invoice.stripe.com');
  const funding: Funding = {
    step, base, projectName: creditProjectName(projectId),
    teamName: team.displayName, renewal, unitAmountMinor, maxQuantity,
    amountMinor: invoice?.amount.amountMinor ?? receipt?.monthlyPrice.amountMinor ?? reviewPrice.amountMinor,
    creditMonth: month.format(new Date(receipt?.effectiveAt ?? terms?.effectiveAt ?? budget.startsAt)),
    expiresOn: date.format(new Date(expires)) + ' UTC', renewsOn: date.format(new Date(renews ?? budget.endsAt)) + ' UTC',
    checkoutPaused: result.data.checkoutPaused ?? false,
    ...(displayedQuantity === undefined ? {} : { quantity: displayedQuantity }),
    ...(subscription ? { nextQuantity: subscription.nextCapacity } : {}),
    ...(invoice || paidInvoice ? { invoiceRef: (invoice ?? paidInvoice)!.id } : outstanding ? { invoiceRef: outstanding.id } : {}),
    ...(invoiceHref ? { invoiceHref } : {}),
    ...(submit ? { submit } : {}),
    ...(failure ? { failure } : {}),
    ...(blocked ? { blocked: true } : {}),
    ...(subscription?.status === 'ending' ? { ending: true } : {}),
    ...(receipt && subscription?.nextCreditTerms ? { nextAmountMinor: subscription.nextCreditTerms.monthlyPrice.amountMinor } : {}),
  };
  return { funding, status };
}
