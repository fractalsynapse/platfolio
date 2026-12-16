import type { SupportWorkerConnection } from '../../control-plane/src/support-worker-client.ts';
import type { IntegrationDriver } from '../../../packages/kernel/src/runtime-integrations.ts';

export function codexRuntimeDriver(worker: SupportWorkerConnection, request: typeof fetch): IntegrationDriver {
  async function ready(releaseId?: string) {
    const response = await request(new URL('/runtime-integration/codex', worker.origin), {
      method: releaseId ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: { Authorization: 'Bearer ' + worker.credential, ...(releaseId ? { 'Content-Type': 'application/json' } : {}) },
      ...(releaseId ? { body: JSON.stringify({ releaseId }) } : {}),
    });
    if (!response.ok) { await response.body?.cancel(); return false; }
    const body = await response.json() as { ready?: unknown } | null;
    return body?.ready === true;
  }
  return {
    async available(artifact) { return artifact?.evidence.manifest.name === '@platfolio/codex' && await ready(); },
    async start({ revision }) {
      if (revision.package !== '@platfolio/codex' || !await ready(revision.releaseId)) {
        throw new Error('The support worker could not prepare the exact Codex release');
      }
      return { bindings: {}, async dispose() { /* The support worker owns the run lifecycle. */ } };
    },
  };
}
