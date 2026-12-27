import type { Listing } from '@platfolio/ui/components/catalog.ts';
import hostedCover from '@platfolio/ui/assets/marketplace-hosted.webp?url';
import sharedCover from '@platfolio/ui/assets/marketplace-identity.webp?url';
import { id, platforms, type Screen } from '../../../fixtures/managed/states.ts';
import { date, platformDetails, publisher, releaseRecord } from '../../../fixtures/managed/platform-data.ts';

interface Props {
  product: NonNullable<Screen['productPage']>;
}
export function platformInputs({ platform, page }: Props['product']) {
  const data = platformDetails[platform];
  const product = platforms[platform];
  const versions = [releaseRecord(platform), releaseRecord(platform, true)];
  const selected = page === 'previous' ? versions[1]! : versions[0]!;
  const overview = '/marketplace/' + platform;
  const target = platform === 'treeseed' ? id('install') : id('provider-configure');
  const link = (value: string) => '/dashboard/mockup-managed-app/' + value;
  const listing: Listing = {
    id: platform,
    slug: platform,
    ...product,
    status: 'published',
    publisher,
    publishedAt: date,
    latestReleaseId: product.version,
    presentation: {
      readmeMarkdown: data.readme,
      bannerUrl: platform === 'treeseed' ? hostedCover : sharedCover,
      topics: [...data.topics],
      technologies: [...data.technologies],
    },
    support: { rel: 'support', href: data.repository + '/issues', label: 'Project support' },
  };
  const overviewPage = page === 'overview';
  const exact = page !== 'changelog';
  const verification = page === 'verification';
  const verificationTarget = id(platform + (verification ? '-release' : '-release-verification'));
  const details = {
    data,
    product,
    publisherName: publisher.displayName,
    publisherHref: '/teams/' + publisher.handle,
    overview,
    overviewPage,
    exact,
    selected,
    versions,
    deployHref: link(target),
    verification,
    verificationTarget,
  };
  return {
    overviewPage,
    listing,
    details,
    title: exact ? product.title + ' ' + selected.version : product.title + ' releases',
    description: product.summary,
  };
}
