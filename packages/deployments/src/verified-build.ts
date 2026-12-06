import { createHash } from 'node:crypto';
import type { AppBuild } from '../../contracts/src/app-build.ts';
import type { AppDraft } from '../../contracts/src/app-draft.ts';
import { appSourcePin } from './app-drafts.ts';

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

export function scopedBuildPin(build: AppBuild | undefined, app: AppDraft, environment: string) {
  const source = app.compose?.repositorySource;
  if (!build || !source || build.appId !== app.id || build.teamId !== app.teamId || build.environment !== environment ||
    build.source.repository !== source.repository || build.source.commit !== source.commit ||
    build.pinDigest !== appSourcePin(app.compose)?.digest) return;
  return verifiedBuildPin(build);
}
