import { verify } from 'node:crypto';
import type { RuntimeIntegrationManifest } from '../../../packages/contracts/src/runtime-integration.ts';
import { effectiveIntegration, type IntegrationScope, type IntegrationState, type StagingIntegrationEvidence } from '../../../packages/contracts/src/integration-state.ts';
import { fetchNativeRunnerAsset, nativePublisherForAsset, runnerDigest, runnerDiscoveryProtocol, runnerDocumentDigest, runnerFingerprint, runnerPublicKey, type runnerNativeTrust, type RunnerSchemas as Model } from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import { nativeAdmissionEvidence, nativeAdmissionFilename, streamedNativeDigest } from '../../../integrations/server/src/fleet/native-admission.ts';

type Publishers = NonNullable<ReturnType<typeof runnerNativeTrust>>['publishers'];

export const runnerIntegrationScope = (scope: Model['ServerRunnerIssuerScope']): IntegrationScope =>
  scope.installationRole === 'hub' ? { kind: 'team', teamId: scope.teamId } : { kind: 'workspace' };

export function serverNativeRelease(state: IntegrationState, publishers: Publishers = [],
  acceptsCandidate?: (candidate: StagingIntegrationEvidence) => boolean) {
  return async (scope: Model['ServerRunnerIssuerScope'], releaseId: string, platform: Model['ServerRunnerInstallerPlatform']) => {
    if (!publishers.length) return;
    const release = await state.release(releaseId);
    if (!release) return;
    const { manifest, bundleDigest } = release.evidence;
    if (release.candidate) {
      if (scope.installationRole !== 'hub' || release.candidate.installationId !== scope.installationId ||
          release.candidate.teamId !== scope.teamId || !acceptsCandidate?.(release.candidate) ||
          !await state.candidateAdmission(release.id)) return;
    } else if (scope.installationRole === 'hub' && (!manifest.name.startsWith('@platfolio/') ||
        (await state.publication(releaseId))?.placement !== 'hub_and_spokes')) return;
    const active = await effectiveIntegration(state, runnerIntegrationScope(scope), manifest.name);
    if (active?.state !== 'enabled' || active.releaseId !== releaseId || active.installationRole !== scope.installationRole ||
        !manifest.platfolioIntegration.capabilities.some(capability => capability.name === 'installation' &&
          capability.permissions.some(permission => permission.resource === 'server-runner' && permission.operation === 'manage-installation'))) return;
    const distribution = manifest.platfolioIntegration.nativeDistribution;
    if (!distribution) return;
    const selected = distribution.targets.find(target => target.platform === platform);
    if (!selected || !nativePublisherForAsset(publishers, distribution.publisherKeyId, selected.launcher) ||
        !nativePublisherForAsset(publishers, distribution.publisherKeyId, selected.artifact) || selected.protocol === runnerDiscoveryProtocol && !manifest.platfolioIntegration.capabilities.some(capability =>
      capability.name === 'installation' && capability.targets.some(target => target.role === scope.installationRole && target.process === 'api'))) return;
    return { ...selected, integrationReleaseId: releaseId, descriptorDigest: runnerDocumentDigest(distribution),
      publisherKeyId: distribution.publisherKeyId, bundleDigest };
  };
}

export function publicNativeDistribution(manifest: RuntimeIntegrationManifest): Model['IntegrationNativeDistributionEvidence'] | undefined {
  const distribution = manifest.platfolioIntegration.nativeDistribution;
  if (!distribution) return;
  return { descriptorDigest: runnerDocumentDigest(distribution), publisherKeyId: distribution.publisherKeyId,
    ...(distribution.appExecutionProfiles ? { appExecutionProfiles: distribution.appExecutionProfiles } : {}),
    ...(distribution.managedPostgres ? { managedPostgres: distribution.managedPostgres } : {}),
    ...(distribution.appRemoval ? { appRemoval: distribution.appRemoval } : {}),
    ...(distribution.workspaceFeatures ? { workspaceFeatures: distribution.workspaceFeatures } : {}),
    targets: distribution.targets.map(({ platform: target, launcherDigest, artifactDigest, protocol }) =>
      ({ target, launcherDigest, artifactDigest, protocol })) };
}

type NativeTrust = { origin: string; key: string };

export function verifyNativeDistribution(trust: NativeTrust, request: typeof fetch = fetch, staging = false) {
  const scope = new URL(trust.origin);
  const prefix = scope.pathname.replace(/\/$/, '') + '/';
  const id = 'ed25519-' + runnerFingerprint(trust.key).slice('SHA256:'.length);
  const publicKey = runnerPublicKey(trust.key);
  if (scope.protocol !== 'https:' || scope.username || scope.password || scope.search || scope.hash) throw new Error('Invalid native release origin');
  async function bytes(url: URL, max: number) {
    const response = await fetchNativeRunnerAsset(scope, url, AbortSignal.timeout(30_000), request);
    if (!response.ok || !response.body || Number(response.headers.get('Content-Length') ?? '0') > max) return;
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > max) { await reader.cancel(); return; }
      chunks.push(part.value);
    }
    return Buffer.concat(chunks);
  }
  async function confirm(source: string, digest: string, limit: number) {
    const url = new URL(source);
    if (url.origin !== scope.origin || !url.pathname.startsWith(prefix) || url.search || url.hash || url.username || url.password) return false;
    const signature = await bytes(new URL(url.href + '.sig'), 64);
    if (signature?.length !== 64) return false;
    const data = await bytes(url, limit);
    return Boolean(data && runnerDigest(data) === digest && verify(null, data, publicKey, signature));
  }
  async function confirmStaging(distribution: NonNullable<RuntimeIntegrationManifest['platfolioIntegration']['nativeDistribution']>) {
    const first = distribution.targets[0];
    if (!first) return false;
    const directory = new URL('.', first.artifact);
    const proof = new URL(nativeAdmissionFilename, directory);
    const [evidence, signature] = await Promise.all([bytes(proof, 8192), bytes(new URL(proof.href + '.sig'), 64)]);
    if (!evidence || signature?.length !== 64 || !verify(null, evidence, publicKey, signature)) return false;
    const parsed = nativeAdmissionEvidence.safeParse(JSON.parse(evidence.toString()));
    if (!parsed.success || parsed.data.descriptorDigest !== runnerDocumentDigest(distribution)) return false;
    const targets = new Map<string, { digest: string; max: number }>(distribution.targets.flatMap(target => [
      [target.launcher, { digest: target.launcherDigest, max: 65536 }] as const,
      [target.artifact, { digest: target.artifactDigest, max: 134217728 }] as const,
    ]));
    if (Object.keys(parsed.data.assets).length !== targets.size) return false;
    const digestOf = async (url: URL, max: number) =>
      streamedNativeDigest(await fetchNativeRunnerAsset(scope, url, AbortSignal.timeout(30_000), request), max);
    for (const [source, { digest, max }] of targets) {
      const url = new URL(source);
      const name = url.pathname.split('/').at(-1)!;
      const recorded = parsed.data.assets[name];
      if (new URL(name, directory).href !== url.href || recorded?.digest !== digest ||
          await digestOf(new URL(url.href + '.sig'), 64) !== recorded.signatureDigest ||
          await digestOf(url, max) !== digest) return false;
    }
    return true;
  }
  return async (manifest: RuntimeIntegrationManifest) => {
    const distribution = manifest.platfolioIntegration.nativeDistribution;
    if (!distribution || distribution.publisherKeyId !== id) return false;
    if (staging) return confirmStaging(distribution).catch(() => false);
    const launchers = new Map<string, string>();
    for (const target of distribution.targets) {
      if (launchers.get(target.launcher) !== target.launcherDigest) {
        if (!await confirm(target.launcher, target.launcherDigest, 65536)) return false;
        launchers.set(target.launcher, target.launcherDigest);
      }
      if (!await confirm(target.artifact, target.artifactDigest, 134217728)) return false;
    }
    return true;
  };
}

export function verifyRunnerPublishers(publishers: Publishers, request: typeof fetch = fetch, stagingPublisher?: string) {
  const configured = publishers.map(publisher => ({ ...publisher,
    verify: verifyNativeDistribution(publisher, request, publisher.id === stagingPublisher) }));
  return async (manifest: RuntimeIntegrationManifest) => {
    const distribution = manifest.platfolioIntegration.nativeDistribution;
    if (!distribution) return false;
    const publisher = configured.find(choice => choice.id === distribution.publisherKeyId && distribution.targets.every(target =>
      nativePublisherForAsset([choice], choice.id, target.launcher) && nativePublisherForAsset([choice], choice.id, target.artifact)));
    return publisher ? publisher.verify(manifest) : false;
  };
}
