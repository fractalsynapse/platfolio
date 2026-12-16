import { codexAgentRuntime } from '../../../apps/support-worker/src/runtime.ts';
import { defineRuntimeIntegration } from '../../../packages/plugin-sdk/src/index.ts';

export default defineRuntimeIntegration(() => ({ 'agent-runtime': { connectWorker: codexAgentRuntime } }));
