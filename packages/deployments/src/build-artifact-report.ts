import { createHash } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { AppBuildReport } from '../../contracts/src/app-build.ts';
import { RegistryRepositorySchema, registryBuildNamespace } from '../../contracts/src/spoke-registry-key.ts';
import { inspectComposeSource } from '@platfolio/manifest';

type Evidence = components['schemas']['RegistryPushEvidence'];

export function sameBuildArtifactReport(left: AppBuildReport, right: AppBuildReport) {
  return left.requestKey === right.requestKey && left.observedAt === right.observedAt &&
    left.artifacts.length === right.artifacts.length && left.artifacts.every((artifact, index) => {
      const other = right.artifacts[index];
      return other?.service === artifact.service && other.repository === artifact.repository &&
        other.digest === artifact.digest && other.mediaType === artifact.mediaType;
    });
}

export function buildArtifactReport(input: Evidence, app: { slug: string; teamId: string; compose: string; buildServices?: string[] },
  key: string, buildCreatedAt: string, now: number): AppBuildReport | undefined {
  const observed = Date.parse(input.observedAt);
  if (input.connectionId !== 'included' || !Number.isFinite(observed) ||
    observed < Date.parse(buildCreatedAt) - 60_000 || observed > now + 60_000) return;
  const services = app.buildServices?.map((name) => ({ name })) ?? inspectComposeSource(app.compose).services.filter(({ source }) => source === 'build');
  if (!services.length || services.length !== input.artifacts.length) return;
  const prefix = registryBuildNamespace(app.teamId, app.slug) + '/';
  const artifacts = services.map(({ name }) => {
    const matches = input.artifacts.filter(({ service }) => service === name);
    const artifact = matches[0];
    if (matches.length !== 1 || !artifact || artifact.repository !== prefix + name ||
      !RegistryRepositorySchema.safeParse(artifact.repository).success) return;
    return { service: name, digest: artifact.digest, repository: artifact.repository,
      ...(artifact.mediaType ? { mediaType: artifact.mediaType } : {}) };
  });
  if (artifacts.some((artifact) => artifact === undefined)) return;
  return { requestKey: createHash('sha256').update(key).digest('hex'), observedAt: new Date(observed).toISOString(),
    artifacts: artifacts.filter((artifact) => artifact !== undefined).sort((a, b) => a.service.localeCompare(b.service)) };
}
