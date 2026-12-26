import { z } from 'zod';
import { createPrivateKey } from 'node:crypto';
import { GitHubSupportIssuesConfigSchema } from '@platfolio/contracts';
import type { GatewayProfile } from '@platfolio/kernel/gateway-profile';

const origin = z.string().refine(value => {
  try {
    const url = new URL(value);
    return url.origin === value && (url.protocol === 'https:' ||
      url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
  } catch {
    return false;
  }
});

const paidThreshold = z.number().int().positive().max(2_147_483_647);
const contributorThresholds = z.tuple([paidThreshold, paidThreshold, paidThreshold])
  .refine(([first, second, third]) => first < second && second < third);

const project = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
  title: z.string().trim().min(1).max(100),
  team: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
  intakeOrigin: origin,
  hubOrigin: origin,
  hubApiOrigin: origin,
  allowedOrigins: z.array(origin).min(1).max(24),
  contributorThresholds: contributorThresholds.optional(),
}).strict();

export type SupportConfig = z.infer<typeof project> & { rehearsal?: boolean } & (
  { role: 'hub'; publisherDigest: string } | { role: 'private'; publisherKey: string }
);

export function supportConfigFromEnv(env: NodeJS.ProcessEnv, profile: GatewayProfile | undefined): SupportConfig | undefined {
  const raw = env.PLATFOLIO_SUPPORT_PROJECT;
  const credential = env.PLATFOLIO_SUPPORT_PUBLISHER;
  if (!raw && !credential) return;
  try {
    const parsed = project.parse(JSON.parse(raw ?? ''));
    const rehearsal = env.PLATFOLIO_SUPPORT_REHEARSAL === 'true';
    if (!parsed.allowedOrigins.includes(parsed.hubOrigin) || !parsed.allowedOrigins.includes(parsed.intakeOrigin)) throw new Error();
    const intake = profile?.bind('support-intake', () => credential && /^[a-f0-9]{64}$/.test(credential)
      ? { role: 'hub' as const, publisherDigest: credential } : undefined);
    const publisher = profile?.bind('support-publishing', () => credential && /^[A-Za-z0-9_-]{43}$/.test(credential)
      ? { role: 'private' as const, publisherKey: credential } : undefined);
    const verified = intake ?? publisher;
    if (verified) return { ...parsed, rehearsal, ...verified };
  } catch {
    // Boot errors deliberately omit the configuration contents.
  }
  throw new Error('Feedback requires a valid project, approved origins, and a scoped publisher credential.');
}

export function supportIssuesFromEnv(env: NodeJS.ProcessEnv, support: SupportConfig | undefined) {
  const settings = env.PLATFOLIO_SUPPORT_GITHUB;
  const privateKeyPem = env.PLATFOLIO_SUPPORT_GITHUB_PRIVATE_KEY;
  if (!settings && !privateKeyPem) return;
  if (!support || !('publisherKey' in support)) throw new Error('The support GitHub App can be configured only on a publisher spoke');
  try {
    const config = GitHubSupportIssuesConfigSchema.parse(JSON.parse(settings ?? ''));
    if (privateKeyPem && createPrivateKey(privateKeyPem).asymmetricKeyType === 'rsa') return { ...config, privateKeyPem };
  } catch {
    // Never echo the credentials or GitHub configuration on startup.
  }
  throw new Error('The support agent requires a repository-scoped GitHub App installation and its RSA private key');
}
