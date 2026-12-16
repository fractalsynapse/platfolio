import {
  sandboxHealth, sandboxInvoke, sandboxOutcome, sandboxResume, sandboxStarted,
  type IntegrationRpcValue, type ScopedIntegrationBroker,
} from '../../contracts/src/integration-rpc.ts';
import type { IntegrationDriver } from './runtime-integrations.ts';

interface RunnerConfig { origin: string; token: string; request?: typeof fetch }
export function sandboxIntegrationDriver(config: RunnerConfig): IntegrationDriver {
  const origin = new URL(config.origin);
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.origin !== config.origin ||
      !/^[A-Za-z0-9_-]{40,256}$/.test(config.token)) throw new Error('Invalid sandbox runner configuration');
  const fetchRunner = config.request ?? fetch;
  async function request(method: string, path: string, body?: object) {
    const response = await fetchRunner(new URL(path, origin), {
      method, redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(18_000),
      headers: { Authorization: 'Bearer ' + config.token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error('The integration sandbox request failed');
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 256 * 1024) throw new Error('The sandbox response exceeded its limit');
        chunks.push(value);
      }
      return JSON.parse(Buffer.concat(chunks, size).toString('utf8')) as unknown;
    } finally {
      await reader.cancel().catch(() => undefined);
    }
  }
  return {
    async available() {
      return sandboxHealth.safeParse(await request('GET', '/v1/health').catch(() => null)).success;
    },
    async start({ artifact, capabilities, target, revision }) {
      const started = sandboxStarted.parse(await request('POST', '/v1/sessions', {
        package: revision.package, bundle: Buffer.from(artifact.bundle).toString('base64'),
        digest: artifact.evidence.bundleDigest, process: target.process, capabilities,
      }));
      const path = '/v1/sessions/' + started.sessionId;
      const dispose = async () => { await request('DELETE', path); };
      if (JSON.stringify(started.capabilities) !== JSON.stringify(capabilities)) {
        await dispose().catch(() => undefined);
        throw new Error('The sandbox did not prepare the selected capabilities');
      }
      const bindings = Object.fromEntries(capabilities.map(capability => [capability, {
        async invoke(method: string, input: IntegrationRpcValue, broker?: ScopedIntegrationBroker) {
          const declared = artifact.evidence.manifest.platfolioIntegration.capabilities.find(entry => entry.name === capability);
          let outcome = sandboxOutcome.parse(await request('POST', path + '/invoke', sandboxInvoke.parse({ capability, method, input })));
          for (let count = 0; count < 16 && outcome.kind === 'broker'; count++) {
            const pending = outcome;
            const permission = declared?.permissions.find(rule => rule.operation === pending.operation);
            const value = permission && broker ? await broker({
              integration: revision.package, capability, ...permission, input: pending.input,
            }).then(value => ({ kind: 'result' as const, value })).catch(() => ({ kind: 'failed' as const }))
              : { kind: 'failed' as const };
            outcome = sandboxOutcome.parse(await request('POST', path + '/resume', sandboxResume.parse({ brokerId: pending.brokerId, outcome: value })));
          }
          if (outcome.kind === 'broker') await dispose().catch(() => undefined);
          if (outcome.kind !== 'result') throw new Error('The sandbox did not complete the integration call');
          return outcome.value;
        },
      }]));
      return { bindings, dispose };
    },
  };
}
