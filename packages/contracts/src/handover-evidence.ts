import { createHash } from 'node:crypto';
import { z } from 'zod';
import { RegistryRepositorySchema } from './spoke-registry-key.ts';

const id = z.string().min(1).max(160);
const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const service = z.string().min(1).max(128);
const check = z.enum(['confirmed', 'not_applicable']);

const imageDigest = z.strictObject({ service, digest });
const ociReference = z.string().max(512).refine((value) => {
  const match = /^([a-z0-9][a-z0-9.-]*(?::[0-9]+)?)\/(.+)@(sha256:[a-f0-9]{64})$/.exec(value);
  return Boolean(match && RegistryRepositorySchema.safeParse(match[2]).success);
});
const image = imageDigest.extend({ sourceReference: ociReference.optional() }).refine(
  ({ digest, sourceReference }) => !sourceReference || sourceReference.endsWith('@' + digest),
);
const source = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('source'), commit: z.string().regex(/^[a-f0-9]{40,64}$/) }),
  z.strictObject({ kind: z.literal('release'), platformId: id, releaseId: id, version: id }),
]);

export const HandoverDetailsSchema = z.strictObject({
  recipientId: id, destination: z.string().trim().min(1).max(160), source,
  images: image.array().min(1).max(100), restorePointId: z.uuid().optional(), cutoff: z.iso.datetime().optional(),
}).refine(({ images, source }) => new Set(images.map((image) => image.service)).size === images.length &&
  images.every(({ sourceReference }) => Boolean(sourceReference) === (source.kind === 'source')));

export const HandoverDocumentNameSchema = z.enum([
  'compose.yaml', 'hosting.json', 'inputs.json', 'backup.json', 'dns.json', 'publisher-hosting.yaml',
]);
export const HandoverDocumentsSchema = z.strictObject({
  name: HandoverDocumentNameSchema, text: z.string().max(1_048_576),
}).array().min(5).max(6).refine((documents) => {
  const names = new Set(documents.map(({ name }) => name));
  return documents.length === names.size && HandoverDocumentNameSchema.options.slice(0, 5).every((name) => names.has(name));
});

export const HandoverSelectionSchema = z.strictObject({
  kind: z.literal('registry-handover'), installationId: id, appId: z.uuid(), environment: z.enum(['production', 'staging']),
  details: HandoverDetailsSchema, deploymentId: z.uuid(), deploymentRevision: z.number().int().nonnegative(),
  appliedDigest: digest, documentsDigest: digest,
});

export const HandoverVerificationSchema = z.strictObject({
  digest, destination: z.string().trim().min(1).max(160),
  checks: z.strictObject({ images: imageDigest.array().min(1).max(100), health: z.literal(true), data: check, identity: check, dependencies: check }),
});
export const HandoverRecordedSchema = HandoverVerificationSchema.extend({ recipientId: id, recordedAt: z.iso.datetime() });

export type HandoverSelection = z.infer<typeof HandoverSelectionSchema>;
export type HandoverDocuments = z.infer<typeof HandoverDocumentsSchema>;
export type HandoverVerification = z.infer<typeof HandoverVerificationSchema>;
export type HandoverRecorded = z.infer<typeof HandoverRecordedSchema>;

export const handoverDigest = (value: unknown) => 'sha256:' + createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function verifyHandoverChecks(selection: HandoverSelection, planDigest: string, verification: HandoverVerification) {
  const { checks } = verification;
  const { details } = selection;
  const actual = new Map(checks.images.map(({ service, digest }) => [service, digest]));
  return actual.size === checks.images.length && actual.size === details.images.length &&
    details.images.every(({ service, digest }) => actual.get(service) === digest) &&
    verification.digest === planDigest && details.destination === verification.destination &&
    Boolean(details.restorePointId) === (checks.data === 'confirmed');
}

export function sameHandoverCheck(recorded: HandoverRecorded, submitted: HandoverVerification) {
  const { recipientId: _recipient, recordedAt: _timestamp, ...record } = recorded;
  const stable = (value: HandoverVerification) => [
    value.digest, value.destination, value.checks.health, value.checks.data, value.checks.identity, value.checks.dependencies,
    [...value.checks.images].sort((a, b) => a.service.localeCompare(b.service)).map(({ service, digest }) => [service, digest]),
  ];
  return JSON.stringify(stable(record)) === JSON.stringify(stable(submitted));
}
