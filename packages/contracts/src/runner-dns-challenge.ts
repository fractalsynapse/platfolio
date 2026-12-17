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
