import { createHash } from 'node:crypto';

const bootstrapAccessMs = 5 * 60_000;

/** Bound a credential or approval handoff to the time of its authorized action. */
export function bootstrapAccessExpiry(now: number) {
  return new Date(now + bootstrapAccessMs).toISOString();
}

export function bootstrapDisclosureDigest(spokeId: string, personId: string, requestKey: string) {
  return createHash('sha256').update(JSON.stringify([spokeId, personId, requestKey])).digest('hex');
}
