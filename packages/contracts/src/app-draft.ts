import { z } from 'zod';
import { GithubComposeSourceSchema } from './github-connection.ts';

const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const identifier = z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/);

export const AppDraftSchema = z.object({
  id: z.uuid(),
  operationId: z.uuid(),
  teamId: identifier,
  authorId: identifier,
  slug: z.string().min(1).max(63).regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
  displayName: z.string().min(1).max(120),
  kind: z.enum(['starter_template', 'shared_service', 'hosted_application']),
  requestDigest: digest,
  inputDigest: digest,
  createdAt: z.iso.datetime(),
  compose: z.object({
    filename: z.string().min(1).max(300),
    text: z.string().min(1).max(1048576),
    digest,
    repositorySource: GithubComposeSourceSchema.optional(),
  }).strict(),
}).strict();

export type AppDraft = z.infer<typeof AppDraftSchema>;
