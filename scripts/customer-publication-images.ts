import { copyIntakeImage, type Registry } from '../apps/control-plane/src/artifact-transfer.ts';
import { artifactIntakeAuthorization } from '../apps/control-plane/src/artifact-intake-grant.ts';
import { approvedArtifactNamespace } from '../packages/contracts/src/marketplace-publication.ts';
import { registryBuildNamespace } from '../packages/contracts/src/spoke-registry-key.ts';
import type { components } from '../packages/api-contract/src/generated/product.d.ts';

export function customerPublicationImages(team: string, registry: Registry, artifactOrigin: string) {
  return async (ticket: components['schemas']['PublicationIntake'], projection: components['schemas']['ReleasePublicationProjection']) => {
    const transfer = ticket.transfer;
    if (!transfer || transfer.registry !== artifactOrigin || artifactOrigin === registry.origin ||
        !/^intake-[a-f0-9]{64}$/.test(ticket.id)) throw new Error('The publication transfer does not target the configured hub registry');
    const approved = projection.images?.filter(({ delivery }) => delivery === 'hub_registry') ?? [];
    const namespace = approvedArtifactNamespace(projection.listing.slug, projection.version, approved);
    const host = new URL(artifactOrigin).host;
    if (!approved.length || approved.some(({ service, repository }) => repository !== host + '/' + namespace + '/' + service)) {
      throw new Error('The approved images do not target the configured hub registry');
    }
    const intake = 'intake/' + ticket.id.slice(7);
    const source = registryBuildNamespace(team, projection.listing.slug);
    const images = approved.map(({ service, digest }) => ({ repo: intake + '/' + service, tag: digest, digest }));
    for (const [index, image] of images.entries()) {
      const from = { ...image, repo: source + '/' + approved[index]!.service };
      await copyIntakeImage(registry, { origin: artifactOrigin,
        authorization: artifactIntakeAuthorization(transfer, intake, images, image) }, from, image);
    }
  };
}
