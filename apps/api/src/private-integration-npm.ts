import { privateIntegrationNpmArtifact } from '../../../packages/contracts/src/private-integration-npm.ts';
import { inspectIntegrationTarball, IntegrationPackageInvalid, type IntegrationPackageIdentity } from '../../../packages/integration-marketplace/src/index.ts';
import type { CustomerLaunchConfig } from '../../control-plane/src/customer-launch.ts';

export function privateIntegrationNpmIntake(worker: CustomerLaunchConfig, request: typeof fetch) {
  return async (teamId: string, selection: IntegrationPackageIdentity) => {
    if (teamId !== worker.teamId) return;
    const reply = await request(new URL('/runtime-integrations/npm', worker.workerUrl), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000),
      headers: { Authorization: 'Bearer ' + worker.workerKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ teamId, ...selection }),
    });
    if (reply.status === 404) { await reply.body?.cancel(); return; }
    if (reply.status === 422) {
      await reply.body?.cancel();
      throw new IntegrationPackageInvalid('The private npm release failed format, integrity, or SDK validation');
    }
    if (!reply.ok || !reply.body) throw new Error('The spoke could not read this npm release');
    const reader = reply.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 23 * 1024 * 1024) throw new Error('Private npm response exceeds the size limit');
        chunks.push(value);
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }
    const { bytes, integrity } = privateIntegrationNpmArtifact.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    return inspectIntegrationTarball(selection, Buffer.from(bytes, 'base64'), integrity);
  };
}
