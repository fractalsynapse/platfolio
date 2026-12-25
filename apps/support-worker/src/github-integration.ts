import type { githubSupportIssues, SupportIssueRepository } from '../../../packages/contracts/src/support-issues.ts';
import type { IntegrationState } from '../../../packages/contracts/src/integration-state.ts';
import { cordisIntegrationDriver, runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';

export function supportGithubIntegration(state: IntegrationState, connection: Parameters<typeof githubSupportIssues>[0],
  onDisposalFailure: () => void) {
  const activation = runtimeIntegrations(state, { trusted: { 'support-worker': cordisIntegrationDriver() }, sandbox: {} }, onDisposalFailure);
  const issues: SupportIssueRepository = {
    id: connection.repositoryId,
    repository: connection.repository,
    async use(action) {
      const result = await activation.use({ kind: 'workspace' }, '@platfolio/github', 'support-worker', 'support-issues', async binding => {
        const { connect } = binding as { connect?: typeof githubSupportIssues };
        if (typeof connect === 'function') return { value: await connect(connection).use(action) };
      });
      if (!result) throw new Error('Enable GitHub for this workspace before using the support repository.');
      return result.value;
    },
  };
  return { issues, close: activation.close };
}
