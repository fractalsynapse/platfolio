import { catalogQuery, type Listing } from '@platfolio/ui/components/catalog.ts';
import hostedCover from '@platfolio/ui/assets/marketplace-hosted.webp?url';
import sharedCover from '@platfolio/ui/assets/marketplace-identity.webp?url';
import { id } from '../../../fixtures/managed/states.ts';

const base = '/dashboard/mockup-managed-app/' + id('catalog');
const publisher = { displayName: 'Fractal Synapse', handle: 'fractalsynapse', public: true };
const date = '2026-12-25T15:00:00Z';
const platforms: Listing[] = [
  {
    id: 'treeseed',
    slug: 'treeseed',
    title: 'TreeSeed',
    kind: 'hosted_application',
    status: 'published',
    publisher,
    publishedAt: date,
    summary: 'Write books and publish shared knowledge collections in your workspace.',
    presentation: { bannerUrl: hostedCover, topics: ['knowledge-management'], technologies: ['typescript'] },
  },
  {
    id: 'treedx',
    slug: 'treedx',
    title: 'TreeDX',
    kind: 'shared_service',
    status: 'published',
    publisher,
    publishedAt: date,
    summary: 'Give apps a shared Git-backed service for versioned documents.',
    presentation: { bannerUrl: sharedCover, topics: ['versioned-storage'], technologies: ['elixir'] },
  },
];
export function catalogInputs(params: URLSearchParams) {
  const query = catalogQuery(params);
  const items = platforms.filter(
    (item) =>
      (!query.q ||
        [item.title, item.summary, item.publisher.displayName]
          .join(' ')
          .toLowerCase()
          .includes(query.q.toLowerCase())) &&
      (!query.publisher || item.publisher.handle === query.publisher) &&
      (!query.kind || item.kind === query.kind) &&
      (!query.topic || item.presentation?.topics?.includes(query.topic)) &&
      (!query.technology || item.presentation?.technologies?.includes(query.technology)),
  );
  return { base, query, items, platforms };
}
