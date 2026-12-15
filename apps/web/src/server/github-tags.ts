import type { productClient } from './product.ts';

export async function readGithubTags(client: ReturnType<typeof productClient>, teamId: string, repository: string, cursor?: string) {
  return client.GET('/teams/{teamId}/connections/github/tags', {
    params: { path: { teamId }, query: { repository, limit: 100, ...(cursor ? { cursor } : {}) } },
  }).catch(() => null);
}
