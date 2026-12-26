import type { AgentRuntime } from '@platfolio/contracts';
import type { IntegrationState } from '../../../packages/contracts/src/integration-state.ts';
import { cordisIntegrationDriver, runtimeIntegrations, type IntegrationDriver } from '../../../packages/kernel/src/runtime-integrations.ts';
import type { codexAgentRuntime } from './runtime.ts';

const pkg = '@platfolio/codex';
const scope = { kind: 'workspace' } as const;
const capability = 'agent-runtime';

export function codexIntegration(store: IntegrationState, options: Parameters<typeof codexAgentRuntime>[0],
  onDisposalFailure: () => void) {
  const driver = cordisIntegrationDriver();
  const bind = (plugin: object) => {
    const { connectWorker } = plugin as { connectWorker?: typeof codexAgentRuntime };
    if (typeof connectWorker !== 'function') throw new Error('The Codex release did not provide its worker runtime');
    return connectWorker;
  };
  const accounts = new WeakMap<object, ReturnType<typeof codexAgentRuntime>>();
  const localDriver: IntegrationDriver = {
    available: driver.available,
    async start(input) {
      const mount = await driver.start(input);
      return { bindings: mount.bindings, async dispose() {
        try {
          const binding = mount.bindings[capability];
          if (binding) await accounts.get(binding)?.close();
        } finally {
          await mount.dispose();
        }
      } };
    },
  };
  const activation = runtimeIntegrations(store, { trusted: { 'support-worker': localDriver }, sandbox: {} }, onDisposalFailure);
  const withAccount = <T>(invoke: (codex: ReturnType<typeof codexAgentRuntime>) => Promise<T>) =>
    activation.use(scope, pkg, 'support-worker', capability, async binding => {
      let codex = accounts.get(binding);
      if (!codex) {
        codex = bind(binding)(options);
        accounts.set(binding, codex);
      }
      return invoke(codex);
    });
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
    async connected() { return await withAccount(codex => codex.connected()) ?? false; },
    async connect() {
      const flow = await withAccount(codex => codex.connect());
      if (!flow) throw new Error('Enable Codex for this workspace before connecting a worker account.');
      return flow;
    },
    async disconnect() {
      const completed = await withAccount(async codex => {
        if (typeof codex.disconnect !== 'function') throw new Error('Update the Codex integration to support account disconnection.');
        await codex.disconnect();
        return true;
      });
      if (!completed) throw new Error('The support worker account is unavailable');
    },
    runtime: {
      async run(instructions, tools, signal) {
        const ran = await withAccount(async codex => {
          await codex.runtime.run(instructions, tools, signal);
          return true;
        });
        if (!ran) throw new Error('No enabled Codex runtime is available for the support worker');
      },
    } satisfies AgentRuntime,
    close: activation.close,
  };
}
