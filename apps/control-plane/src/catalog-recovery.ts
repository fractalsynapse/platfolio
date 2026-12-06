import { createHash } from 'node:crypto';
import {
  RetainedCatalogReleaseSchema, type RetainedCatalogRelease, type Store,
} from '@platfolio/contracts';
import type { ExtensionDescriptor } from '@platfolio/kernel';
import { marketplaceBundleManifest } from '../../../packages/manifest/src/marketplace-bundle.ts';
import { artifactImages, artifactNamespace, readArtifactGraph, type ArtifactConfig } from './marketplace-artifacts.ts';

/** The maintainer-reviewed staging recovery record. Read only these files at the original release source. */
export const starterWebStagingRecovery = {
  repository: 'fractalsynapse/platfolio-starter-web',
  sourceCommit: '00822489301ffee80755c56ae2da3080b0bcd380',
  platformId: 'platform-ea78d94a71dbe44e2e',
  version: '0.1.1',
  service: 'web',
  imageDigest: 'sha256:26085697491a577d584ade1165569748add252782b1afe93188d7c15e2da3870',
  files: {
    'compose.yaml': '80871cbc1f1161b2b6570c8f257dc717907c1640232c516f65df8a6caca974cb',
    'environment.yaml': 'deb01aa6ea7958a4ede12229860b683e96b3f53473eb11e187a7c34f332a055f',
    'platfolio.marketplace.yaml': 'ffa76eb378c1bbe810471790c9494f8be30c207fd47df336d31e2c525ae69698',
  },
} as const;

async function readRecipeFile(path: keyof typeof starterWebStagingRecovery.files, request: typeof fetch) {
  const { repository, sourceCommit, files } = starterWebStagingRecovery;
  const url = `https://raw.githubusercontent.com/${repository}/${sourceCommit}/${path}`;
  const response = await request(url, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
  if (!response.ok || !response.body) throw new Error('The pinned publication recipe could not be read');
  const reader = response.body.getReader();
  const hash = createHash('sha256');
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 131072) throw new Error('The pinned publication recipe is too large');
      hash.update(value);
      chunks.push(Buffer.from(value));
    }
  } finally { await reader.cancel(); }
  if (hash.digest('hex') !== files[path]) throw new Error('The pinned publication recipe has changed');
  return Buffer.concat(chunks).toString('utf8');
}

export async function restoreStarterWebCatalog(store: Pick<Store, 'recoverMarketplaceCatalogRelease'>,
  publisherTeamId: string, artifacts: ArtifactConfig, request: typeof fetch = fetch) {
  const { sourceCommit, platformId, version, service, imageDigest } = starterWebStagingRecovery;
  const namespace = artifactNamespace(platformId, version);
  const reference = `${new URL(artifacts.origin).host}/${namespace}/${service}:release@${imageDigest}`;
  const [compose, inventory, configuration] = await Promise.all([
    readRecipeFile('compose.yaml', request),
    readRecipeFile('environment.yaml', request),
    readRecipeFile('platfolio.marketplace.yaml', request),
  ]);
  const platform: RetainedCatalogRelease['platform'] = {
    id: platformId, publisherTeamId, slug: 'starter-web-oidc', title: 'Starter Web with OIDC', variant: 'hosted-application',
  };
  const descriptor = {
    platformId, version, installer: 'compose-bundle@1', images: [reference],
    bundle: { compose, inventory, offer: 'free', deployment: { configuration, services: { [service]: reference } } },
  };
  const input = RetainedCatalogReleaseSchema.parse({
    platform, descriptor, sourceCommit, summary: 'An independently hosted web app with optional Shared Identity.',
  });
  marketplaceBundleManifest(input.descriptor.bundle!, input.descriptor.images, 'hosted-application', version);
  const [image] = artifactImages(artifacts, namespace, descriptor.images);
  await readArtifactGraph(artifacts.backend, image!, request);
  return store.recoverMarketplaceCatalogRelease(input);
}

/** Opt-in staging reconciliation. Storage can become ready after the hub process starts. */
export function stagingCatalogRecovery(role: string | undefined, artifacts: ArtifactConfig | undefined,
  env: NodeJS.ProcessEnv, request = fetch): ExtensionDescriptor[] {
  const spokeId = env.PLATFOLIO_STAGING_RECOVERY_SPOKE;
  if (!spokeId) return [];
  if (role !== 'hub' || env.PLATFOLIO_INSTALLATION_ID !== 'platfolio-hub' || env.PLATFOLIO_DB_SCHEMA !== 'platfolio_product' ||
    !artifacts?.r2 || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(spokeId)) {
    throw new Error('Catalog recovery requires the named publisher and the existing staging hub registry');
  }
  const target = { spokeId, artifacts };
  return [{
    id: 'staging-catalog-recovery',
    requires: ['store'],
    onBoot({ store }) {
      let closed = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let attempts = 0;
      async function reconcile() {
        if (closed) return;
        attempts++;
        try {
          const team = (await store.listTeams()).find(({ name }) => name === 'fractalsynapse');
          const connection = team && (await store.listMarketplaceInstallations(team.id)).some(({ installationId, state }) =>
            installationId === target.spokeId && state === 'connected');
          if (!team || !connection) {
            process.emitWarning('Starter Web catalog recovery requires the connected Fractal Synapse staging spoke');
            return;
          }
          const result = await restoreStarterWebCatalog(store, team.id, target.artifacts, request);
          if (result === 'created' || result === 'existing') {
            console.info('Starter Web OCI 0.1.1 catalog recovery verified');
          } else {
            process.emitWarning(`Starter Web catalog recovery refused: ${result}`);
          }
        } catch {
          if (closed) return;
          if (attempts >= 6) {
            process.emitWarning('Starter Web catalog recovery could not verify the retained recipe or registry');
          } else {
            timer = setTimeout(() => { void reconcile(); }, 15_000);
            timer.unref();
          }
        }
      }
      timer = setTimeout(() => { void reconcile(); }, 2_000);
      timer.unref();
      return () => { closed = true; clearTimeout(timer); };
    },
  }];
}
