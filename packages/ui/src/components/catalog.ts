import type { components, operations } from '@platfolio/api-contract/product-types';

export type Listing = components['schemas']['Listing'];
export type Release = components['schemas']['Release'];
export type Kind = components['schemas']['PlatformKind'];
type Query = NonNullable<operations['listPlatforms']['parameters']['query']>;

export const kindLabel: Record<Kind, string> = {
  starter_template: 'Starter template',
  shared_service: 'Shared service',
  hosted_application: 'Hosted application',
};

export const catalogTabs: { label: string; kind?: Kind }[] = [
  { label: 'All platforms' },
  { label: 'Starter templates', kind: 'starter_template' },
  { label: 'Shared services', kind: 'shared_service' },
  { label: 'Hosted apps', kind: 'hosted_application' },
];

export function labelFor(value: string): string {
  switch (value) {
    case 'typescript': return 'TypeScript';
    case 'javascript': return 'JavaScript';
    case 'keycloak': return 'Keycloak';
    case 'docker-compose': return 'Docker Compose';
    default: return value.charAt(0).toUpperCase() + value.slice(1).replaceAll('-', ' ');
  }
}

export function catalogQuery(input: URLSearchParams): Query {
  const result: Query = {};
  const kind = catalogTabs.find((tab) => tab.kind === input.get('kind'))?.kind;
  const q = input.get('q')?.trim();
  if (kind) result.kind = kind;
  if (q) result.q = q.slice(0, 140);
  for (const name of ['publisher', 'topic', 'technology'] as const) {
    const tag = input.get(name);
    if (tag && /^[a-z0-9][a-z0-9-]{0,62}$/.test(tag)) result[name] = tag;
  }
  if (input.get('price') === 'free') result.price = 'free';
  if (input.get('sort') === 'popular') result.sort = 'popular';
  const cursor = input.get('cursor');
  if (cursor && cursor.length <= 2048) result.cursor = cursor;
  return result;
}

export function catalogHref(query: Query, changes: { [Key in keyof Query]?: Query[Key] | undefined } = {}, base = '/marketplace'): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...query, ...changes })) {
    if (value !== undefined) params.set(key, String(value));
  }
  return base + (params.size ? '?' + params.toString() : '');
}

export function releaseTime(value: string): string {
  const date = new Date(value);
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(date) + ' UTC';
}

export function teamPlatformHref(teamPath: string, listing: string, release?: string, filters?: URLSearchParams) {
  const query = new URLSearchParams(filters);
  query.set('listing',listing);
  if (release) query.set('release',release);
  return teamPath + '/marketplace?' + query;
}
export const listingHref = (id: string) => '/marketplace/' + encodeURIComponent(id);
export const releaseHref = (id: string, releaseId: string) => listingHref(id) + '/releases/' + encodeURIComponent(releaseId);
