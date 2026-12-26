import type { components } from '@platfolio/api-contract/product-types';

type Order = components['schemas']['Order'];

export const orderStates: Record<Order['state'], string> = {
  pending: 'Pending checkout', checkout_open: 'Awaiting payment', processing: 'Verifying payment',
  fulfilled: 'Fulfilled', expired: 'Checkout expired', failed: 'Payment failed',
  partially_refunded: 'Partially refunded', refunded: 'Refunded', disputed: 'Disputed',
};

export function orderPrice(price: Order['price']) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: price.currency }).format(price.amountMinor / 100);
}
