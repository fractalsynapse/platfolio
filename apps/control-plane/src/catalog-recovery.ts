import {
  RetainedCatalogReleaseSchema, type RetainedCatalogRelease, type Store,
} from '@platfolio/contracts';
import type { ExtensionDescriptor } from '@platfolio/kernel';
import { parseComposeDeploymentConfiguration } from '@platfolio/manifest';
import { stringify } from 'yaml';
import { marketplaceBundleManifest } from '../../../packages/manifest/src/marketplace-bundle.ts';
import { artifactImages, artifactNamespace, readArtifactGraph, type ArtifactConfig } from '@platfolio/deployments/artifacts/marketplace-artifacts';
import { readCatalogRecipe } from './catalog-recipe-source.ts';
import { stageSharedIdentityCatalog } from './staging-shared-identity-catalog.ts';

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

/** Exact 3D rehearsal builds and the data declarations added by their publishing workflow. */
export const starterWebStagingRecoveryProbes = [
  {
    ...starterWebStagingRecovery,
    sourceCommit: 'd627037c2c09cfa3893c5a2bfd632a80678bfb66',
    version: '0.1.4',
    imageDigest: 'sha256:4c02cd36fa9eb81fce6a25ac415bcad846f2f02446bdfe73c069f24fb9c6f80f',
    dataRecovery: 'schema: starter-web-1, service: web, path: /api/recovery-probe',
  },
  {
    ...starterWebStagingRecovery,
    sourceCommit: 'd627037c2c09cfa3893c5a2bfd632a80678bfb66',
    version: '0.1.5',
    imageDigest: 'sha256:b40cfe5cffef81c8e694ed2978a3520096549c3d0f8861b84717db6e2ccc403e',
    dataRecovery: 'schema: starter-web-2, previousSchema: starter-web-1, service: web, path: /api/recovery-probe',
  },
] as const;

type RecoveryFixture = typeof starterWebStagingRecovery | typeof starterWebStagingRecoveryProbes[number];

export function starterWebRecoveryConfiguration(original: string, fixture: RecoveryFixture) {
  if (!('dataRecovery' in fixture)) return original;
  // Reproduce the archived workflow's probe declaration and the publisher's version overlay.
  const augmented = original.replace(/^platform:$/m, 'platform:\n  dataRecovery: { ' + fixture.dataRecovery + ' }');
  if (augmented === original) throw new Error('The archived recipe has no platform declaration');
  const configured = parseComposeDeploymentConfiguration(augmented);
  const metadata = configured.platform.metadata;
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    throw new Error('The archived recipe has no platform metadata');
  }
  return stringify({ ...configured, platform: { ...configured.platform, metadata: { ...metadata, version: fixture.version } } });
}

export async function readStarterWebRecoveryRecipe(publisherTeamId: string, artifacts: Pick<ArtifactConfig, 'origin'>, request: typeof fetch,
  fixture: RecoveryFixture) {
  const { repository, sourceCommit, platformId, version, service, imageDigest, files } = fixture;
  const namespace = artifactNamespace(platformId, version);
  const reference = `${new URL(artifacts.origin).host}/${namespace}/${service}:release@${imageDigest}`;
  const read = (path: keyof typeof files) => readCatalogRecipe(repository, sourceCommit, path, files[path], request);
  const [compose, inventory, originalConfiguration] = await Promise.all([
    read('compose.yaml'), read('environment.yaml'), read('platfolio.marketplace.yaml'),
  ]);
  const configuration = starterWebRecoveryConfiguration(originalConfiguration, fixture);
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
  const { manifest } = marketplaceBundleManifest(input.descriptor.bundle!, input.descriptor.images, 'hosted-application', version);
  if ('dataRecovery' in fixture && !manifest.spec.dataRecovery) throw new Error('The archived recipe is missing its data verification probe');
  return input;
}

async function prepareStarterWebCatalog(publisherTeamId: string, artifacts: ArtifactConfig, request: typeof fetch, fixture: RecoveryFixture) {
  const input = await readStarterWebRecoveryRecipe(publisherTeamId, artifacts, request, fixture);
  const [image] = artifactImages(artifacts, artifactNamespace(fixture.platformId, fixture.version), input.descriptor.images);
  await readArtifactGraph(artifacts.backend, image!, request);
  return input;
}

export async function restoreStarterWebCatalog(store: Pick<Store, 'recoverMarketplaceCatalogRelease'>,
  publisherTeamId: string, artifacts: ArtifactConfig, request: typeof fetch = fetch) {
  return store.recoverMarketplaceCatalogRelease(await prepareStarterWebCatalog(publisherTeamId, artifacts, request, starterWebStagingRecovery));
}

/** Opt-in staging reconciliation. Storage can become ready after the hub process starts. */
export function stagingCatalogRecovery(publishesCatalog: boolean | undefined, artifacts: ArtifactConfig | undefined,
  env: NodeJS.ProcessEnv, request = fetch): ExtensionDescriptor[] {
  const spokeId = env.PLATFOLIO_STAGING_RECOVERY_SPOKE;
  const sharedIdentity = env.PLATFOLIO_STAGING_SHARED_IDENTITY === 'on';
  if (sharedIdentity && !spokeId) throw new Error('Shared Identity publication requires the approved staging spoke');
  if (!spokeId) return [];
  if (!publishesCatalog || env.PLATFOLIO_INSTALLATION_ID !== 'platfolio-hub' || env.PLATFOLIO_DB_SCHEMA !== 'platfolio_product' ||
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
            const probes = await Promise.all(starterWebStagingRecoveryProbes.map((fixture) =>
              prepareStarterWebCatalog(team.id, target.artifacts, request, fixture)));
            for (const input of probes) {
              const result = await store.recoverMarketplaceCatalogRelease(input);
              if (result !== 'created' && result !== 'existing') throw new Error('The recovery probe package could not be staged');
            }
            console.info('Starter Web OCI recovery probe releases verified');
            if (sharedIdentity) {
              const identity = await stageSharedIdentityCatalog(store, team.id, target.artifacts, request);
              if (identity !== 'created' && identity !== 'existing') throw new Error('The unlisted Shared Identity package could not be staged');
              console.info('Unlisted Shared Identity 0.1.1 catalog package verified');
            }
          } else {
            process.emitWarning(`Starter Web catalog recovery refused: ${result}`);
          }
        } catch {
          if (closed) return;
          if (attempts >= 6) {
            process.emitWarning('Staging catalog recovery could not verify an approved recipe or registry image');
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
