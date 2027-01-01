import type { operations } from '@platfolio/api-contract/product-types';

type Query = NonNullable<operations['listProposals']['parameters']['query']>;
export const deliveries = { active: 'Active', delivered: 'Delivered' } as const;
export const states = {
  accepted: 'Accepted', implementing: 'Implementing', staging: 'Staging', delivered: 'Delivered',
  voting: 'Voting', in_review: 'In review', deferred: 'Deferred', merged: 'Merged', closed: 'Closed',
} as const;
export const sorts = {
  priority: 'Priority', newest: 'Recently published', most_supporters: 'Most supporting teams',
  updated: 'Recently updated', fewest_credits: 'Fewest credits',
} as const;

export function trackerQuery(params: URLSearchParams, project?: string): Query {
  const q = params.get('q')?.trim().slice(0, 140);
  const state = params.get('state');
  const sort = params.get('sort');
  const topic = params.get('topic');
  const cursor = params.get('cursor');
  const projectId = project ?? params.get('projectId');
  const changedSince = params.get('changedSince');
  const changed = changedSince && /^\d{4}-\d{2}-\d{2}$/.test(changedSince) ? changedSince + 'T00:00:00Z' : changedSince;
  const validId = (value: string | null) => value && /^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/.test(value);
  return {
    delivery: params.get('delivery') === 'delivered' ? 'delivered' : 'active',
    ...(validId(projectId) ? { projectId: projectId! } : {}),
    ...(q ? { q } : {}),
    ...(state && Object.hasOwn(states, state) ? { state: state as keyof typeof states } : {}),
    ...(sort && Object.hasOwn(sorts, sort) ? { sort: sort as keyof typeof sorts } : {}),
    ...(validId(topic) ? { topic: topic! } : {}),
    ...(changed && Number.isFinite(Date.parse(changed)) ? { changedSince: new Date(changed).toISOString() } : {}),
    ...(cursor && cursor.length <= 512 ? { cursor } : {}),
  };
}

export function trackerHref(base: string, query: { [Key in keyof Query]: Query[Key] | undefined }, proposalId?: string, revisionId?: string) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    // Active is the default on both trackers. Keep every non-default
    // filter, including the cursor used to return from a detail page.
    if (key === 'delivery' && value === 'active') continue;
    if (value !== undefined && (key !== 'projectId' || base === '/proposals')) params.set(key, String(value));
  }
  if (proposalId && base !== '/proposals') params.set('proposalId', proposalId);
  if (revisionId) params.set('revisionId', revisionId);
  const path = proposalId && base === '/proposals' ? base + '/' + encodeURIComponent(proposalId) : base;
  const search = params.toString();
  return search ? path + '?' + search : path;
}
