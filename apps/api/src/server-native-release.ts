import { verify } from 'node:crypto';
import type { RuntimeIntegrationManifest } from '../../../packages/contracts/src/runtime-integration.ts';
import { effectiveIntegration, type IntegrationState } from '../../../packages/contracts/src/integration-state.ts';
import { fetchNativeRunnerAsset, runnerDigest, runnerDocumentDigest, runnerFingerprint, runnerPublicKey, type RunnerSchemas as Model } from '../../../packages/workspaces/src/server-runner-wire.ts';

export function serverNativeRelease(state: IntegrationState, publisher: string | undefined) {
  return async (scope: Model['ServerRunnerIssuerScope'], releaseId: string, platform: Model['ServerRunnerInstallerPlatform']) => {
    if (!publisher || !/^[A-Za-z0-9_-]{43}$/.test(publisher)) return;
    const release = await state.release(releaseId);
    if (!release) return;
    const { manifest, bundleDigest } = release.evidence;
    if (scope.installationRole === 'hub' && (!manifest.name.startsWith('@platfolio/') ||
        (await state.publication(releaseId))?.placement !== 'hub_and_spokes')) return;
    const active = await effectiveIntegration(state, { kind: 'team', teamId: scope.teamId }, manifest.name);
    if (active?.state !== 'enabled' || active.releaseId !== releaseId || active.installationRole !== scope.installationRole ||
        !manifest.platfolioIntegration.capabilities.some(capability => capability.name === 'installation' &&
          capability.permissions.some(permission => permission.resource === 'server-runner' && permission.operation === 'manage-installation'))) return;
    const distribution = manifest.platfolioIntegration.nativeDistribution;
    if (!distribution || distribution.publisherKeyId !== 'ed25519-' + runnerFingerprint(publisher).slice('SHA256:'.length)) return;
    const selected = distribution.targets.find(target => target.platform === platform);
    if (!selected) return;
    return { ...selected, integrationReleaseId: releaseId, descriptorDigest: runnerDocumentDigest(distribution),
      publisherKeyId: distribution.publisherKeyId, bundleDigest };
  };
}

export function publicNativeDistribution(manifest: RuntimeIntegrationManifest): Model['IntegrationNativeDistributionEvidence'] | undefined {
  const distribution = manifest.platfolioIntegration.nativeDistribution;
  if (!distribution) return;
  return { descriptorDigest: runnerDocumentDigest(distribution), publisherKeyId: distribution.publisherKeyId,
    targets: distribution.targets.map(({ platform: target, launcherDigest, artifactDigest, protocol }) =>
      ({ target, launcherDigest, artifactDigest, protocol })) };
}

type NativeTrust = { origin: string; key: string };

export function verifyNativeDistribution(trust: NativeTrust, request: typeof fetch = fetch) {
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
  return async (manifest: RuntimeIntegrationManifest) => {
    const distribution = manifest.platfolioIntegration.nativeDistribution;
    if (!distribution || distribution.publisherKeyId !== id) return false;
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
