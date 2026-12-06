import { registryBuildNamespace, type SpokeBuildImages } from '../packages/contracts/src/spoke-registry-key.ts';
import { artifactImages } from '../apps/control-plane/src/marketplace-artifacts.ts';
import { customerRegistryOrigin, verifyCustomerCopy, type Registry } from './customer-marketplace-retention.ts';

export async function verifyBuildImages(team: string, backend: Registry, gateway: URL, selection: SpokeBuildImages) {
  const origin = customerRegistryOrigin(backend.origin, true);
  const namespace = registryBuildNamespace(team, selection.app);
  const references = selection.artifacts.map(({ service, repository, digest }) => {
    if (repository !== namespace + '/' + service) throw new Error('Use the build repository assigned to this service');
    return origin.host + '/' + repository + ':sha-' + digest.slice(7) + '@' + digest;
  });
  const images = artifactImages(origin, namespace, references);
  const timeout = AbortSignal.timeout(120_000);
  const verified = [];
  for (const [index, image] of images.entries()) {
    timeout.throwIfAborted();
    const { service, mediaType } = selection.artifacts[index]!;
    const actualType = await verifyCustomerCopy(backend, image, timeout);
    if (mediaType && mediaType !== actualType) throw new Error('The reported image type does not match the registry');
    verified.push({ service, digest: image.digest, repository: gateway.host + '/' + image.repo, mediaType: actualType });
  }
  return { verifiedAt: new Date().toISOString(), artifacts: verified };
}
