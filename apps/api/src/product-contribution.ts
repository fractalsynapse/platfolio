import { approvedProductContribution, type ProductContract } from '@platfolio/api-contract/product';
import type { RuntimeIntegrationManifest } from '../../../packages/contracts/src/runtime-integration.ts';

const serverBeforeAppPlacementReview = 'sha256:9af213d8cb4444dec891947f3c07fd753a2557be21a91b21f2a2268a55cf1033';
const serverBeforeFleetRemovalPlanResponse = 'sha256:683ed9acec9c70988d95138284f78e8e57083414938aa6b79b9d074be9073e8c';
const stagingServerPredecessors = new Map([
  ['0.0.0-staging.51873337855.1', 'sha256:3e5678eb7e37d8b4cee58acdfe19bfb51fab312771e994d15ef71f9b5603edf6'],
  ['0.0.0-staging.51924299736.1', 'sha256:eaa5e899507d1f8ce69789aaca67a29285fde56f145107d6199d82702d0f928b'],
  ['0.0.0-staging.52140527958.1', 'sha256:21e571f8b1eb16bf08d997c796d16eecb4f0b33feab428f5d294fcbcaccc732f'],
  ['0.0.0-staging.52153894768.1', 'sha256:21e571f8b1eb16bf08d997c796d16eecb4f0b33feab428f5d294fcbcaccc732f'],
  ['0.0.0-staging.52184769118.1', 'sha256:0dcad487d4cf19d687545087b435d53d1de532a931383b2638f09440445e589c'],
  ['0.0.0-staging.52903765089.2', serverBeforeFleetRemovalPlanResponse],
]);
const serverBeforePrivateRegistryPulls = 'sha256:ec7df976cb84cba7a8adb4ff7e1474051ccc8522b9f51f45cd0850d2a93c88ac';
const previousServerDigest = 'sha256:84736dc4341a25b322aea172e51f8dcd7ad393803d5f5e8bb961098241f72d99';
const serverBeforeStableInstallerFilenameDigest = 'sha256:50cc688d0197f465515b8bbe766a59d972b4e458cc22f1236aadc8b779ed4033';
const serverBeforeEnrolledDownloads = 'sha256:317be09b5ec6eb567d15e17bb114df284ed8cc5421aad74488d27eec7b4da804';
const serverBeforeIdleSessions = 'sha256:347c25b00479e16ae4c6dbbd2d761899ba8f923dea53441ebe77312908814d46';
const serverBeforeSharedBootstrap = 'sha256:0f2b8dd7db72060bb5aedda1bec1045042905f7348fd04e628f7f0ec0712d291';
const serverBeforeCertificateRenewal = {
  routeIds: ['server-fleet-access', 'server-fleet-review', 'server-fleet-update', 'server-runners'],
  operationIds: ['claimSharedServerFleetWork', 'downloadSharedServerFleetInstaller', 'getDelegatedServerFleetCapacity',
    'getSharedServerFleet', 'getSharedServerFleetExecutionPlan', 'getSharedServerFleetPlan', 'getSharedServerFleetRollout',
    'getSharedServerFleetRunnerWork', 'getSharedServerFleetWorkload', 'listSharedServerFleetDelegationDecisions',
    'listSharedServerFleetDelegationOffers', 'planSharedServerFleetChange', 'prepareSharedServerFleetInstaller',
    'readSharedServerFleetRecipe', 'recordSharedServerFleetDelegationDecision', 'recordSharedServerFleetObservation',
    'resolveSharedServerFleetInputs', 'submitSharedServerFleetOffer'],
  tools: ['platfolio_get_shared_server_fleet', 'platfolio_get_shared_server_fleet_rollout', 'platfolio_plan_shared_server_fleet_change'],
};

export function productContributionPolicy(contract: ProductContract) {
  const expected = new Map<string, ReturnType<typeof approvedProductContribution>>();
  return (manifest: RuntimeIntegrationManifest) => {
    const candidate = manifest.platfolioIntegration.productContribution;
    if (!candidate) return true;
    if (!expected.has(manifest.name)) expected.set(manifest.name, approvedProductContribution(contract, manifest.name));
    const approved = expected.get(manifest.name);
    const sameNames = (left: string[], right: string[]) =>
      left.length === right.length && [...left].sort().every((name, index) => name === right[index]);
    if (manifest.name === '@platfolio/server' && manifest.version === '0.13.5' && candidate.namespace === 'server' &&
        candidate.sdk === '1.0.0' && candidate.schemaDigest === previousServerDigest && !candidate.cliCommands?.length) {
      return sameNames(candidate.operationIds, serverBeforeCertificateRenewal.operationIds) &&
        sameNames(candidate.routeIds, serverBeforeCertificateRenewal.routeIds) && sameNames(candidate.tools, serverBeforeCertificateRenewal.tools);
    }
    // The gateway enforces installer presentation and session policy for these immutable releases.
    const acceptsPreviousServerInstallerSchema = manifest.name === '@platfolio/server' &&
      (manifest.version === '0.13.6' || manifest.version === '0.13.7') &&
      candidate.schemaDigest === serverBeforeStableInstallerFilenameDigest;
    const acceptsPreviousServerUpdater = manifest.name === '@platfolio/server' &&
      candidate.schemaDigest === serverBeforeEnrolledDownloads;
    // 0.13.17 can keep reporting readiness while runners adopt the optional per-account bootstrap evidence.
    const acceptsServerBeforeSharedBootstrap = manifest.name === '@platfolio/server' && manifest.version === '0.13.17' &&
      candidate.schemaDigest === serverBeforeSharedBootstrap;
    // An already verified staging candidate can remain mounted while the gateway takes over the idle policy.
    const acceptsServerBeforeIdleSessions = manifest.name === '@platfolio/server' &&
      /^0\.0\.0-staging\.\d+\.\d+$/.test(manifest.version) && candidate.schemaDigest === serverBeforeIdleSessions;
    // The app review schema widens Plan responses without changing the enrolled runner protocol.
    const acceptsServerBeforeAppPlacementReview = manifest.name === '@platfolio/server' &&
      /^0\.0\.0-staging\.\d+\.\d+$/.test(manifest.version) &&
      candidate.schemaDigest === serverBeforeAppPlacementReview;
    // Retain the exact installed staging predecessors while they report readiness and receive the next signed update.
    const acceptsStagingServerPredecessor = manifest.name === '@platfolio/server' &&
      stagingServerPredecessors.get(manifest.version) === candidate.schemaDigest;
    // Installed predecessors can finish their work before the new Server package
    // advertises the owner-reviewed removal capability.
    const predecessorWithoutRemoval = manifest.name === '@platfolio/server' &&
      candidate.schemaDigest !== approved?.schemaDigest && candidate.schemaDigest !== serverBeforeFleetRemovalPlanResponse &&
      !candidate.operationIds.includes('getDelegatedServerFleetRemovalCapacity');
    const expectedOperations = approved?.operationIds.filter(name =>
      !(acceptsPreviousServerUpdater && name === 'downloadSharedServerFleetUpdateArtifact') &&
      !(predecessorWithoutRemoval && name === 'getDelegatedServerFleetRemovalCapacity'));
    return Boolean(approved && candidate.namespace === approved.namespace && candidate.sdk === approved.sdk &&
      (candidate.schemaDigest === approved.schemaDigest || acceptsPreviousServerInstallerSchema || acceptsPreviousServerUpdater ||
        acceptsServerBeforeSharedBootstrap || acceptsServerBeforeIdleSessions || acceptsServerBeforeAppPlacementReview ||
        acceptsStagingServerPredecessor ||
        manifest.name === '@platfolio/server' && candidate.schemaDigest === serverBeforePrivateRegistryPulls) &&
      sameNames(candidate.operationIds, expectedOperations!) &&
      sameNames(candidate.routeIds, approved.routeIds) && sameNames(candidate.tools, approved.tools) && sameNames(candidate.cliCommands ?? [], approved.cliCommands ?? []));
  };
}
