import { z } from 'zod';

/** Cross-document messages are transient. Each receiving surface checks its exact sender window and origin. */
const message = z.discriminatedUnion('type', [
  z.object({ type: z.literal('platfolio-feedback:ready') }).strict(),
  z.object({ type: z.literal('platfolio-feedback:host'), path: z.string().regex(/^\/[^?#]{0,511}$/), capture: z.boolean() }).strict(),
  z.object({ type: z.literal('platfolio-feedback:handoff'), code: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict(),
  z.object({ type: z.literal('platfolio-feedback:capture') }).strict(),
  z.object({ type: z.literal('platfolio-feedback:preview'), preview: z.custom<Blob>(v => v instanceof Blob && v.type === 'image/png').nullable() }).strict(),
  z.object({ type: z.literal('platfolio-feedback:connect-ready') }).strict(),
  z.object({ type: z.literal('platfolio-feedback:connect-origin'), origin: z.string().max(256) }).strict(),
]);
export type FeedbackMessage = z.infer<typeof message>;

export function parseFeedbackMessage(input: unknown): FeedbackMessage | undefined {
  const parsed = message.safeParse(input);
  return parsed.success ? parsed.data : undefined;
}

export function sendFeedbackMessage(target: { postMessage(value: FeedbackMessage, targetOrigin: string): void } | null | undefined, origin: string, value: FeedbackMessage): void {
  if (exactOrigin(origin)) target?.postMessage(value, origin);
}

export function supportFrameUrl(intakeOrigin: string, host: string): string {
  const url = new URL('/support/', intakeOrigin);
  url.searchParams.set('host', host);
  return url.href;
}

export function exactOrigin(value: string | null): string | undefined {
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.origin === value && ['http:', 'https:'].includes(url.protocol)) return value;
  } catch {
    return;
  }
}

export const supportConnectPath = '/dashboard/support/connect';
export const supportFrameSandbox = 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads';
