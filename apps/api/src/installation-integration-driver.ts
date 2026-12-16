import {
  cloudflareReview, cloudflareWorkerBlocked, cloudflareWorkerVerified, type CloudflareReview, type CloudflareTarget,
} from '../../../packages/contracts/src/cloudflare-domain-integration.ts';
import {
  installationIntegrationCommand, installationIntegrationHandle, type InstallationIntegrationCommand,
} from '../../../packages/contracts/src/installation-integration.ts';
import type { CustomerLaunchConfig } from '../../control-plane/src/customer-launch.ts';
import type { IntegrationDriver } from '../../../packages/kernel/src/runtime-integrations.ts';

export interface CloudflareDnsBinding {
  preview(scope: CloudflareTarget): Promise<CloudflareReview | { blocker: string }>;
  apply(scope: CloudflareTarget, review: CloudflareReview, canonicalTarget: string, ownership: string[]): Promise<boolean>;
}

export function installationIntegrationDriver(worker: CustomerLaunchConfig, request: typeof fetch): IntegrationDriver {
  async function call(command: InstallationIntegrationCommand) {
    const response = await request(new URL('/runtime-integrations/installation', worker.workerUrl), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000),
      headers: { authorization: 'Bearer ' + worker.workerKey, 'content-type': 'application/json' },
      body: JSON.stringify(installationIntegrationCommand.parse(command)),
    });
    return { status: response.status, value: await response.json() as unknown };
  }
  return {
    async available(artifact) {
      if (!artifact?.evidence.manifest.name.startsWith('@platfolio/')) return false;
      return (await call({ action: 'status', teamId: worker.teamId }).catch(() => undefined))?.status === 200;
    },
    async start({ revision, artifact, capabilities }) {
      const { status, value } = await call({ action: 'prepare', teamId: worker.teamId,
        releaseId: revision.releaseId, manifest: artifact.evidence.manifest,
        bundle: Buffer.from(artifact.bundle).toString('base64'), digest: artifact.evidence.bundleDigest,
        ...(revision.scope.kind === 'platform' ? { platformId: revision.scope.platformId } : {}),
      });
      if (status !== 201) throw new Error('The installation worker did not verify the integration release');
      const { handle, capabilities: mounted } = installationIntegrationHandle.parse(value);
      const dispose = async () => { await call({ action: 'close', teamId: worker.teamId, handle }); };
      if (mounted.length !== capabilities.length || !capabilities.every(capability => mounted.includes(capability))) {
        await dispose();
        throw new Error('The installation worker mounted different integration bindings');
      }
      const bindings = Object.fromEntries(mounted.map(capability => [capability, { handle }]));
      if (artifact.evidence.manifest.name !== '@platfolio/cloudflare' || !mounted.includes('dns')) return { bindings, dispose };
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
      return { bindings: { ...bindings, dns }, dispose };
    },
  };
}
