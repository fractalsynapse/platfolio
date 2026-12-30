import { z } from 'zod';
import type { MarketplaceOfferRevision } from '@platfolio/contracts';
import type { stripeConnection } from './stripe-checkout.ts';

const product = z.object({
  id: z.string().regex(/^prod_[A-Za-z0-9_-]+$/), active: z.boolean(), livemode: z.boolean(),
  metadata: z.object({ platfolio_platform: z.string().optional(), platfolio_offer: z.string().optional(), platfolio_credit_project: z.string().optional() }),
});
const price = z.object({
  id: z.string().regex(/^price_[A-Za-z0-9]+$/), active: z.boolean(), livemode: z.boolean(),
  product: product.shape.id, lookup_key: z.string(), currency: z.string(), unit_amount: z.number().int(),
  billing_scheme: z.literal('per_unit'), type: z.enum(['one_time', 'recurring']),
  recurring: z.object({ interval: z.string(), interval_count: z.number(), usage_type: z.string() }).nullish(),
});
const products = z.object({ has_more: z.literal(false), data: z.array(product).max(1) });
const prices = z.object({ has_more: z.literal(false), data: z.array(price).max(1) });

export function stripeCatalog(call: ReturnType<typeof stripeConnection>['call'], live: boolean) {
  return async (quote: MarketplaceOfferRevision) => {
    const { offer } = quote;
    if (!offer.available || offer.kind !== 'release' || offer.connectedSeller) {
      throw new Error('Only approved first-party release offers can be synchronized to this Stripe catalog.');
    }
    const { platformId } = offer.release;
    const lookup = `platfolio_${quote.id}_r${quote.revision}`;
    const productId = 'prod_platfolio_' + platformId;
    return reconcilePrice(call, live, {
      lookup, productId, currency: offer.price.currency.toLowerCase(), amount: offer.price.amountMinor,
      recurring: offer.coverageInterval === 'month',
      matchesProduct: row => row.metadata.platfolio_platform === platformId ||
        (row.metadata.platfolio_platform === undefined && row.metadata.platfolio_offer === quote.id),
      productTerms: { id: productId, name: offer.title, 'metadata[platfolio_platform]': platformId },
      legacyOffer: quote.id,
    });
  };
}

export function stripePriorityCreditPrice(call: ReturnType<typeof stripeConnection>['call'], live: boolean, projectId: string, recurring = true) {
  const projectKey = projectId.replace(/[-.]/g, mark => mark === '-' ? '_h' : '_d');
  const key = 'platfolio_priority_credits_' + projectKey;
  const productId = 'prod_' + key;
  return reconcilePrice(call, live, {
    lookup: key + (recurring ? '_monthly_v1' : '_first_invoice_v1'), productId, currency: 'usd', amount: 50, recurring,
    matchesProduct: row => row.id === productId && row.metadata.platfolio_credit_project === projectId,
    productTerms: { id: productId, name: 'Platfolio Priority credits', 'metadata[platfolio_credit_project]': projectId },
  });
}

async function reconcilePrice(call: ReturnType<typeof stripeConnection>['call'], live: boolean, terms: {
  lookup: string; productId: string; currency: string; amount: number; recurring: boolean;
  matchesProduct: (row: z.infer<typeof product>) => boolean;
  productTerms: Record<string, string>; legacyOffer?: string;
}) {
  const { lookup, productId, currency, amount, recurring } = terms;
  const listPrices = async () => prices.parse(await call('prices?' + new URLSearchParams({
    'lookup_keys[]': lookup, active: 'true', limit: '2',
  }))).data[0];
  const existing = await listPrices();
  const catalogProduct = existing ? product.parse(await call('products/' + existing.product)) : await findOrCreateProduct();
  if (!catalogProduct.active || catalogProduct.livemode !== live || !terms.matchesProduct(catalogProduct)) {
    throw new Error('The Stripe product differs from the approved catalog.');
  }
  const approved = existing ?? await createPrice();
  if (!approved.active || approved.livemode !== live || approved.product !== catalogProduct.id ||
      approved.lookup_key !== lookup || approved.currency !== currency || approved.unit_amount !== amount ||
      (recurring ? approved.type !== 'recurring' || approved.recurring?.interval !== 'month' ||
        approved.recurring.interval_count !== 1 || approved.recurring.usage_type !== 'licensed' :
        approved.type !== 'one_time' || approved.recurring != null)) {
    throw new Error('The Stripe price differs from the approved offer revision.');
  }
  return approved.id;

  async function findOrCreateProduct() {
    const listProducts = async () => products.parse(await call('products?' + new URLSearchParams({
      'ids[]': productId, limit: '2',
    }))).data[0];
    const current = await listProducts();
    if (current) return current;
    if (terms.legacyOffer) {
      const adopted = products.parse(await call('products/search?' + new URLSearchParams({
        query: `active:'true' AND metadata['platfolio_offer']:'${terms.legacyOffer}'`, limit: '2',
      }))).data[0];
      if (adopted) return adopted;
    }
    try {
      return product.parse(await call('products', new URLSearchParams(terms.productTerms), 'platfolio-product-' + productId));
    } catch (error) {
      const recovered = await listProducts();
      if (!recovered) throw error;
      return recovered;
    }
  }

  async function createPrice() {
    const input = new URLSearchParams({ product: catalogProduct.id,
      currency, unit_amount: String(amount), lookup_key: lookup,
    });
    if (recurring) input.set('recurring[interval]', 'month');
    try {
      return price.parse(await call('prices', input, 'platfolio-price-' + lookup));
    } catch (error) {
      const recovered = await listPrices();
      if (!recovered) throw error;
      return recovered;
    }
  }
}
