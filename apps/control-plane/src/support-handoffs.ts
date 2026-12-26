import { createHash, randomBytes } from 'node:crypto';
import type { KernelContext } from '@platfolio/kernel';
import type { SupportConfig } from '@platfolio/workspaces/support-config';
import type { SupportGrant } from '@platfolio/contracts';
import { hubContactAlias } from './support-delivery.ts';

const digest = (input: string) => createHash('sha256').update(input).digest('hex');
export const supportProofDigest = (code: string, origin: string, nonce?: string) => digest(nonce ? JSON.stringify([code, origin, nonce]) : code);

export async function issueReporterGrant(context: KernelContext, projectId: string, purpose: SupportGrant['purpose'],
  reporter: string, origin: string, at: Date, ttl: number, nonce?: string) {
  const code = randomBytes(32).toString('base64url');
  const expiresAt = new Date(at.getTime() + ttl).toISOString();
  await context.store.saveSupportGrant({ digest: supportProofDigest(code, origin, nonce), purpose, projectId, reporter, origin, expiresAt },
    at.toISOString());
  return { code, expiresAt };
}

export async function registerSupportReporter(context: KernelContext, config: SupportConfig,
  personId: string, linkedIssuer?: string) {
  const project = config.id;
  const reporter = digest(JSON.stringify([project, config.role, personId]));
  const identity = linkedIssuer && (await context.store.listIdentities(personId)).find(proof => proof.issuer === linkedIssuer);
  const hubAlias = identity ? hubContactAlias(project, identity) : undefined;
  await context.store.putSupportContact(project, reporter, { personId, ...(hubAlias ? { hubAlias } : {}) });
  if (config.role === 'hub' && hubAlias) await context.store.putSupportContact(project, hubAlias, { personId });
  return reporter;
}

export async function supportHostOrigins(context: KernelContext, config: SupportConfig) {
  const stored = config.role === 'private' ? await context.store.getSupportEmbedOrigins(config.id) : undefined;
  const required = [config.intakeOrigin, config.hubOrigin];
  const selected = stored ? [...required, ...stored.origins] : config.allowedOrigins;
  return { revision: stored?.revision ?? 0, origins: [...new Set(selected)].filter(origin => config.allowedOrigins.includes(origin)).sort() };
}
