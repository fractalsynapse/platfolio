import { currentIngressBinding } from '../../../integrations/server/src/fleet/workspace-ingress.ts';
import { runnerCertificateAssignment } from '../../../integrations/server/src/fleet/certificate-renewals.ts';
import type { DnsProofScope } from './runner-dns-broker.ts';
import { randomUUID } from 'node:crypto';
import type { RunnerDnsChallengeAdapter, RunnerDnsChallengeRecord } from '../../../packages/contracts/src/runner-dns-challenge.ts';
import type { StoredRunnerDnsProof } from '../../../integrations/server/src/fleet/managed-server-runners.ts';
import type { serverRunnerState } from '../../../integrations/server/src/fleet/server-runner-state.ts';
import { runnerDocumentDigest, type RunnerSchemas as Model } from '../../../integrations/server/src/fleet/server-runner-wire.ts';

export type OpenRunnerDns = { owner: string; adapter: RunnerDnsChallengeAdapter; authoritative(record: RunnerDnsChallengeRecord): Promise<boolean> };
type UseRunnerDns = <T>(target: Model['ServerRunnerProfileTarget'], proof: DnsProofScope, use: (connection: OpenRunnerDns) => Promise<T>) => Promise<T | undefined>;

export function managedRunnerDns(ledger: ReturnType<typeof serverRunnerState>, use: UseRunnerDns) {
  return async (team: string, runnerId: string, input: Model['ServerRunnerDnsChallengeWrite'], requestKey: string, now = Date.now()) => {
    const recorded = await ledger.read(team);
    const runner = recorded.managed.runners[runnerId];
    const ingress = currentIngressBinding(recorded.managed, runnerId, input.installProfileDigest);
    const target = ingress?.target ?? runner?.target;
    if (!runner || !['ready', 'checking'].includes(runner.receipt.state) || target?.tls.mode !== 'dns_01' ||
        runner.receipt.bindingRevision !== input.bindingRevision ||
        !ingress && runner.receipt.installProfileDigest !== input.installProfileDigest) {
      return { status: 403 } as const;
    }
    const renewal = /^certificate-renewal:([a-f0-9-]{36}):[a-f0-9-]{36}$/.exec(requestKey)?.[1];
    if (requestKey.startsWith('certificate-renewal:') && !renewal) return { status: 403 } as const;
    const operation = async (connection: OpenRunnerDns) => {
      function result(proofId: string, state: Model['ServerRunnerDnsChallengeReceipt']['state']) {
        return { status: 200, body: { proofId, state, checkedAt: new Date(now).toISOString() } } as const;
      }
      function bound(proof: StoredRunnerDnsProof) {
        return proof.runnerId === runnerId && proof.bindingRevision === input.bindingRevision && proof.installProfileDigest === input.installProfileDigest;
      }
      if (input.action === 'present') {
        const idempotency = runnerDocumentDigest([runnerId, input.bindingRevision, requestKey]);
        const intent = runnerDocumentDigest(input);
        const reservation = await ledger.change(team, undefined, ({ managed }, at) => {
          if (renewal && runnerCertificateAssignment(managed, runnerId, at)?.assignmentId !== renewal) return;
          const current = managed.runners[runnerId]?.receipt;
          if (!current || current.bindingRevision !== input.bindingRevision || !['ready', 'checking'].includes(current.state) ||
              ingress && !currentIngressBinding(managed, runnerId, input.installProfileDigest)) return;
          const previous = Object.entries(managed.dnsProofs).find(([, proof]) => proof.requestDigest.startsWith(idempotency + '.'));
          if (previous) {
            const [id, proof] = previous;
            return proof.requestDigest === idempotency + '.' + intent && proof.state !== 'creating' ? { id, previous: proof } : undefined;
          }
          if (Object.values(managed.dnsProofs).filter(proof => bound(proof) && proof.state !== 'removed').length >= 5) return;
          const id = randomUUID();
          managed.dnsProofs[id] = { runnerId, bindingRevision: input.bindingRevision, installProfileDigest: input.installProfileDigest,
            requestDigest: idempotency + '.' + intent, state: 'creating' };
          return { id };
        });
        if (!reservation) return { status: 409 } as const;
        if ('previous' in reservation && reservation.previous) {
          return result(reservation.id, reservation.previous.state === 'removed' ? 'removed' : 'pending_propagation');
        }
        const record = await connection.adapter.present(input.challengeValue);
        if (record.owner !== connection.owner || record.value !== input.challengeValue) return { status: 503 } as const;
        await ledger.change(team, undefined, ({ managed }) => {
          const proof = managed.dnsProofs[reservation.id]!;
          proof.record = record;
          proof.state = 'present';
        });
        return result(reservation.id, 'pending_propagation');
      }

      const proof = recorded.managed.dnsProofs[input.proofId];
      if (!proof || !bound(proof) || !proof.record) return { status: 404 } as const;
      if (proof.state === 'removed') return result(input.proofId, 'removed');
      if (input.action === 'read') {
        const seen = await connection.adapter.observed(proof.record) && await connection.authoritative(proof.record);
        return result(input.proofId, seen ? 'observed' : 'pending_propagation');
      }
      await connection.adapter.remove(proof.record);
      await ledger.change(team, undefined, ({ managed }) => {
        managed.dnsProofs[input.proofId]!.state = 'removed';
      });
      return result(input.proofId, 'removed');
    };
    if (input.action !== 'present') {
      const stored = recorded.managed.dnsProofs[input.proofId];
      if (!stored || stored.runnerId !== runnerId || stored.bindingRevision !== input.bindingRevision ||
          stored.installProfileDigest !== input.installProfileDigest || !stored.record) return { status: 404 } as const;
      return await use(target, { record: stored.record }, operation) ?? { status: 412 } as const;
    }
    return await use(target, { value: input.challengeValue }, operation) ?? { status: 412 } as const;
  };
}
