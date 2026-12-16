import { githubHumanIdentity } from './oauth.ts';
import { GithubAppProvider, createInstallationAccessToken, dispatchWorkflowRun, readRepositoryFile } from '../../../packages/contracts/src/scm-github.ts';
import { githubActionsIdentity, matchesGithubBuildRun, matchesGithubWorkflow } from '../../../apps/control-plane/src/github-actions-identity.ts';
import { imageRegistryPull } from '../../../packages/deployments/src/artifacts/customer-source-images.ts';
import { defineRuntimeIntegration } from '../../../packages/plugin-sdk/src/runtime-integration.ts';

export default defineRuntimeIntegration(() => ({
  'source-control': {
    registration: () => new GithubAppProvider(),
    installationToken: createInstallationAccessToken,
    readFile: readRepositoryFile,
  },
  workflow: { dispatch: dispatchWorkflowRun, matchesRun: matchesGithubBuildRun },
  'workload-identity': { verifier: githubActionsIdentity, matchesWorkflow: matchesGithubWorkflow },
  'app-identity': { githubOAuth: githubHumanIdentity },
  registry: {
    pull(repository: string, request?: Parameters<typeof imageRegistryPull>[1], credential?: Parameters<typeof imageRegistryPull>[2]) {
      if (!/^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)+$/.test(repository)) {
        throw new Error('Select an exact GHCR repository');
      }
      return imageRegistryPull({ origin: 'https://ghcr.io', repo: repository }, request, credential);
    },
  },
}));
