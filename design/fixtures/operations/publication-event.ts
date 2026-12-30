import type { World } from '../entities/world.ts';

// A different actor changes publication after the visitor has loaded the
// catalog. The original page still has a link. A fresh listing search must
// no longer advertise it. No visitor receives a publishing capability.
export function publicationEvent(w: World, status: string) {
  if (status==='checkout-paused') {
    const {commerce}=w;
    const offers=commerce.offers.filter(o=>o.listingId==='field-notes');
    if (w.scenario!=='public' || commerce.checkoutPaused || w.installation.role!=='hub' ||
        !w.listings.some(l=>l.id==='field-notes' && l.status==='published') ||
        offers.length!==2 || !offers.every(o=>o.state==='active') ||
        !offers.some(o=>o.releaseId==='0.2.1')) return false;
    for (const offer of offers) offer.state='inactive';
    commerce.checkoutPaused=true;
    return true;
  }
  if (w.scenario !== 'public' || (status !== 'unlisted' && status !== 'retired')) return false;
  const listing = w.listings.find(item => item.id === 'field-notes');
  if (listing?.status !== 'published') return false;
  listing.status = status;
  const edition = w.editions.listings.find(item => item.id === listing.id);
  if (edition) edition.status = status;
  return true;
}
