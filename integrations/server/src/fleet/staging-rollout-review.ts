import type { ManagedServerRunners } from './managed-server-runners.ts';
import type { admittedFleetRelease } from './admitted-release.ts';
import { runnerDocumentDigest } from './server-runner-wire.ts';

type Release = NonNullable<ReturnType<typeof admittedFleetRelease>>;
export function reviewStagingFleetRollout(managed: ManagedServerRunners, target: Release, allowedFleetIds: readonly string[], now: number) {
  const fleet = managed.sharedFleet;
  if (!fleet || !allowedFleetIds.includes(fleet.id)) return { blocker: 'The staging fleet needs an operator-confirmed native candidate trust setup.' } as const;
  const nodes = Object.values(managed.runners).filter(row => row.receipt.state !== 'revoked')
    .sort((left, right) => left.receipt.runnerId.localeCompare(right.receipt.runnerId));
  if (nodes.length === 0) return { blocker: 'Enroll and verify the staging runners first.' } as const;
  const active = fleet.desiredRolloutId ? fleet.rollouts[fleet.desiredRolloutId] : undefined;
  if (Object.values(active?.results ?? {}).some(status => status.state === 'applying')) {
    return { blocker: 'Wait for the current native package write to finish.' } as const;
  }
  const reviewed = [];
  for (const node of nodes) {
    const runnerId = node.receipt.runnerId;
    const observed = fleet.observations[runnerId];
    const desired = target.native[node.target.package.platform];
    const freshness = now - Date.parse(observed?.observedAt ?? '');
    if (!desired || !observed || observed.bindingRevision !== node.receipt.bindingRevision || !Number.isFinite(freshness) ||
        freshness < -5000 || freshness >= 90_000 || observed.proxy.state !== 'verified' ||
        observed.installedRelease.protocol !== target.release.protocol ||
        !Object.values(fleet.rollouts).some(rollout =>
          rollout.desired.release.integrationReleaseId === observed.installedRelease.integrationReleaseId &&
          rollout.desired.native[node.target.package.platform]?.artifactDigest === observed.artifactDigest)) {
      return { blocker: 'Recheck runner readiness, native target coverage and the observed predecessor before changing the fleet.' } as const;
    }
    reviewed.push({ runnerId, bindingRevision: observed.bindingRevision, currentArtifact: observed.artifactDigest,
      currentProxy: observed.proxy.imageDigest, targetArtifact: desired.artifactDigest, targetProxy: target.release.proxyDigest });
  }
  return { digest: runnerDocumentDigest({ fleetId: fleet.id, revision: fleet.revision, reviewed, target: target.release }),
    descriptions: [`Review ${reviewed.length} enrolled runners at fleet revision ${fleet.revision}.`,
      `Target native descriptor ${target.release.nativeDescriptorDigest}.`, `Target proxy ${target.release.proxyDigest}.`,
      ...reviewed.map(row => `Runner ${row.runnerId}: ${row.currentArtifact} → ${row.targetArtifact}.`).slice(0, 85)] } as const;
}
