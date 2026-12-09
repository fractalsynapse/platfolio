import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import { GithubDisconnectTargetSchema } from '../../../packages/contracts/src/github-connection.ts';
import { bindConnectionReviews, reviewHash } from './connection-reviews.ts';
import type { bindSpokeGithubConnection } from './spoke-github-connection.ts';

type Input = components['schemas']['ConnectionPlan'];

export function bindSpokeGithubReviews(contract: ProductContract, context: KernelContext, siteOrigin: string,
  installationId: string, github: NonNullable<ReturnType<typeof bindSpokeGithubConnection>>) {
  async function affectedApps(repositories: string[]) {
    const { store } = context;
    const allowed = new Set(repositories.map((repo) => repo.toLowerCase()));
    if (!allowed.size) return [];
    const [instances, drafts] = await Promise.all([store.listInstances(github.teamId), store.listAppDrafts(github.teamId)]);
    const uses = await Promise.all(instances.filter((instance) => instance.state !== 'removed').map(async ({ id, name }) => {
      const repo = await store.getRepoConnection(id);
      return repo.ok && allowed.has(repo.value.repo.toLowerCase()) ? { id, name, repo: repo.value.repo } : undefined;
    }));
    for (const { id, displayName: name, compose } of drafts) {
      const repositorySource = compose?.repositorySource;
      if (repositorySource && allowed.has(repositorySource.repository.toLowerCase())) {
        uses.push({ id, name, repo: repositorySource.repository });
      }
    }
    return uses.filter((entry) => entry !== undefined).sort((left, right) => left.id.localeCompare(right.id));
  }

  return bindConnectionReviews(contract, context, siteOrigin, installationId, {
    operationId: 'planConnectionChange', action: 'disconnect_github', evidence: 'GitHub installation and spoke grant removed',
    matches: (input) => (input as Input | undefined)?.connectionId === 'github',
    async inspect(owner, raw) {
      const input = raw as Input;
      if (owner.teamId !== github.teamId) return { status: 404 };
      if (input.action !== 'disconnect' || input.selectedVersion) {
        return { status: 422, reason: 'Choose Reconnect to renew GitHub access.' };
      }
      const result = await github.disconnectTarget();
      if (!result.ok) return result.status === 409
        ? { status: 409, reason: 'Check that the App is still in GitHub and renew its access before reviewing disconnection.' }
        : { status: 503, reason: 'Check that GitHub and secret storage are available, then retry.' };
      const parsed = GithubDisconnectTargetSchema.safeParse(result.body);
      if (!parsed.success) return { status: 503 };
      const target = parsed.data;
      const affected = await affectedApps(target.repositories);
      return { connectionId: 'github', target: JSON.stringify(target), revision: String(target.revision),
        impact: reviewHash(affected), changes: [
          `Remove the GitHub installation for ${target.resource} and retire its spoke key.`,
          'Running apps keep their current deployments and storage. Future GitHub reads and workflow dispatches require a new grant.',
          ...target.repositories.slice(0, 40).map((repo) => `Repository: ${repo}`),
          ...affected.slice(0, 40).map(({ name, repo }) => `App: ${name} uses ${repo}`),
          ...(target.repositories.length > 40 || affected.length > 40 ? ['See the connection and app inventory for the additional entries.'] : []),
        ] };
    },
    async execute(owner, review) {
      const parsed = GithubDisconnectTargetSchema.safeParse(JSON.parse(review.target));
      if (!parsed.success || owner.teamId !== github.teamId || Date.parse(review.plan.expiresAt) <= Date.now()) {
        return { status: 412, reason: 'Open Connections for a fresh GitHub review.' };
      }
      const { repositories, ...target } = parsed.data;
      if (reviewHash(await affectedApps(repositories)) !== review.impact) {
        return { status: 412, reason: 'The affected apps changed. Open Connections for a fresh GitHub review.' };
      }
      const state = await github.disconnect({ ...target, planId: review.plan.id });
      if (state === 'revoked') return;
      if (state === 'stale') return { status: 412, reason: 'The GitHub scope changed. Review the current connection first.' };
      return { status: 503, reason: 'Platfolio couldn’t verify revocation. Check GitHub and retry the reviewed change.' };
    },
  });
}
