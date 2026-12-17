import { z } from 'zod';

const dnsName = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
export const runnerDnsZone = z.strictObject({
  id: z.string().min(1).max(160),
  name: z.string().max(253).regex(dnsName),
});
export const runnerDnsOwner = z.string().max(253).refine(value =>
  value.startsWith('_acme-challenge.') && dnsName.test(value.slice('_acme-challenge.'.length)),
);
export const runnerDnsValue = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export interface RunnerDnsBroker {
  request(path: string, action?: { method: 'POST'; body: Record<string, unknown> } | { method: 'DELETE' }): Promise<unknown>;
}

export interface RunnerDnsChallengeRecord {
  id: string;
  owner: string;
  value: string;
}

/** A provider receives one approved name and value through request-scoped broker authority. */
export interface RunnerDnsChallengeAdapter {
  present(value: string): Promise<RunnerDnsChallengeRecord>;
  observed(record: RunnerDnsChallengeRecord): Promise<boolean>;
  remove(record: RunnerDnsChallengeRecord): Promise<void>;
}

export interface RunnerDnsBinding {
  connectChallenge(input: {
    zone: z.infer<typeof runnerDnsZone>;
    owner: string;
    broker: RunnerDnsBroker;
  }): RunnerDnsChallengeAdapter;
}

export const runnerDnsConnectionId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/);
const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const endpoint = z.url().refine(value => {
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash;
});
export const runnerDnsVaultConfig = z.strictObject({ origin: endpoint, token: z.string().min(1).max(1024) });
export const runnerDnsVaultGrant = z.strictObject({
  id: runnerDnsConnectionId, releaseId: runnerDnsConnectionId, packageName: z.string().min(1).max(214), bundleDigest: digest, zone: runnerDnsZone,
  providerBase: endpoint, recordsPath: z.string().regex(/^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+$/),
  providerToken: z.string().min(1).max(1024),
  delegatedOwners: z.record(runnerDnsOwner, runnerDnsOwner).optional(),
});
export const runnerDnsVaultDocument = z.object({ data: z.object({ metadata: z.object({ version: z.number().int().positive() }),
  data: z.object({ grants: z.array(runnerDnsVaultGrant).max(100) }) }) });
export type RunnerDnsVaultGrant = z.infer<typeof runnerDnsVaultGrant>;
