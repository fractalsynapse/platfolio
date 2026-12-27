import { outcomes } from '@platfolio/ui/content/outcomes.ts';
import type { World } from '../../../fixtures/entities/world.ts';

// The entry point can represent the return from an earlier action. Read the
// affected record, and do not replay that result on later writes or other pages.
export function entryOutcome(w:World): string | undefined {
  const {admin,commerce,editions,store,services,triage}=w;
  switch (w.scenario) {
    case 'admin-saved':
      if (admin.backup.lastVerifiedAt && admin.backup.policy?.storageConnectionId) return outcomes.backup(admin.backup.policy.storageConnectionId);
      break;
    case 'admin-current':
      if (admin.updates.status==='up_to_date' && admin.updates.installed) return outcomes.current(admin.updates.installed.version);
      break;
    case 'admin-granted': {
      const grant=admin.grants.find(item=>item.state==='active');
      if (grant?.clientId) return outcomes.grant(grant.clientId);
      break;
    }
    case 'commerce-seller-sales-pf-1042':
    case 'commerce-seller-sales-pf-1048': {
      const sale=commerce.settlements.find(item=>item.kind==='sale');
      if (sale?.orderId) return outcomes.sale(sale.orderId);
      break;
    }
    case 'commerce-seller-payouts-231': {
      const paid=commerce.settlements.filter(item=>item.state==='paid');
      const payout=paid.find(item=>item.kind==='payout');
      const orders=paid.flatMap(item=>item.kind==='sale' && item.orderId?[item.orderId]:[]);
      if (payout && orders.length) return outcomes.payout(payout.id.replace(/^payout-/,''),orders);
      break;
    }
    case 'commerce-seller-reverified':
      if (commerce.seller.chargesEnabled && commerce.seller.payoutsEnabled) return outcomes.seller;
      break;
    case 'commerce-seller-draft-saved': {
      const offer=commerce.offers.find(offer=>offer.state==='draft');
      if (offer?.terms) return outcomes.draft(offer.terms);
      break;
    }
    case 'commerce-seller-offer-paused': {
      const count=commerce.offers.filter(item=>item.state==='inactive').length;
      if (count) return outcomes.paused(count);
      break;
    }
    case 'commerce-orders-pf-1051-payment-recovered': {
      const order=commerce.orders.get('pf-1051');
      if (order?.coverage?.state==='active' && commerce.invoices.get(order.id)?.some(item=>item.state==='paid')) return outcomes.payment(order.id);
      break;
    }
    case 'commerce-development-credits-payment-recovered':
      if (commerce.budget.paidCredits && commerce.subscriptions[0]?.status==='active') return outcomes.credits(commerce.budget.paidCredits);
      break;
    case 'edition-ended': {
      const receipt=editions.receipts[0];
      if (receipt?.platformTitle && receipt.coverageUntil && editions.coverage.get(editions.teamId)?.state==='expired')
        return outcomes.coverage(receipt.platformTitle,receipt.coverageUntil.slice(0,10));
      break;
    }
    case 'service-bound': {
      const binding=services.bindings.find(item=>item.state==='ready');
      if (binding?.credentialPresence?.destination) return outcomes.binding(binding.credentialPresence.destination);
      break;
    }
    case 'service-requested': {
      const request=services.requests.find(item=>item.state==='requested');
      const service=services.catalog.find(item=>item.id===request?.serviceId);
      if (service) return outcomes.request(service.name);
      break;
    }
    case 'store-spoke-cloudflare-masked':
    case 'store-spoke-cloudflare-active': {
      const pin=store.pins.find(item=>item.id==='cloudflare-pin');
      if (pin?.state==='disabled') return outcomes.masked(pin.package);
      if (pin?.state==='enabled') return outcomes.enabled(pin.package,pin.version);
      break;
    }
    case 'store-hub-northline-blocked': {
      const release=store.releases.get('northline')?.find(item=>item.placement==='spokes_only');
      if (release) return outcomes.blocked(release.package);
      break;
    }
    case 'triage-returned': {
      const reason=triage.reviews[0]?.evidence?.at(2)?.reference;
      if (reason) return outcomes.returned(reason);
      break;
    }
    case 'triage-released':
      if (triage.reviews[0]?.state==='delivered' && triage.release.reference) return outcomes.delivered(triage.release.reference);
      break;
    case 'access-consent': {
      const provider=w.access.byTeam.get('fractalsynapse')?.find(item=>item.id==='railway');
      if (provider?.status==='pending' && provider.label) return outcomes.consent(provider.label);
      break;
    }
  }
}
