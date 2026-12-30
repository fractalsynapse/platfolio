import { z } from 'zod';
import type { stripeConnection } from './stripe-checkout.ts';

export const stripeRef = (kind: string) => z.string().regex(new RegExp('^' + kind + '_[A-Za-z0-9]+$'));
export const stripeFullList = <T extends z.ZodType>(entry: T) => z.object({ has_more: z.literal(false), data: z.array(entry) });

export async function invoiceForStripePayment(call: ReturnType<typeof stripeConnection>['call'], paymentRef: string, live = false) {
  const matches = stripeFullList(z.object({ invoice: stripeRef('in'), livemode: z.literal(live), payment: z.object({
    type: z.literal('payment_intent'), payment_intent: z.literal(paymentRef),
  }) })).parse(await call('invoice_payments?' + new URLSearchParams({
    'payment[type]': 'payment_intent', 'payment[payment_intent]': paymentRef, limit: '2',
  })));
  if (matches.data.length > 1) throw new Error('Stripe payment resolved to multiple invoices.');
  return matches.data[0]?.invoice;
}

export async function readStripeInvoicePayment(call: ReturnType<typeof stripeConnection>['call'], invoice: string, amountMinor: number, live = false) {
  const mode = z.literal(live);
  const amount = z.literal(amountMinor);
  const usd = z.literal('usd');
  const payments = stripeFullList(z.object({
    status: z.literal('paid'), livemode: mode, amount_paid: amount,
    invoice: z.literal(invoice), currency: usd,
    payment: z.object({ type: z.literal('payment_intent'), payment_intent: stripeRef('pi') }),
  })).parse(await call('invoice_payments?' + new URLSearchParams({ invoice, status: 'paid', limit: '2' })));
  if (payments.data.length !== 1) throw new Error('A Stripe invoice requires a single captured payment.');
  const paymentId = payments.data[0]!.payment.payment_intent;
  const payment = z.object({
    id: z.literal(paymentId), livemode: mode, status: z.literal('succeeded'), currency: usd,
    amount_received: amount, latest_charge: z.object({
      id: stripeRef('ch'), livemode: mode, paid: z.literal(true), captured: z.literal(true),
      status: z.literal('succeeded'), currency: usd, amount_captured: amount, payment_intent: z.literal(paymentId),
    }),
  }).parse(await call('payment_intents/' + paymentId + '?expand[]=latest_charge'));
  const charge = payment.latest_charge.id;
  const refunds = stripeFullList(z.object({
    status: z.string(), amount: z.number().int().nonnegative(), charge: z.literal(charge), currency: usd,
  })).parse(await call('refunds?' + new URLSearchParams({ charge, limit: '100' })));
  const remaining = amountMinor - refunds.data.filter(refund => refund.status === 'succeeded').reduce((total, refund) => total + refund.amount, 0);
  if (remaining < 0) throw new Error('Stripe refunds exceed the captured invoice amount.');
  return remaining;
}
