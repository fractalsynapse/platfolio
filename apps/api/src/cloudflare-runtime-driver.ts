import {
  cloudflareReview, cloudflareWorkerCommand, cloudflareWorkerHandle, cloudflareWorkerBlocked, cloudflareWorkerVerified, type CloudflareReview, type CloudflareTarget, type CloudflareWorkerCommand,
} from '../../../packages/contracts/src/cloudflare-domain-integration.ts';
import type { CustomerLaunchConfig } from '../../control-plane/src/customer-launch.ts';
import type { IntegrationDriver } from '../../../packages/kernel/src/runtime-integrations.ts';

export interface CloudflareDnsBinding {
  preview(scope: CloudflareTarget): Promise<CloudflareReview | { blocker: string }>;
  apply(scope: CloudflareTarget, review: CloudflareReview, canonicalTarget: string, ownership: string[]): Promise<boolean>;
}

export function cloudflareRuntimeDriver(worker: CustomerLaunchConfig, request: typeof fetch): IntegrationDriver {
  async function call(command: CloudflareWorkerCommand) {
    const response = await request(new URL('/runtime-integrations/cloudflare', worker.workerUrl), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000),
      headers: { authorization: 'Bearer ' + worker.workerKey, 'content-type': 'application/json' },
      body: JSON.stringify(cloudflareWorkerCommand.parse(command)),
    });
    return { status: response.status, value: await response.json() as unknown };
  }
  return {
    async available(artifact) {
      if (artifact?.evidence.manifest.name !== '@platfolio/cloudflare') return false;
      return (await call({ action: 'status', teamId: worker.teamId }).catch(() => undefined))?.status === 200;
    },
    async start({ revision, artifact }) {
      const { status, value } = await call({ action: 'prepare', teamId: worker.teamId,
        releaseId: revision.releaseId, manifest: artifact.evidence.manifest,
        bundle: Buffer.from(artifact.bundle).toString('base64'), digest: artifact.evidence.bundleDigest,
      });
      if (status !== 201) throw new Error('The installation worker did not verify the Cloudflare release');
      const { handle } = cloudflareWorkerHandle.parse(value);
      const dns: CloudflareDnsBinding = {
        async preview(scope) {
          const result = await call({ action: 'preview', handle, scope });
          if (result.status === 200) return cloudflareReview.parse(result.value);
          return cloudflareWorkerBlocked.safeParse(result.value).data ??
            { blocker: 'The installation worker could not verify the scoped Cloudflare zone.' };
        },
        async apply(scope, review, canonicalTarget, ownership) {
          const result = await call({ action: 'apply', handle, scope, review, canonicalTarget, ownership });
          return result.status === 200 && cloudflareWorkerVerified.safeParse(result.value).success;
        },
      };
      return { bindings: { dns }, async dispose() { await call({ action: 'close', teamId: worker.teamId, handle }); } };
    },
  };
}
