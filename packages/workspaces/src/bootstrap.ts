import { createHash } from 'node:crypto';

const recentAuthenticationMs = 5 * 60_000;

/** Token refresh extends the session, while the issuer's original sign-in time bounds this action. */
export function bootstrapDisclosureExpiry(authenticatedAt: string | undefined, now: number) {
  const authenticated = Date.parse(authenticatedAt ?? '');
  if (!Number.isFinite(authenticated) || authenticated > now || now - authenticated >= recentAuthenticationMs) return;
  return new Date(authenticated + recentAuthenticationMs).toISOString();
}

export function bootstrapDisclosureDigest(spokeId: string, personId: string, requestKey: string) {
  return createHash('sha256').update(JSON.stringify([spokeId, personId, requestKey])).digest('hex');
}
