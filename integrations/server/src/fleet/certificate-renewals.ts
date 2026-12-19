import { randomUUID } from 'node:crypto';
import type { ManagedServerRunners } from './managed-server-runners.ts';
import { runnerDocumentDigest, type RunnerSchemas as Model } from './server-runner-wire.ts';

type Scope = Model['ServerRunnerIssuerScope'];
type Certificate = Model['SharedServerFleetCertificate'];
type Heartbeat = Model['ServerRunnerProfileHeartbeat'];
type Assignment = Model['ServerRunnerCertificateRenewalAssignment'];
type Issue = Model['Issue'];
type Runner = ManagedServerRunners['runners'][string];

export const certificateRenewalAgent = 'Platfolio-Server-Runner/certificate-renewal-v1';
export const certificateWindow = 30 * 86_400_000;
export const certificateSnapshotLifetime = 900_000;
export const renewalBlocker: Issue = { code: 'precondition_failed', message: 'The certificate binding or its DNS policy changed. Open a new renewal review.' };

type Pin = { runnerId: string; bindingId: string; bindingRevision: number; profile: string; priorCertificateDigest: string; validUntil: string };
type Renewal = { spec: Assignment; pin: Pin; state: 'queued' | 'running' | 'renewed' | 'blocked'; blocker?: Issue; operationId: string };
type Batch = { targets: { pin: Pin; assignmentId?: string; blocker?: Issue }[] };
export type CertificateRenewals = { assignments: Record<string, Renewal>; operations: Record<string, Batch> };

function latest(state: ManagedServerRunners, runnerId: string) {
  return Object.values(state.certificateRenewals?.assignments ?? {}).reverse().find(row => row.pin.runnerId === runnerId);
}

function currentPolicy(state: ManagedServerRunners, row: Runner) {
  const target = row.target;
  return target.tlsPolicyRevision === (state.tls?.revision ?? 0) &&
    target.tlsOverrideRevision === (state.tlsOverrides[row.receipt.runnerId]?.revision ?? 0);
}

function sameBinding(row: Runner | undefined, pin: Pin): row is Runner {
  return !!row && (row.receipt.state === 'ready' || row.receipt.state === 'checking') &&
    row.receipt.bindingRevision === pin.bindingRevision && row.receipt.targetId === pin.bindingId &&
    row.receipt.installProfileDigest === pin.profile;
}

function eligibleGrant(row: Runner, choices: Model['ServerRunnerDnsChoice'][]) {
  const { tls } = row.target;
  return tls.mode === 'dns_01' && tls.credentialMode !== 'hub_oauth_bootstrap' && choices.some(choice =>
    choice.state === 'available' && choice.connectionId === tls.connectionId && choice.connectionRevision === tls.connectionRevision &&
    choice.releaseId === tls.dnsReleaseId && choice.bundleDigest === tls.bundleDigest &&
    choice.zones?.some(zone => zone.id === tls.zoneId && zone.name === tls.zoneName));
}

export function certificateSnapshot(state: ManagedServerRunners, scope: Scope, choices: Model['ServerRunnerDnsChoice'][], asOf: number, now: number) {
  const expiresThrough = asOf + certificateWindow;
  const items: Certificate[] = [];
  const targets: Pin[] = [];
  for (const [runnerId, row] of Object.entries(state.runners).sort(([a], [b]) => a.localeCompare(b))) {
    const { receipt, target, observed } = row;
    if (target.scope.installationRole !== scope.installationRole || target.scope.installationId !== scope.installationId ||
        target.scope.teamId !== scope.teamId || !receipt.bindingRevision || receipt.state === 'revoked' || receipt.state === 'rejected') continue;
    const leaf = observed?.tls;
    const expiration = Date.parse(leaf?.validUntil ?? '');
    const fresh = (row.receiptEvidenceAt ?? 0) >= now - 90_000 && Math.abs(Date.parse(leaf?.checkedAt ?? '') - now) <= 90_000;
    const verified = fresh && observed?.preflight.ingress === 'passed' && leaf?.certificateFingerprint && Number.isFinite(expiration);
    const status: Certificate['status'] = expiration <= asOf ? 'expired' : !verified ? 'unverified' : expiration <= expiresThrough ? 'expiring' : 'verified';
    const task = latest(state, runnerId);
    const assignment = task && sameBinding(row, task.pin) ? task : undefined;
    const dns = target.tls.mode === 'dns_01';
    let firstBlocker: Issue | undefined;
    let renewal: Certificate['renewal'] = dns ? scope.installationRole === 'hub' ? 'manual_hub' : 'automatic' : 'unmanaged';
    if (scope.installationRole === 'spoke' && dns && status !== 'verified') {
      if (status === 'expired') firstBlocker = { code: 'precondition_failed', message: 'The certificate expired. Check the runner’s certificate recovery and DNS connection.' };
      else if (!verified) firstBlocker = { code: 'precondition_failed', message: 'Wait for a fresh HTTPS observation from the runner.' };
      else if (!eligibleGrant(row, choices)) firstBlocker = { code: 'provider_unavailable', message: 'Review the saved DNS connection and its access to this zone.' };
      else if (!currentPolicy(state, row)) firstBlocker = renewalBlocker;
      else if (!row.certificateRenewalCapable) firstBlocker = { code: 'precondition_failed', message: 'Update this runner to make fleet renewal available.' };
      else if (leaf?.certificateFingerprint && leaf.validUntil) {
        targets.push({ runnerId, bindingId: receipt.targetId, bindingRevision: receipt.bindingRevision,
          profile: receipt.installProfileDigest, priorCertificateDigest: leaf.certificateFingerprint, validUntil: leaf.validUntil });
      }
    }
    if (assignment && ['queued', 'running'].includes(assignment.state)) {
      if (Date.parse(assignment.spec.expiresAt) > now) renewal = assignment.state;
      else firstBlocker ??= { code: 'provider_unavailable', message: 'The runner did not finish before the renewal assignment expired.' };
    }
    if (assignment?.state === 'renewed') renewal = 'renewed';
    if (assignment?.state === 'blocked') firstBlocker ??= assignment.blocker;
    firstBlocker ??= leaf?.firstBlocker;
    if (firstBlocker && renewal !== 'queued' && renewal !== 'running') renewal = 'blocked';
    items.push({ runnerId, bindingId: receipt.targetId, hostname: target.workspaceDomain, status, renewal,
      ...(leaf?.validUntil ? { validUntil: leaf.validUntil } : {}), ...(leaf?.checkedAt ? { observedAt: leaf.checkedAt } : {}),
      ...(firstBlocker ? { firstBlocker } : {}),
      ...(target.tls.mode === 'dns_01' ? { connectionId: target.tls.connectionId } : {}),
      ...(assignment ? { operationId: assignment.operationId } : {}) });
  }
  return { items, targets, snapshotDigest: runnerDocumentDigest([scope, asOf, targets]),
    asOf: new Date(asOf).toISOString(), expiresThrough: new Date(expiresThrough).toISOString() };
}

export function queueCertificateRenewals(state: ManagedServerRunners, operationId: string, targets: Pin[],
  choices: Model['ServerRunnerDnsChoice'][], now: number) {
  const journal = state.certificateRenewals ??= { assignments: {}, operations: {} };
  if (journal.operations[operationId]) return;
  journal.operations[operationId] = { targets: targets.map(pin => {
    const row = state.runners[pin.runnerId];
    if (!sameBinding(row, pin) || !currentPolicy(state, row) || !eligibleGrant(row, choices) || !row.certificateRenewalCapable) {
      return { pin, blocker: renewalBlocker };
    }
    const running = latest(state, pin.runnerId);
    if (running && runnerDocumentDigest(running.pin) === runnerDocumentDigest(pin) && Date.parse(running.spec.expiresAt) > now &&
        (running.state === 'queued' || running.state === 'running' || running.state === 'renewed')) return { pin, assignmentId: running.spec.assignmentId };
    if (servedReplacement(row.observed, pin, now)) return { pin };
    if (row.observed?.tls.certificateFingerprint !== pin.priorCertificateDigest || Date.parse(pin.validUntil) <= now) return { pin, blocker: renewalBlocker };
    const spec = { assignmentId: randomUUID(), bindingRevision: pin.bindingRevision, priorCertificateDigest: pin.priorCertificateDigest,
      expiresAt: new Date(now + 3_600_000).toISOString() };
    journal.assignments[spec.assignmentId] = { pin, spec, state: 'queued', operationId };
    return { pin, assignmentId: spec.assignmentId };
  }) };
}

function servedReplacement(input: Heartbeat | undefined, pin: Pin, now: number) {
  const leaf = input?.tls;
  return input?.preflight.ingress === 'passed' && leaf?.state === 'verified' && !!leaf.certificateFingerprint &&
    leaf.certificateFingerprint !== pin.priorCertificateDigest && Date.parse(leaf.validUntil ?? '') > Date.parse(pin.validUntil) &&
    Math.abs(Date.parse(leaf.checkedAt) - now) <= 90_000;
}

export function runnerCertificateAssignment(state: ManagedServerRunners, runnerId: string, now: number) {
  const row = state.runners[runnerId];
  const task = latest(state, runnerId);
  if (row?.target.scope.installationRole !== 'spoke' || !task || !sameBinding(row, task.pin) || !currentPolicy(state, row) ||
      Date.parse(task.spec.expiresAt) <= now || !['queued', 'running'].includes(task.state)) return;
  return task.spec;
}

export function observeCertificateRenewal(state: ManagedServerRunners, runnerId: string, heartbeat: Heartbeat, compatible: boolean, now: number) {
  const row = state.runners[runnerId];
  if (!row) return;
  row.certificateRenewalCapable = compatible;
  const task = latest(state, runnerId);
  if (!task || !runnerCertificateAssignment(state, runnerId, now)) return;
  const result = heartbeat.certificateRenewalResult;
  if (servedReplacement(heartbeat, task.pin, now)) {
    task.state = 'renewed';
  } else if (compatible && result?.assignmentId === task.spec.assignmentId) {
    task.state = result.state === 'blocked' ? 'blocked' : 'running';
    if (result.state === 'blocked') task.blocker = { code: 'provider_unavailable', message: 'The runner could not renew and verify the certificate.' };
  }
}

export function certificateOperation(state: ManagedServerRunners, id: string, now: number) {
  const journal = state.certificateRenewals;
  return journal?.operations[id]?.targets.map(target => {
    const task = target.assignmentId ? journal.assignments[target.assignmentId] : undefined;
    const blocker = target.blocker ?? task?.blocker ?? (task && task.state !== 'renewed' &&
      Date.parse(task.spec.expiresAt) <= now ? { code: 'provider_unavailable' as const, message: 'The certificate renewal assignment expired.' } : undefined);
    return { runnerId: target.pin.runnerId, state: blocker ? 'blocked' as const : task?.state ?? 'renewed', blocker };
  });
}
