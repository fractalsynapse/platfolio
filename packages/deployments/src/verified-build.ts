import { createHash } from 'node:crypto';
import type { AppBuild } from '../../contracts/src/app-build.ts';
import type { AppHostingMappings } from '../../contracts/src/app-environment.ts';
import type { AppDraft } from '../../contracts/src/app-draft.ts';
import { appSourcePin } from './app-drafts.ts';

export function buildSourcePin(build: AppBuild) {
  const sourceCommit = build.source.commit;
  const digest = sourceCommit === build.definitionCommit ? build.pinDigest
    : 'sha256:' + createHash('sha256').update(JSON.stringify([build.pinDigest, sourceCommit])).digest('hex');
  return { kind: 'source' as const, digest, sourceCommit, ...(build.source.tag ? { sourceTag: build.source.tag } : {}),
    composeDigest: build.composeDigest };
}

export function verifiedBuildPin(build: AppBuild | undefined) {
  if (build?.state !== 'succeeded' || !build.verifiedArtifacts) return;
  const images = build.verifiedArtifacts.artifacts;
  const source = buildSourcePin(build);
  const digest = createHash('sha256').update(JSON.stringify([source.digest,
    images.map(({ service, repository, digest }) => [service, repository, digest])])).digest('hex');
  return { ...source, digest: 'sha256:' + digest, images };
}

export function scopedBuildPin(build: AppBuild | undefined, app: AppDraft, environment: string) {
  const source = app.compose?.repositorySource;
  if (!build || !source || build.appId !== app.id || build.teamId !== app.teamId || build.environment !== environment ||
    build.source.repository !== source.repository || build.definitionCommit !== source.commit || build.composeDigest !== app.compose?.digest ||
    build.pinDigest !== appSourcePin(app.compose)?.digest) return;
  return verifiedBuildPin(build);
}

export function reviewedBuildPin(build: AppBuild | undefined, mappings: AppHostingMappings) {
  const prepared = build?.preparation;
  if (prepared && mappings.services.some(({ service, imageSource, runtime, placement }) =>
    imageSource && runtime === 'container' && placement?.kind !== 'omit' &&
    prepared.entries.find((entry) => entry.service === service)?.source !== imageSource.kind)) return;
  return verifiedBuildPin(build);
}

export const hasImageSelections = (mappings: AppHostingMappings) => mappings.services.some(({ imageSource, placement, runtime }) =>
  imageSource && placement?.kind !== 'omit' && runtime === 'container');
