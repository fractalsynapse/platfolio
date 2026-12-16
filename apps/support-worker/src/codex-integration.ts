import type { AgentRuntime } from '@platfolio/contracts';
import type { IntegrationState } from '../../../packages/contracts/src/integration-state.ts';
import { cordisIntegrationDriver, runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import type { codexAgentRuntime } from './runtime.ts';

const pkg = '@platfolio/codex';
const scope = { kind: 'workspace' } as const;
const capability = 'agent-runtime';

export function codexIntegration(store: IntegrationState, options: Parameters<typeof codexAgentRuntime>[0],
  retained: AgentRuntime, onDisposalFailure: () => void) {
  const driver = cordisIntegrationDriver();
  const activation = runtimeIntegrations(store, { trusted: { 'support-worker': driver }, sandbox: {} }, onDisposalFailure);
  const bind = (plugin: object) => {
    const { connectWorker } = plugin as { connectWorker?: typeof codexAgentRuntime };
    if (typeof connectWorker !== 'function') throw new Error('The Codex release did not provide its worker runtime');
    return connectWorker;
  };
  return {
    async prepare(releaseId: string) {
      const [publication, artifact] = await Promise.all([store.publication(releaseId), store.artifact(releaseId)]);
      if (publication?.placement !== 'hub_and_spokes' || artifact?.evidence.manifest.name !== pkg ||
          !artifact.evidence.manifest.platfolioIntegration.capabilities.some(entry => entry.name === capability &&
            entry.targets.some(({ role, process }) => role === 'spoke' && process === 'support-worker'))) return false;
      const prepared = await driver.start({ artifact, target: { role: 'spoke', process: 'support-worker' }, capabilities: [capability],
        revision: { scope, package: pkg, changeId: releaseId, releaseId, revision: 1, installationRole: 'spoke' } });
      try {
        const contribution = prepared.bindings[capability];
        if (!contribution) return false;
        bind(contribution);
        return true;
      } finally {
        await prepared.dispose();
      }
    },
    runtime: {
      async run(instructions, tools, signal) {
        if (!await store.current(scope, pkg)) return await retained.run(instructions, tools, signal);
        const ran = await activation.use(scope, pkg, 'support-worker', capability, async binding => {
          const codex = bind(binding)(options);
          try {
            await codex.runtime.run(instructions, tools, signal);
            return true;
          } finally {
            await codex.close();
          }
        });
        if (!ran) throw new Error('No enabled Codex runtime is available for the support worker');
      },
    } satisfies AgentRuntime,
    close: activation.close,
  };
}
