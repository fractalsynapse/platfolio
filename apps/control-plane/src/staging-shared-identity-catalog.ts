import { parse, stringify } from 'yaml';
import { RetainedCatalogReleaseSchema, type Store } from '@platfolio/contracts';
import { SHARED_IDENTITY_RELEASE } from '@platfolio/manifest';
import { marketplaceBundleManifest } from '../../../packages/manifest/src/marketplace-bundle.ts';
import { copyImage } from '@platfolio/deployments/artifacts/artifact-transfer';
import { readCatalogRecipe } from './catalog-recipe-source.ts';
import { artifactImages, artifactNamespace, issueArtifactGrant, readArtifactGraph, registryAuthorization, type ArtifactConfig } from '@platfolio/deployments/artifacts/marketplace-artifacts';

const repository = 'fractalsynapse/platfolio-shared-identity';
const { version, revision: sourceCommit, image } = SHARED_IDENTITY_RELEASE;
const imageDigest = image.split('@')[1]!;
const sourceRegistry = 'https://registry-1.docker.io';
const sourceRepo = 'keycloak/keycloak';
const blobPath = /^\/v2\/keycloak\/keycloak\/blobs\/sha256:[a-f0-9]{64}$/;
const tokenUrl = 'https://auth.docker.io/token?service=registry.docker.io&scope=repository%3Akeycloak%2Fkeycloak%3Apull';
const service = 'keycloak';
const files = {
  'compose.yaml': '6e33e9d6df49a0b77d5559424846cf340d1def1d478f2a864b8ec566f4b23457',
  'environment.yaml': '9468d1028cae02c7cac8931e358a7009e7d423ff51742488da63b0341c6fdae1',
} as const;
export const sharedIdentityStagingListing = { id: 'platform-shared-identity-staging', version, service, imageDigest } as const;

async function dockerRead(request: typeof fetch, target: Parameters<typeof fetch>[0], init?: RequestInit) {
  const url = new URL(String(target));
  if (url.origin !== sourceRegistry || !url.pathname.startsWith(`/v2/${sourceRepo}/`) || url.username || url.password) {
    throw new Error('Use the reviewed public registry and image repository');
  }
  const method = init?.method ?? 'GET';
  if (method !== 'HEAD' && method !== 'GET') throw new Error('The public image source is read-only');
  const response = await request(url, { ...init, redirect: 'manual' });
  if (response.status !== 307) return response;
  await response.body?.cancel();
  const redirect = URL.parse(response.headers.get('location') ?? '');
  if (!blobPath.test(url.pathname) || redirect?.origin !== 'https://production.cloudfront.docker.com' ||
      redirect.username || redirect.password || redirect.hash) throw new Error('Unexpected public image download destination');
  return request(redirect, { method, redirect: 'error', signal: init?.signal ?? null });
}

export async function readStagingSharedIdentityRecipe(publisherTeamId: string, artifacts: Pick<ArtifactConfig, 'origin'>, request = fetch) {
  const id = sharedIdentityStagingListing.id;
  const reference = `${new URL(artifacts.origin).host}/${artifactNamespace(id, version)}/${service}:release@${imageDigest}`;
  const filesAtPin = await Promise.all(Object.entries(files).map(([path, hash]) => readCatalogRecipe(repository, sourceCommit, path, hash, request)));
  const [compose, inventory] = filesAtPin as [string, string];
  const source = parse(compose);
  const keycloak = source.services.keycloak;
  const test = keycloak.healthcheck.test as string[];
  const health = 'http://127.0.0.1:8080/realms/master/protocol/openid-connect/certs';
  // Keep the image's Bash probe intact and make its HTTP path available to the hosting plan.
  const configuration = stringify({
    platform: { ...source['x-platfolio'], requires: { platfolio: '>=0.1.0 <1' } },
    services: { keycloak: { hosting: keycloak['x-platfolio'], compose: {
      environment: { ...keycloak.environment, JAVA_OPTS_KC_HEAP: '-Xms128m -Xmx768m' },
      deploy: { resources: { limits: { memory: '1536m' } } },
      healthcheck: { ...keycloak.healthcheck, test: [...test.slice(0, -1), test.at(-1) + ' # ' + health] },
    } } },
  });
  const descriptor = { platformId: id, version, installer: 'compose-bundle@1', images: [reference],
    bundle: { compose, inventory, offer: 'free', deployment: { configuration, services: { [service]: reference } } } };
  const release = RetainedCatalogReleaseSchema.parse({ platform: { id, publisherTeamId, slug: 'shared-identity',
    title: 'Shared Identity', variant: 'shared-service' }, descriptor, visibility: 'unlisted',
    sourceCommit, summary: 'Keycloak for verifying cross-workspace application sign-in in staging.' });
  marketplaceBundleManifest(release.descriptor.bundle!, release.descriptor.images, 'shared-service', version);
  return release;
}

export async function stageSharedIdentityCatalog(store: Pick<Store, 'recoverMarketplaceCatalogRelease'>, teamId: string,
  artifacts: ArtifactConfig, request = fetch) {
  const release = await readStagingSharedIdentityRecipe(teamId, artifacts, request);
  const namespace = artifactNamespace(release.platform.id, version);
  const [target] = artifactImages(artifacts, namespace, release.descriptor.images);
  if (!target) throw new Error('The reviewed Shared Identity image is missing');
  if (!await readArtifactGraph(artifacts.backend, target, request).then(() => true, () => false)) {
    const tokenReply = await request(tokenUrl, { redirect: 'error', signal: AbortSignal.timeout(8_000) });
    if (!tokenReply.ok) throw new Error('The public registry did not grant read access');
    const { token } = await tokenReply.json() as { token?: string };
    if (!token || !/^[A-Za-z0-9_.-]{20,8192}$/.test(token)) throw new Error('The public registry returned an invalid read credential');
    const grant = issueArtifactGrant(artifacts, namespace);
    await copyImage({ origin: sourceRegistry, authorization: 'Bearer ' + token },
      { origin: artifacts.origin, authorization: registryAuthorization(grant) },
      { repo: sourceRepo, tag: 'unused', digest: imageDigest }, target, (url, init) => dockerRead(request, url, init));
    await readArtifactGraph(artifacts.backend, target, request);
  }
  return store.recoverMarketplaceCatalogRelease(release);
}
