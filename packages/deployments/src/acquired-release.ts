import { portablePublicationInstaller } from '../../contracts/src/marketplace-publication.ts';
import type { components } from '@platfolio/api-contract/product-types';
import type { SpokeAcquiredRelease } from '../../contracts/src/spoke-acquisition.ts';
import { enabledEnvironments, marketplaceBundleManifest } from '@platfolio/manifest';

export function acquiredDeployment(record: SpokeAcquiredRelease) {
  const { receipt: { pin, releaseId }, acquisition: { release, variant } } = record;
  if (pin.kind !== 'release' || !release.bundle || variant === 'starter-template') return;
  const publicUpstream = portablePublicationInstaller(release.installer);
  const { manifest, inventory, dependencies } = marketplaceBundleManifest(release.bundle, release.images, variant, release.version, publicUpstream);
  const definition: components['schemas']['AppDeploymentDefinition'] = {
    sourceKind: 'acquisition', definitionDigest: pin.recipeDigest, releaseId, listingId: release.platformId, issues: [],
    deploymentEnvironments: enabledEnvironments(manifest).filter((name) => name === 'production' || name === 'staging'),
    ...(dependencies.length ? { dependencies } : {}),
    services: Object.entries(manifest.spec.services).map(([name, service]) => ({
      name, source: 'release', containerPorts: service.port ? [service.port] : [],
      volumes: manifest.spec.resources?.volumes.filter((volume) => volume.service === name).map(({ name: volume }) => volume) ?? [],
      inputs: [...new Set([...Object.keys(service.env), ...(publicUpstream ? inventory.filter((entry) => !entry.service || entry.service === name).map((entry) => entry.name) : []),
        ...dependencies.flatMap(({ inputs }) => inputs.filter(entry => entry.service === name).map(({ input }) => input)),
        ...service.secrets.map(({ name: secret }) => secret),
        ...service.references.map(({ variable }) => variable)])],
    })),
  };
  const artifacts = pin.images?.map(({ service, digest, repository, mediaType }) =>
    ({ service, digest, ...(repository ? { repository } : {}), ...(mediaType ? { mediaType } : {}) }));
  const source: components['schemas']['Pin'] = { kind: pin.kind, digest: pin.digest, releaseId, recipeDigest: pin.recipeDigest,
    ...(artifacts ? { images: artifacts } : {}) };
  return { definition, source, manifest, inventory, kind: variant === 'shared-service' ? 'shared_service' as const : 'hosted_application' as const };
}
