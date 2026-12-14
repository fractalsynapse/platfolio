import { buildImageName, registryBuildNamespace, type SpokeBuildImages } from '../../../contracts/src/spoke-registry-key.ts';
import { artifactImages } from '../artifacts/marketplace-artifacts.ts';
import { customerRegistryOrigin, verifyCustomerCopy, type Registry } from '../artifacts/customer-marketplace-retention.ts';
import type { HostingTarget } from '../../../contracts/src/customer-hosting-commands.ts';
import type { customerRegistryKeys } from '../artifacts/customer-registry-keys.ts';

export async function verifyBuildImages(team: string, backend: Registry, gateway: URL, selection: SpokeBuildImages) {
  const origin = customerRegistryOrigin(backend.origin, true);
  const namespace = registryBuildNamespace(team, selection.app);
  const references = selection.artifacts.map(({ service, repository, digest }) => {
    if (repository !== namespace + '/' + service) throw new Error('Use the build repository assigned to this service');
    return origin.host + '/' + buildImageName({ repository, digest }) + '@' + digest;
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

export async function buildDeploymentImages(team: string, backend: Registry, gateway: URL, target: HostingTarget) {
  if (target.teamId !== team || !target.build) throw new Error('The build target must be in this private workspace');
  const namespace = registryBuildNamespace(team, target.name);
  const prefix = gateway.host + '/';
  const artifacts = target.build.images.map((artifact) => {
    if (!artifact.repository.startsWith(prefix)) throw new Error('Use the private workspace registry');
    return { ...artifact, repository: artifact.repository.slice(prefix.length) };
  });
  await verifyBuildImages(team, backend, gateway, { app: target.name, artifacts });
  const images = artifactImages(gateway, namespace, target.build.images.map((image) => buildImageName(image) + '@' + image.digest));
  return { namespace, images };
}

export function customerBuildDeployments(team: string, backend: Registry | undefined, gateway: URL | undefined,
  keys: Pick<ReturnType<typeof customerRegistryKeys>, 'buildDeployment'> | undefined) {
  async function verify(target: HostingTarget) {
    if (!backend || !gateway || !target.build) throw new Error('The private build registry is unavailable');
    return buildDeploymentImages(team, backend, gateway, target);
  }
  return {
    async built(target: HostingTarget) {
      if (!keys || !target.build) throw new Error('The private build registry is unavailable');
      const { namespace, images } = await verify(target);
      return keys.buildDeployment(target.build.id, namespace, images);
    },
    async verifyBuild(target: HostingTarget) { await verify(target); },
  };
}
