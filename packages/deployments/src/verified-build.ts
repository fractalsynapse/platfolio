import { createHash } from 'node:crypto';
import type { AppBuild } from '../../contracts/src/app-build.ts';

export function buildSourcePin(build: AppBuild) {
  return { kind: 'source' as const, digest: build.pinDigest, sourceCommit: build.source.commit, composeDigest: build.composeDigest };
}

export function verifiedBuildPin(build: AppBuild | undefined) {
  if (build?.state !== 'succeeded' || !build.verifiedArtifacts) return;
  const images = build.verifiedArtifacts.artifacts;
  const digest = createHash('sha256').update(JSON.stringify([build.pinDigest,
    images.map(({ service, repository, digest }) => [service, repository, digest])])).digest('hex');
  return { ...buildSourcePin(build), digest: 'sha256:' + digest, images };
}
