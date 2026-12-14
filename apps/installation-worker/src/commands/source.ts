import type { RegisterCommand } from '../commands.ts';
import type { InstallationRuntime } from '../runtime.ts';

type Dependencies = Pick<InstallationRuntime,
  'github' | 'imagePreparation'>;

export function registerSource(on: RegisterCommand, dependencies: Dependencies) {
  const { github, imagePreparation } = dependencies;
  on('github-connection-status', async (_command, reply) => {
    reply(200, await github.status());
  });
  on('github-build-dispatch', async (command, reply) => {
    reply(200, await github.builds.dispatch(command.body));
  });
  on('github-build-observe', async (command, reply) => {
    reply(200, await github.builds.observe(command.body));
  });
  on(['github-starter-inspect', 'github-starter-publish'], async (command, reply) => {
    const result = command.action === 'github-starter-inspect'
      ? await github.inspectStarter(command.body) : await github.publishStarter(command.body);
    reply(result ? 200 : 409, result ?? null);
  });
  on([
    'github-repository-tags',
    'github-compose-source',
    'github-compose-files',
    'github-public-tag',
    'github-release-image',
    'registry-check-public-image',
    'registry-resolve-source-image',
    'registry-collect-source-image',
  ], async (command, reply) => {
    return imagePreparation(command, reply);
  });
  on('github-register', async (command, reply) => {
    reply(200, await github.register(command.body));
  });
  on('github-disconnect-target', async (_command, reply) => {
    const target = await github.disconnectTarget();
    reply(target ? 200 : 409, target ?? null);
  });
  on('github-disconnect', async (command, reply) => {
    reply(200, await github.disconnect(command.body));
  });
}
