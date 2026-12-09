import type { HostingTarget } from '@platfolio/contracts';
import type { ReviewedRedeployResult } from '../../../packages/contracts/src/customer-hosting-commands.ts';
import { buildImageName } from '../../../packages/contracts/src/spoke-registry-key.ts';
import type { RegistryCredential, ReleaseSources } from './private-railway-execution.ts';

type ReviewedImage = { service: string; image: string };

export async function authorizeReviewedImages(sources: ReleaseSources, target: HostingTarget, pins: readonly ReviewedImage[],
  credentials: Map<string, RegistryCredential>, checkOnly?: boolean): Promise<Extract<ReviewedRedeployResult, 'ready' | 'stale' | 'registry'>> {
  try {
    if (!target.artifact && sources.upstream) {
      const upstream = await sources.upstream.forImages(pins.map(({ image }) => image));
      for (const [image, credential] of upstream) credentials.set(image, credential);
    }
    if (target.build) {
      const built = new Map(target.build.images.map((image) => [image.service, buildImageName(image) + '@' + image.digest]));
      if (!sources.built || pins.some(({ service, image }) => built.has(service) && built.get(service) !== image)) return 'stale';
      if (checkOnly) {
        if (!sources.verifyBuild) return 'registry';
        await sources.verifyBuild(target);
      } else {
        const credential = await sources.built(target);
        for (const { service, image } of pins) if (built.get(service) === image) credentials.set(image, credential);
      }
    }
    if (target.artifact) {
      const artifact = target.artifact;
      const published = pins.filter(({ image }) => artifact.images.includes(image));
      const local = pins.filter(({ image }) => !artifact.images.includes(image));
      if (local.length) {
        const retained = await sources.retained(artifact, true);
        if (!retained) return 'registry';
        const available = new Set(retained.images.values());
        if (local.some(({ image }) => !available.has(image))) return 'stale';
        if (!checkOnly) {
          const credential = await retained.credential();
          for (const { image } of local) credentials.set(image, credential);
        }
      }
      if (published.length) {
        const credential = await sources.published(artifact, true);
        for (const { image } of published) credentials.set(image, credential);
      }
    }
    return 'ready';
  } catch { return 'registry'; }
}
