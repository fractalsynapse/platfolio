import type { IntegrationPackageEvidence } from '../../../../packages/contracts/src/runtime-integration.ts';
import { runnerDiscoveryMatrix, runnerDiscoveryProtocol, runnerDocumentDigest, type RunnerSchemas as Model } from './server-runner-wire.ts';

// Match the native package version sent to the previously installed updater.
export function serverRunnerBuildVersion(version: string) {
  return /^0\.0\.0-staging\.([1-9][0-9]*)\.([1-9][0-9]*)$/.test(version)
    ? version.replace('0.0.0-staging.', '0.') : version;
}

export function admittedFleetRelease(releaseId: string, evidence: IntegrationPackageEvidence) {
  const { manifest, bundleDigest } = evidence;
  const { nativeDistribution, productContribution } = manifest.platfolioIntegration;
  if (manifest.name !== '@platfolio/server' || !productContribution || !nativeDistribution?.proxyImage) return;
  const descriptorDigest = runnerDocumentDigest(nativeDistribution);
  const targets = nativeDistribution.targets.map(target => ({ ...target, bundleDigest, descriptorDigest,
    integrationReleaseId: releaseId, publisherKeyId: nativeDistribution.publisherKeyId }));
  if (!runnerDiscoveryMatrix(targets)) return;
  const release: Model['SharedServerFleetRelease'] = { integrationReleaseId: releaseId, version: serverRunnerBuildVersion(manifest.version), bundleDigest,
    nativeDescriptorDigest: descriptorDigest, proxyDigest: nativeDistribution.proxyImage.split('@')[1]!,
    protocol: runnerDiscoveryProtocol };
  return { release, ...(release.version !== manifest.version ? { stagingCandidate: true as const } : {}), workspaceFeatures: nativeDistribution.workspaceFeatures,
    appExecutionProfiles: nativeDistribution.appExecutionProfiles,
    ...(nativeDistribution.managedPostgres ? { managedPostgres: nativeDistribution.managedPostgres } : {}),
    ...(nativeDistribution.appRemoval ? { appRemoval: nativeDistribution.appRemoval } : {}),
    native: Object.fromEntries(targets.map(target => [target.platform, target])) };
}
