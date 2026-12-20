import type { IntegrationPackageEvidence } from '../../../../packages/contracts/src/runtime-integration.ts';
import { runnerDiscoveryMatrix, runnerDiscoveryProtocol, runnerDocumentDigest, type RunnerSchemas as Model } from './server-runner-wire.ts';

export function admittedFleetRelease(releaseId: string, evidence: IntegrationPackageEvidence) {
  const { manifest, bundleDigest } = evidence;
  const { nativeDistribution, productContribution } = manifest.platfolioIntegration;
  if (manifest.name !== '@platfolio/server' || !productContribution || !nativeDistribution?.proxyImage) return;
  const descriptorDigest = runnerDocumentDigest(nativeDistribution);
  const targets = nativeDistribution.targets.map(target => ({ ...target, bundleDigest, descriptorDigest,
    integrationReleaseId: releaseId, publisherKeyId: nativeDistribution.publisherKeyId }));
  if (!runnerDiscoveryMatrix(targets)) return;
  const release: Model['SharedServerFleetRelease'] = { integrationReleaseId: releaseId, version: manifest.version, bundleDigest,
    nativeDescriptorDigest: descriptorDigest, proxyDigest: nativeDistribution.proxyImage.split('@')[1]!,
    protocol: runnerDiscoveryProtocol };
  return { release, workspaceFeatures: nativeDistribution.workspaceFeatures, native: Object.fromEntries(targets.map(target => [target.platform, target])) };
}
