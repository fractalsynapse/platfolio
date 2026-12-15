import { z } from 'zod';
import { InstallationLaunchInputSchema, installationPublicServices } from './installation-provider.ts';
import { HostedCustomDomainSchema } from './infra.ts';

const domain = HostedCustomDomainSchema.extend({ id: z.string().min(1).max(160), observedAt: z.iso.datetime(),
  service: z.enum(installationPublicServices).optional(), ingressOrigin: z.url({ protocol: /^https$/ }).optional(), canonical: z.boolean().optional(),
  endpoint: z.enum(['pending', 'verified', 'failed']), identityManaged: z.boolean().optional(),
  identityConfigured: z.boolean().optional(), identityVerified: z.boolean().optional() }).strict();
export type InstallationDomainEvidence = z.infer<typeof domain>;

const installationEnvironment = InstallationLaunchInputSchema.shape.environments.element;
const safeId = z.string().min(1).max(128).regex(/^[A-Za-z0-9_/-]+$/);
const readyEnvironment = z.object({ name: installationEnvironment, origin: z.url({ protocol: /^https$/ }),
  apiOrigin: z.url({ protocol: /^https$/ }).optional(),
  providerOrigins: z.record(z.enum(installationPublicServices), z.url({ protocol: /^https$/ })).optional(),
  revision: z.string().regex(/^[a-f0-9]{40}$/).optional() }).strict();

const disclosure = z.object({ digest: z.string().regex(/^[a-f0-9]{64}$/), expiresAt: z.iso.datetime() }).strict().optional();

export const InstallationJournalSchema = z.object({
  id: z.uuid(),
  teamId: safeId,
  personId: safeId,
  name: z.string().regex(/^[a-z][a-z0-9-]{1,62}$/),
  workspaceId: safeId,
  provider: z.string().min(1).max(64),
  revision: z.string().regex(/^[a-f0-9]{40}$/),
  packageReleaseId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/).optional(),
  managedUpdateKey: z.string().min(40).max(128).regex(/^[A-Za-z0-9_-]+$/).optional(),
  updateOperationId: z.uuid().optional(),
  domains: z.array(domain).max(30).optional(),
  requested: z.array(installationEnvironment).min(1).max(2),
  projectId: safeId.optional(),
  projectCreateSubmitted: z.boolean().optional(),
  submitted: z.array(installationEnvironment).max(2),
  environments: z.array(readyEnvironment).max(2),
  managedFirstSignIn: z.array(installationEnvironment).max(2).optional(),
  bootstrapDisclosure: disclosure,
  identityAdminDisclosure: disclosure,
  events: z.array(z.object({
    at: z.iso.datetime(),
    step: z.string().min(1).max(120),
    state: z.enum(['WORKING', 'READY', 'FAILED']),
  }).strict()).max(100),
  maintenance: z.discriminatedUnion('action', [
    z.object({ action: z.literal('wipe') }).strict(),
    z.object({ action: z.literal('domain') }).strict(),
    z.object({ action: z.literal('update'), environment: installationEnvironment, revision: z.string().regex(/^[a-f0-9]{40}$/),
      additionsSubmitted: z.boolean().optional(),
      packageReleaseId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/).optional() }).strict(),
  ]).optional(),
  state: z.enum(['running', 'failed', 'ready']),
  removedAt: z.iso.datetime().optional(),
  version: z.number().int().min(0),
  leaseUntil: z.iso.datetime(),
}).strict().refine(({ packageReleaseId, requested }) => !packageReleaseId ||
  (requested.length === 1 && requested[0] === 'production'), { message: 'A product workspace has one production environment' });
export type InstallationJournal = z.infer<typeof InstallationJournalSchema>;
