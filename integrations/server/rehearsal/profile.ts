import { isAbsolute } from 'node:path';
import { z } from 'zod';

const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const pin = z.strictObject({ releaseId: z.string().min(1), proxy: digest, native: z.record(z.string(), digest) });
export const threeRunnerProfile = z.strictObject({
  driver: z.strictObject({ executable: z.string().refine(isAbsolute), args: z.array(z.string()).max(32) }),
  fixture: z.record(z.string(), z.unknown()),
  nodes: z.array(z.strictObject({ id: z.string().min(1), target: z.string().min(1), settings: z.record(z.string(), z.unknown()) })).length(3),
  baseline: pin,
  candidate: pin,
  probe: z.strictObject({ url: z.url(), dnsServer: z.ipv4().optional(), dnsPort: z.number().int().min(1).max(65535).optional(), caFile: z.string().refine(isAbsolute), expectStatus: z.number().int().min(200).max(499),
    bodyContains: z.string().min(1).max(200), intervalMs: z.number().int().min(100), deadlineMs: z.number().int().positive(),
    timeoutMs: z.number().int().positive(), maxOutageMs: z.number().int().min(0), sustainedMs: z.number().int().positive() }),
  cleanup: z.enum(['always', 'after_success']),
  evidenceDir: z.string().refine(isAbsolute),
});
export const threeRunnerStatus = z.strictObject({
  scope: z.literal('disposable'),
  workspacePin: digest,
  operationId: z.string().min(1),
  activeGateway: z.string().min(1).nullable(),
  phase: z.enum(['ready', 'applying', 'checking', 'blocked', 'rolled_back', 'queued']),
  privatePackageReads: z.number().int().nonnegative().optional(),
  runners: z.array(z.discriminatedUnion('ready', [
    z.strictObject({ id: z.string().min(1), ready: z.literal(true), native: digest, proxy: digest, releaseId: z.string().min(1) }),
    z.strictObject({ id: z.string().min(1), ready: z.literal(false), native: digest.optional(), proxy: digest.optional(),
      releaseId: z.string().min(1).optional() }),
  ])).length(3),
});

export type ThreeRunnerStatus = z.infer<typeof threeRunnerStatus>;
export type RehearsalRelease = z.infer<typeof pin>;
