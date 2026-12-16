import type { customerLaunch } from '@platfolio/control-plane';
import type { SourceBuildWorker } from '@platfolio/deployments/builds';
import { GithubBuildResultSchema } from '../../../packages/contracts/src/github-build.ts';
import { SpokeVerifiedBuildSchema } from '../../../packages/contracts/src/spoke-registry-key.ts';

export function spokeImagePreparationWorker(worker: Pick<ReturnType<typeof customerLaunch>, 'call'>,
  readCompose: SourceBuildWorker['readCompose'], beginWorkflow?: SourceBuildWorker['beginWorkflow']): SourceBuildWorker {
  return {
    readCompose,
    ...(beginWorkflow ? { beginWorkflow } : {}),
    async dispatch(input) {
      const response = await worker.call('github-build-dispatch', input);
      if (response.ok) return GithubBuildResultSchema.safeParse(response.body).data;
    },
    async observe(input) {
      const response = await worker.call('github-build-observe', input);
      if (response.ok) return GithubBuildResultSchema.safeParse(response.body).data;
    },
    async verify(input) {
      const response = await worker.call('registry-verify-build', input);
      if (response.ok) return SpokeVerifiedBuildSchema.safeParse(response.body).data;
    },
    async releaseImage(input, appId) {
      const response = await worker.call('github-release-image', input, appId);
      const value = response.ok ? response.body as { service?: unknown; image?: unknown } | undefined : undefined;
      if (value?.service === input.service && typeof value.image === 'string') return value.image;
    },
    async resolveImage(image, appId) {
      const response = await worker.call('registry-resolve-source-image', { image }, appId);
      const value = response.ok ? response.body as { image?: unknown } | undefined : undefined;
      if (typeof value?.image === 'string') return value.image;
    },
    async collectImage(input, appId) {
      const response = await worker.call('registry-collect-source-image', input, appId);
      const body = response.ok ? response.body as { artifact?: unknown; verifiedAt?: unknown; upstream?: unknown } | undefined : undefined;
      const parsed = SpokeVerifiedBuildSchema.safeParse(body && { verifiedAt: body.verifiedAt, artifacts: [body.artifact] });
      if (parsed.success && typeof body?.upstream === 'string') return { artifact: parsed.data.artifacts[0]!,
        verifiedAt: parsed.data.verifiedAt, upstream: body.upstream };
    },
  };
}
