import type { AuditEntry } from './persistence.ts';
import { z } from 'zod';
import { pluginDigest } from './plugin-profile.ts';
import { railwayTemplateDigest } from './railway-template.ts';

const commit = z.string().regex(/^[a-f0-9]{40}$/);
const releaseTag = z.string().max(80).regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*)?$/);
const plugin = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
  version: z.string().min(1).max(80),
});

export const SpokePackageArtifact = z.strictObject({
  schemaVersion: z.literal(1),
  releaseTag,
  sourceCommit: commit,
  profileDigest: pluginDigest,
  recipeDigest: pluginDigest,
  plugins: z.array(plugin).max(100).refine((items) => new Set(items.map(({ id }) => id)).size === items.length),
  installer: z.strictObject({ services: z.record(z.string(), z.record(z.string(), z.unknown())) }),
}).refine(({ installer, recipeDigest }) => recipeDigest === 'sha256:' + railwayTemplateDigest(installer), {
  message: 'Installer does not match its recipe digest',
});

export const SpokePackageAdmission = z.strictObject({
  artifact: SpokePackageArtifact,
  artifactDigest: pluginDigest,
  repository: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
  signerWorkflow: z.string().regex(/^[\w.-]+\/[\w.-]+\/\.github\/workflows\/[\w.-]+\.ya?ml$/),
  displayName: z.string().trim().min(1).max(100),
});

export type SpokePackageAdmission = z.infer<typeof SpokePackageAdmission>;
export type SpokePackageArtifact = z.infer<typeof SpokePackageArtifact>;

export interface SpokePackageCatalog {
  list(teamId: string): Promise<readonly SpokePackageAdmission[]>;
  read(teamId: string, releaseId: string, includeWithdrawn?: boolean): Promise<SpokePackageAdmission | undefined>;
  admit(teamId: string, releaseId: string, actor: string, admission: SpokePackageAdmission): Promise<boolean>;
  withdraw(teamId: string, releaseId: string, actor: string): Promise<boolean>;
}

export function spokePackageAudit(action: 'admitted' | 'withdrawn', teamId: string, releaseId: string, actor: string):
  Omit<AuditEntry, 'id'> {
  return { at: new Date().toISOString(), actorKind: 'user', actorRef: actor, action: 'spoke.package.' + action, target: teamId, detail: { releaseId } };
}
