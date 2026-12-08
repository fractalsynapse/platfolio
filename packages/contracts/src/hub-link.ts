import type { HubSignInTrust } from './persistence.ts';

type LinkAttempt = HubSignInTrust & { state: string; verifier: string; key: string };
export type HubLinkContinuation = { id: string; personId: string; key: string; expiresAt: string; attempt?: LinkAttempt };
export interface HubLinkRecords {
  reserveHubLink(input: HubLinkContinuation, now: string): Promise<HubLinkContinuation | undefined>;
  prepareHubLink(id: string, personId: string, attempt: LinkAttempt, now: string): Promise<HubLinkContinuation | undefined>;
  takeHubLink(state: string, personId: string, issuer: string, now: string): Promise<HubLinkContinuation | undefined>;
}
