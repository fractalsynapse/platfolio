import { paginateById } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import { inspectRailwayInstaller, type RailwayInstallationConfig } from '@platfolio/contracts/railway-installation';
export { presentSpoke, spokeDirectory } from './directory.ts';

type SpokePackage = components['schemas']['SpokePackage'];

export function spokePackage(config: RailwayInstallationConfig | undefined, build: { commit: string; version: string | null }): SpokePackage | undefined {
  if (!config) return;
  const images = inspectRailwayInstaller(config);
  if (!images?.length) return;
  const { revision, templateDigest } = config;
  const id = `spoke-${revision}-${templateDigest}`;
  return {
    id, version: (build.commit === revision && build.version) || `Build ${revision.slice(0, 12)}`,
    pin: { kind: 'release', releaseId: id, digest: 'sha256:' + templateDigest,
      recipeDigest: 'sha256:' + templateDigest, sourceCommit: revision, images },
  };
}

export function spokePackagePage(release: SpokePackage, query: Record<string, unknown>) {
  return paginateById([release], typeof query.limit === 'number' ? query.limit : 30,
    typeof query.cursor === 'string' ? query.cursor : undefined, ['spoke-packages', release.id]);
}
