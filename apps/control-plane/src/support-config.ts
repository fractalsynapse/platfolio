import { z } from 'zod';
import type { SupportProject } from '@platfolio/api-contract/generated/types';

const origin = z.string().refine(value => {
  try {
    const url = new URL(value);
    return url.origin === value && (url.protocol === 'https:' ||
      url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
  } catch {
    return false;
  }
});

const project = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
  title: z.string().trim().min(1).max(100),
  team: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
  intakeOrigin: origin,
  hubOrigin: origin,
  hubApiOrigin: origin,
  allowedOrigins: z.array(origin).min(1).max(24),
}).strict();

export type SupportConfig = z.infer<typeof project> & (
  { role: 'hub'; publisherDigest: string } | { role: 'private'; publisherKey: string }
);

export function supportConfigFromEnv(env: NodeJS.ProcessEnv, role: SupportProject['role'] | undefined): SupportConfig | undefined {
  const raw = env.PLATFOLIO_SUPPORT_PROJECT;
  const credential = env.PLATFOLIO_SUPPORT_PUBLISHER;
  if (!raw && !credential) return;
  try {
    const parsed = project.parse(JSON.parse(raw ?? ''));
    if (!parsed.allowedOrigins.includes(parsed.hubOrigin) || !parsed.allowedOrigins.includes(parsed.intakeOrigin)) throw new Error();
    if (role === 'hub' && credential && /^[a-f0-9]{64}$/.test(credential)) {
      return { ...parsed, role, publisherDigest: credential };
    }
    if (role === 'private' && credential && /^[A-Za-z0-9_-]{43}$/.test(credential)) {
      return { ...parsed, role, publisherKey: credential };
    }
  } catch {
    // Boot errors deliberately omit the configuration contents.
  }
  throw new Error('Feedback requires a valid project, approved origins, and a scoped publisher credential.');
}
