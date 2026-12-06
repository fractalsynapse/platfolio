import { paginateById } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import { inspectRailwayInstaller, type RailwayInstallationConfig } from '@platfolio/contracts/railway-installation';
export { presentSpoke, spokeDirectory } from './directory.ts';

type SpokePackage = components['schemas']['SpokePackage'];

export function recordedSpokePin(id: string | undefined): SpokePackage['pin'] | undefined {
  if (!id) return;
  const match = /^spoke-([a-f0-9]{40})-([a-f0-9]{64})$/.exec(id);
  if (!match) return;
  const digest = 'sha256:' + match[2];
  return { kind: 'release', releaseId: id, digest, recipeDigest: digest, sourceCommit: match[1]! };
}

export function spokePackage(config: RailwayInstallationConfig | undefined, build: { commit: string; version: string | null }): SpokePackage | undefined {
  if (!config) return;
  const images = inspectRailwayInstaller(config);
  if (!images?.length) return;
  const { revision, templateDigest } = config;
  const id = `spoke-${revision}-${templateDigest}`;
  const pin = recordedSpokePin(id);
  if (!pin) return;
  return {
    id, version: (build.commit === revision && build.version) || `Build ${revision.slice(0, 12)}`,
    pin: { ...pin, images },
  };
}

export function spokePackagePage(release: SpokePackage, query: Record<string, unknown>) {
  return paginateById([release], typeof query.limit === 'number' ? query.limit : 30,
    typeof query.cursor === 'string' ? query.cursor : undefined, ['spoke-packages', release.id]);
}
