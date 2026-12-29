import type { World } from '../entities/world.ts';

// A different actor changes publication after the visitor has loaded the
// catalog. The original page still has a link. A fresh listing search must
// no longer advertise it. No visitor receives a publishing capability.
export function publicationEvent(w: World, status: string) {
  if (w.scenario !== 'public' || (status !== 'unlisted' && status !== 'retired')) return false;
  const listing = w.listings.find(item => item.id === 'field-notes');
  if (listing?.status !== 'published') return false;
  listing.status = status;
  const edition = w.editions.listings.find(item => item.id === listing.id);
  if (edition) edition.status = status;
  return true;
}
