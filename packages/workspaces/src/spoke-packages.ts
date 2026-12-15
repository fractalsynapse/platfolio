import { paginateById } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import type { InstallationRecipePin } from '../../contracts/src/installation-provider.ts';
import { inspectRailwayInstaller } from '../../contracts/src/railway-installation.ts';
import { customerInstallationNames } from '../../contracts/src/customer-installation-services.ts';
import type { SpokePackageAdmission } from '../../contracts/src/spoke-package-catalog.ts';
import { spokePackage } from './spoke-package.ts';
import { recordedSpokePin } from './spoke-pin.ts';

type Package = components['schemas']['SpokePackage'];
type Scope = { teamId: string; personId: string };

export function admittedSpokePackage(admission: SpokePackageAdmission) {
  const { artifact, artifactDigest, displayName } = admission;
  const { sourceCommit, releaseTag, recipeDigest, profileDigest, plugins, installer } = artifact;
  const templateDigest = recipeDigest.slice('sha256:'.length);
  const images = inspectRailwayInstaller({ installer, revision: sourceCommit, templateDigest, clientId: '', callback: '', templateCode: '' });
  if (!images?.length) throw new Error('The attested installer is not a private Platfolio recipe');
  const names = customerInstallationNames('staging');
  const service = Object.values(installer.services).find(({ name }) => name === names.api);
  const variables = service?.variables as Record<string, { defaultValue?: string }> | undefined;
  if (variables?.PLATFOLIO_RELEASE_TAG?.defaultValue !== releaseTag ||
      variables.PLATFOLIO_DEPLOY_PROFILE?.defaultValue !== 'spoke') {
    throw new Error('The attested API recipe must place the exact tagged spoke build');
  }
  const id = 'spoke-custom-' + artifactDigest.slice('sha256:'.length);
  const recipe: InstallationRecipePin = { revision: sourceCommit, templateDigest, images, installer,
    profileDigest, releaseTag };
  const release: Package = {
    id, displayName, version: releaseTag,
    pin: { kind: 'release', digest: artifactDigest, releaseId: id, sourceCommit, sourceTag: releaseTag, recipeDigest, images },
    buildEvidence: { digest: artifactDigest, releaseId: id, releaseTag, sourceCommit, profileDigest, recipeDigest, images, plugins },
  };
  return { release, recipe };
}

export function workspacePackages(store: Pick<Store, 'getTeamMember' | 'spokePackages'>,
  ...firstParty: Parameters<typeof spokePackage>) {
  const standard = spokePackage(...firstParty);
  const mayRead = async (scope: Scope) => (await store.getTeamMember(scope.teamId, scope.personId)).ok;
  async function get(scope: Scope | undefined, id: string, includeWithdrawn = false): Promise<{ release: Package; recipe?: InstallationRecipePin } | undefined> {
    if (scope && !await mayRead(scope)) return;
    if (standard?.id === id) return { release: standard };
    const grant = scope && await store.spokePackages.read(scope.teamId, id, includeWithdrawn);
    if (grant) return admittedSpokePackage(grant);
  }
  return {
    standard,
    async list(scope: Scope | undefined, query: Record<string, unknown>) {
      if (scope && !await mayRead(scope)) return;
      const grants = scope ? await store.spokePackages.list(scope.teamId) : [];
      const releases = [...(standard ? [standard] : []), ...grants.map((grant) => admittedSpokePackage(grant).release)];
      return paginateById(releases, typeof query.limit === 'number' ? query.limit : 30,
        typeof query.cursor === 'string' ? query.cursor : undefined, ['spoke-packages', scope?.teamId ?? null]);
    },
    get,
    async installedPin(scope: Scope, id: string | undefined) {
      // Withdrawal closes new selections. Maintenance still needs the installed attestation.
      return id?.startsWith('spoke-custom-') ? (await get(scope, id, true))?.release.pin : recordedSpokePin(id);
    },
  };
}
