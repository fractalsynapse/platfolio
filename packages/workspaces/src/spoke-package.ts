import type { components } from '@platfolio/api-contract/product-types';
import { inspectRailwayInstaller, type RailwayInstallationConfig } from '@platfolio/contracts/railway-installation';
import { recordedSpokePin } from './spoke-pin.ts';

type SpokePackage = components['schemas']['SpokePackage'];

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
