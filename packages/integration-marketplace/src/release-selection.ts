import { z } from 'zod';
import { IntegrationPackageUnavailable, readPublishedVersions } from './package-intake.ts';

export const officialIntegrations = ['railway', 'github', 'cloudflare', 'codex', 'server'] as const;
export type OfficialIntegration = (typeof officialIntegrations)[number];
const stable = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
export const stableIntegrationVersion = z.string().max(80).regex(stable);

export interface IntegrationReleaseSelection {
  integration: OfficialIntegration;
  name: string;
  version: string;
  previousTag?: string;
  publishedIntegrity?: string;
  action: 'publish' | 'check_published' | 'skip';
  reason: 'non_stable_tag' | 'first_release' | 'directory_changed' | 'directory_unchanged' | 'version_already_exists';
}

interface ReleaseSources {
  versions(name: string): ReturnType<typeof readPublishedVersions>;
  /** Resolve and confirm that a registry version names an earlier tagged source revision. */
  isAncestor(tag: string): boolean;
  directoryChanged(previous: string, candidate: string, directory: string): boolean;
}

function components(tag: string) {
  return tag.split('.').map(component => BigInt(component));
}

function compareVersions(left: string, right: string) {
  const b = components(right);
  return components(left).reduce((result, value, index) => {
    if (result) return result;
    return value < b[index]! ? -1 : value > b[index]! ? 1 : 0;
  }, 0);
}

export async function selectIntegrationReleases(tag: string, sources: ReleaseSources): Promise<IntegrationReleaseSelection[]> {
  if (!stableIntegrationVersion.safeParse(tag).success) return officialIntegrations.map(integration => ({
    integration, name: '@platfolio/' + integration, version: tag, action: 'skip', reason: 'non_stable_tag',
  }));
  return Promise.all(officialIntegrations.map(async integration => {
    const name = '@platfolio/' + integration;
    const entries = await sources.versions(name).catch(error => {
      if (error instanceof IntegrationPackageUnavailable) return [];
      throw error;
    });
    const versions = entries.map(entry => entry.version).filter(version => stable.test(version)).sort(compareVersions);
    const latest = versions.at(-1);
    if (latest && compareVersions(latest, tag) > 0) {
      throw new Error(`Refusing to release ${name} from ${tag} after published ${latest}`);
    }
    const previousTag = versions.filter(version => version !== tag).at(-1);
    if (previousTag && !sources.isAncestor(previousTag)) {
      throw new Error(`Published ${name}@${previousTag} has no reachable repository tag`);
    }
    const result = { integration, name, version: tag, ...(previousTag ? { previousTag } : {}) };
    const published = entries.find(({ version }) => version === tag);
    if (published) return { ...result, action: 'check_published', reason: 'version_already_exists', publishedIntegrity: published.integrity };
    if (!previousTag) return { ...result, action: 'publish', reason: 'first_release' };
    return sources.directoryChanged(previousTag, tag, 'integrations/' + integration)
      ? { ...result, action: 'publish', reason: 'directory_changed' }
      : { ...result, action: 'skip', reason: 'directory_unchanged' };
  }));
}
