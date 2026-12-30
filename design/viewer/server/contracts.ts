import { z } from 'zod';
import { cells, scopes, categories, priorities } from '../review.ts';
const id = z.string().regex(/^[a-z0-9][a-z0-9-]*$/);
const name = z.string().max(256);
const text = z.string().trim().min(1).max(12000);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const context = z.strictObject({ workflow: z.string().regex(/^(?:\d+\.\d+|other)$/), screen: id });
export const target = z.strictObject({
  id: name,
  component: name,
  region: name,
  record: name,
  role: name,
  name,
  path: z.string().max(2048),
  frames: z.array(z.string().max(2048)).max(10),
  ancestors: z.array(name).max(30),
});
export const details = z.strictObject({
  text,
  expected: z.string().max(12000),
  category: z.enum(categories),
  priority: z.enum(priorities),
  blocking: z.boolean(),
  scope: z.enum(scopes),
  target: target.optional(),
  theme: z.enum(['light', 'dark']),
  viewport: z.enum(['auto', 'desktop', 'tablet', 'compact']),
  width: z.int().positive().max(65536),
});
const stamp = { at: z.iso.datetime(), by: text, revision: z.string().regex(/^[0-9a-f]{40,64}$/) };
export const resolution = z.strictObject({
  summary: text,
  files: z.array(text).min(1),
  verification: z.array(text).min(1),
});
export const feedbackId = z.string().regex(/^fb-[a-f0-9]{32}$/);
const entry = details.extend({
  ...stamp,
  status: z.enum(['open', 'in-progress', 'needs-decision', 'resolved', 'accepted', 'withdrawn', 'reopened']),
  affected: z.array(text).min(1),
  resolution: resolution.optional(),
  reason: text.optional(),
});
export const feedback = context.extend({
  contract: z.literal('platfolio.design.feedback'),
  version: z.literal(1),
  id: feedbackId,
  page: id,
  scenario: text,
  history: z.array(entry).min(1),
});
export const fingerprint = z.strictObject({
  pixels: hash,
  semantics: hash,
  components: hash,
  scenario: text,
  signature: hash,
});
const decision = z.strictObject({
  ...stamp,
  status: z.enum(['in-review', 'changes-requested', 'ready-for-review', 'accepted']),
  inspected: z.array(z.enum(cells)),
  coverage: z.partialRecord(z.enum(cells), fingerprint),
});
export const review = context.extend({
  contract: z.literal('platfolio.design.review'),
  version: z.literal(1),
  history: z.array(decision).min(1),
});
export const mutation = z.discriminatedUnion('op', [
  context.extend({
    op: z.literal('decide'),
    status: decision.shape.status,
    inspected: z.array(z.enum(cells)),
    cells: z.array(z.enum(cells)),
    confirmation: name.optional(),
    signature: hash.optional(),
  }),
  context.extend({ op: z.literal('save'), id: feedbackId.optional(), details }),
  z.strictObject({
    op: z.literal('change'),
    id: feedbackId,
    status: entry.shape.status.exclude(['open']),
    resolution: resolution.optional(),
    reason: text.optional(),
  }),
]);
export type Review = z.infer<typeof review>;
export type Feedback = z.infer<typeof feedback>;
export type Evidence = Record<string, z.infer<typeof fingerprint>>;
export type Mutation = z.infer<typeof mutation>;
export const schemas = { feedback: z.toJSONSchema(feedback), review: z.toJSONSchema(review) };
