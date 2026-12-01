export function marketplacePrice(price: { amountMinor: number; currency: string }) {
  const format = new Intl.NumberFormat(undefined, { style: 'currency', currency: price.currency });
  const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
  return format.format(price.amountMinor / 10 ** digits) + ' ' + price.currency;
}

export function followStripeCheckout(checkoutUrl: string) {
  const url = new URL(checkoutUrl);
  if (url.origin !== 'https://checkout.stripe.com' || url.username || url.password) return false;
  globalThis.location.assign(url.href);
  return true;
}
