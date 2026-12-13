import type { components } from '@platfolio/api-contract/product-types';
import { installRecipeDigest } from '@platfolio/manifest';
import { marketplacePlatformDescriptorDigest, releasedServiceImages, retainedRecipeDigest } from '../../contracts/src/marketplace-release.ts';
import { portablePublicationInstaller } from '../../contracts/src/marketplace-publication.ts';
import type { SpokeAcquiredRelease } from '../../contracts/src/spoke-acquisition.ts';
import { hasInlineRecipeCredentials } from '../../manifest/src/marketplace-bundle.ts';
import { acquiredDeployment } from './acquired-release.ts';

type Recipe = components['schemas']['AppReleaseRecipe'];

export function exactAcquiredRecipe(record: SpokeAcquiredRelease): Recipe | undefined {
  const { receipt: { pin, releaseId }, acquisition: { release } } = record;
  const bundle = release.bundle;
  if (!bundle || pin.kind !== 'release' || pin.releaseId !== releaseId) return;
  const { descriptorDigest, ...descriptor } = release;
  if (pin.digest !== 'sha256:' + descriptorDigest || marketplacePlatformDescriptorDigest(descriptor) !== descriptorDigest) return;
  const recipe = acquiredDeployment(record);
  if (!recipe || hasInlineRecipeCredentials(bundle.compose)) return;
  const portable = portablePublicationInstaller(release.installer);
  const inventory = recipe.inventory.flatMap((entry) => {
    if (!entry.service || (entry.kind !== 'value' && entry.kind !== 'secret')) return [];
    return [{ service: entry.service, name: entry.name, kind: entry.kind === 'secret' ? 'secret' as const : 'variable' as const,
      required: entry.kind === 'value' || entry.required }];
  });
  const digest = portable ? installRecipeDigest(bundle.compose, inventory) : retainedRecipeDigest(bundle);
  if (digest !== pin.recipeDigest) return;
  const images = bundle.deployment
    ? releasedServiceImages(bundle).map(([service, reference]) => ({ service, reference }))
    : release.images.map((reference) => ({ reference }));
  return { definitionDigest: digest, releaseId, version: release.version, compose: bundle.compose,
    inventory: bundle.inventory, ...(bundle.deployment ? { configuration: bundle.deployment.configuration } : {}), images };
}
