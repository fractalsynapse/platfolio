import { currentIngressBinding } from '../../../integrations/server/src/fleet/workspace-ingress.ts';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { KernelContext } from '@platfolio/kernel';
import { bootstrapDisclosureExpiry } from '@platfolio/workspaces/bootstrap';
import type { ManagedServerRunners } from '../../../integrations/server/src/fleet/managed-server-runners.ts';
import type { serverRunnerState } from '../../../integrations/server/src/fleet/server-runner-state.ts';
import { missing, stamp, stale } from '../../../integrations/server/src/fleet/server-runner-state.ts';
import { runnerDocumentDigest, type RunnerSchemas as Model } from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import type { cloudflareRunnerOAuth } from './cloudflare-runner-oauth.ts';
import { integrationCallback } from './integration-callback.ts';
import type { OpenRunnerDns } from './managed-runner-dns.ts';
import { identifyOperator, type Operator } from './operator.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import type { DnsProofScope } from './runner-dns-broker.ts';
import { runnerTlsPreferenceAvailable, type runnerDnsRuntime } from './runner-dns-runtime.ts';

type Target = Model['ServerRunnerProfileTarget'];
type Address = { teamId: string; rolloutId: string; targetId: string };
type Start = Model['ServerRunnerDnsAuthorizationStart'];
type Status = Model['ServerRunnerDnsAuthorization'];
type Provider = ReturnType<typeof cloudflareRunnerOAuth>;
type Connection = NonNullable<Awaited<ReturnType<Provider['resolve']>>>;
type Attempt = {
  id: string; address: Address; intent: Start['intent']; session: string; actor: string; destination: string;
  stamp: string; runnerId: string; installProfileDigest: string; bindingRevision: number; certificateUntil?: string;
  expires: number; revision: number; connection: Connection; target: Target; request: string;
  presentedProof?: string;
  pending?: { verifier: string; state: string; href: string };
  token?: string;
  closing?: boolean;
  work?: Promise<unknown>;
  timer?: ReturnType<typeof setTimeout>;
};
const maxAge = 15 * 60_000;
const inactive = (message: string): Status => ({ state: 'authorization_required', firstBlocker: { code: 'verification_required', message } });
const addressKey = ({ teamId, rolloutId, targetId }: Address) => JSON.stringify([teamId, rolloutId, targetId]);

function session(operator: Operator) {
  const { clientId, issuer, subject, sessionId } = operator.claims;
  if (clientId === 'platfolio-web' && sessionId) return runnerDocumentDigest([issuer, clientId, subject, sessionId]);
}

function lookup(state: ManagedServerRunners, address: Address) {
  const rollout = state.rollouts[address.rolloutId];
  const row = rollout?.targets.find(entry => entry.target.targetId === address.targetId);
  const runner = row?.runnerId && state.runners[row.runnerId];
  const ingress = row?.target.workspaceIngressRevision && row.runnerId && currentIngressBinding(state, row.runnerId, row.installProfileDigest);
  if (!rollout || !row || !runner || row.target.scope.teamId !== address.teamId ||
      row.target.tls.mode !== 'dns_01' || row.target.tls.credentialMode !== 'hub_oauth_bootstrap' || !row.target.challengeOwner ||
      (row.target.workspaceIngressRevision ? !ingress || ingress.rolloutId !== rollout.id :
        runner.receipt.targetId !== address.targetId || runnerDocumentDigest(row.target) !== runnerDocumentDigest(runner.target))) return;
  return { rollout, row, runner, policy: row.target.tls, owner: row.target.challengeOwner,
    profileDigest: ingress ? ingress.profile.installProfileDigest : runner.receipt.installProfileDigest };
}

type Binding = NonNullable<ReturnType<typeof lookup>>;
function bindingStamp(binding: Binding) {
  const { runner, row } = binding;
  return runnerDocumentDigest([row.target, runner.key, runner.receipt.bindingRevision, binding.profileDigest]);
}

function admissible(binding: Binding, intent: Start['intent']) {
  if (intent === 'clean_up') return true;
  const { rollout, row, runner } = binding;
  if (!['checking', 'ready'].includes(runner.receipt.state) || ['paused', 'cancelled'].includes(rollout.state)) return false;
  return row.state === 'ready' || rollout.waves[rollout.currentWave - 1]?.includes(row.target.label);
}

function proofs(state: ManagedServerRunners, pin: Pick<Attempt, 'runnerId' | 'installProfileDigest' | 'bindingRevision'>) {
  return Object.entries(state.dnsProofs).filter(([, proof]) => proof.runnerId === pin.runnerId &&
    proof.bindingRevision === pin.bindingRevision && proof.installProfileDigest === pin.installProfileDigest && proof.state !== 'removed');
}

export function managedRunnerDnsOAuth(contract: ProductContract, context: KernelContext, ledger: ReturnType<typeof serverRunnerState>,
  site: string, provider: Provider, runtime: ReturnType<typeof runnerDnsRuntime>,
  dnsChoices: (scope: Model['ServerRunnerIssuerScope']) => Promise<Model['ServerRunnerDnsChoice'][]>, clock = Date.now) {
  const active = new Map<string, Attempt>();
  const returns = new Map<string, Attempt>();
  const denied = { status: 403, code: 'verification_required', reason: 'Confirm your sign-in to authorize runner DNS.' } as const;
  const available = async (target: Target) => runnerTlsPreferenceAvailable(
    await dnsChoices(target.scope), target.scope.installationRole, target.tls,
  );

  async function save(attempt: Attempt, status: Status, expected?: Status['state']) {
    return ledger.change(attempt.address.teamId, undefined, ({ managed }) => {
      const current = lookup(managed, attempt.address)?.row;
      if (!current || current.dnsAuthorization?.attemptId !== attempt.id || expected && current.dnsAuthorization.state !== expected) return;
      current.dnsAuthorization = { ...status, attemptId: attempt.id };
      return current.dnsAuthorization;
    });
  }

  async function retire(attempt: Attempt, state: 'expired' | 'cancelled' | 'consumed', clean: boolean, blocker?: Status['firstBlocker']) {
    if (attempt.closing) return;
    attempt.closing = true;
    clearTimeout(attempt.timer);
    if (attempt.pending) returns.delete(attempt.pending.state);
    delete attempt.pending;
    const heldToken = attempt.token;
    if (!clean) delete attempt.token;
    try {
      await attempt.work?.catch(() => undefined);
      const team = attempt.address.teamId;
      const current = await ledger.read(team);
      if (clean && attempt.token && await available(attempt.target)) {
        for (const [id, proof] of proofs(current.managed, attempt)) {
          if (!proof.record || proof.record.owner !== attempt.connection.owner || !attempt.token || attempt.expires <= clock()) continue;
          const removed = await runtime(attempt.target, { record: proof.record }, async ({ adapter }) => {
            await adapter.remove(proof.record!);
            return true;
          }, async () => attempt.connection.broker({ record: proof.record! }, () => attempt.expires > clock() ? attempt.token : undefined))
            .catch(() => false);
          if (removed) await ledger.change(team, undefined, ({ managed }) => {
            if (managed.dnsProofs[id]) managed.dnsProofs[id].state = 'removed';
          });
        }
      }
      const remaining = proofs((await ledger.read(team)).managed, attempt);
      return await save(attempt, remaining.length ? { state: 'cleanup_pending',
        firstBlocker: { code: 'verification_required', message: remaining.some(([, proof]) => proof.record)
          ? 'Authorize DNS cleanup for the remaining challenge records.'
          : 'Check the reviewed challenge name in Cloudflare. The provider did not identify the record from an interrupted write.' } } :
        { state, ...(blocker ? { firstBlocker: blocker } : {}) });
    } finally {
      delete attempt.token;
      if (active.get(addressKey(attempt.address)) === attempt) active.delete(addressKey(attempt.address));
      if (heldToken) await attempt.connection.revoke(heldToken);
    }
  }

  function schedule(attempt: Attempt) {
    clearTimeout(attempt.timer);
    attempt.timer = setTimeout(() => { void retire(attempt, 'expired', false).catch(() => undefined); }, Math.max(0, attempt.expires - clock()));
    attempt.timer.unref();
  }

  async function owned(address: Address, operator: Operator) {
    const membership = await context.store.getTeamMember(address.teamId, operator.person.id);
    return membership.ok && membership.value.role === 'owner';
  }

  const start = bindProtectedOperation(contract, context, 'beginServerRunnerDnsAuthorization', async ({ path, body, headers, operator }) => {
    const browser = session(operator);
    if (!browser || !bootstrapDisclosureExpiry(operator.claims.authenticatedAt, clock())) return denied;
    const address = { teamId: String(path.teamId), rolloutId: String(path.rolloutId), targetId: String(path.targetId) };
    if (!await owned(address, operator)) return missing;
    const input = body as Start;
    const snapshot = (await ledger.read(address.teamId)).managed;
    const checked = lookup(snapshot, address);
    if (!checked) return missing;
    if (!admissible(checked, input.intent) || checked.rollout.revision !== input.expectedRolloutRevision ||
        checked.profileDigest !== input.expectedInstallProfileDigest) return stale;
    const team = await context.store.getTeam(address.teamId);
    const connection = await provider.resolve(address.teamId, checked.policy, checked.owner);
    if (!team.ok || !connection || !await available(checked.row.target)) return { status: 422, reason: 'Choose an active Marketplace DNS connection.' };
    const key = addressKey(address);
    const request = runnerDocumentDigest([headers.get('Idempotency-Key'), browser, address, input]);
    const previous = active.get(key);
    if (previous) {
      if (previous.pending && previous.request === request && previous.expires > clock() && !previous.closing) {
        return { status: 200, body: { id: previous.id, href: previous.pending.href, expiresAt: stamp(previous.expires) } };
      }
      return { status: 409, reason: 'Finish or cancel the current DNS authorization.' };
    }
    if (active.size >= 100) return { status: 429 };
    const id = randomUUID();
    const verifier = randomBytes(32).toString('base64url');
    const state = 'runner-dns.' + randomBytes(32).toString('base64url');
    const href = connection.authorize(state, createHash('sha256').update(verifier).digest('base64url'));
    const residual = input.intent === 'clean_up' ? Object.values(snapshot.dnsProofs).find(proof =>
      proof.runnerId === checked.runner.receipt.runnerId && proof.installProfileDigest === input.expectedInstallProfileDigest &&
      proof.state !== 'removed' && proof.record?.owner === connection.owner) : undefined;
    const pin = { runnerId: checked.runner.receipt.runnerId, installProfileDigest: input.expectedInstallProfileDigest,
      bindingRevision: residual?.bindingRevision ?? checked.runner.receipt.bindingRevision ?? 0 };
    if (!pin.bindingRevision) return stale;
    const attempt: Attempt = { id, address, intent: input.intent, session: browser, actor: operator.person.id,
      stamp: bindingStamp(checked), ...pin, revision: checked.rollout.revision, target: checked.row.target, connection, request,
      ...(checked.row.tls?.validUntil ? { certificateUntil: checked.row.tls.validUntil } : {}),
      expires: clock() + maxAge, pending: { verifier, state, href },
      destination: '/dashboard/teams/' + encodeURIComponent(team.value.name) + '/connections/server-runners/rollouts/' +
        encodeURIComponent(address.rolloutId) + '/targets/' + encodeURIComponent(address.targetId) };
    active.set(key, attempt);
    let persisted = false;
    try {
      const saved = await ledger.change(address.teamId, operator.person.id, ({ managed }, now) => {
        const current = lookup(managed, address);
        if (!current || bindingStamp(current) !== attempt.stamp || current.rollout.revision !== attempt.revision) return;
        const prior = current.row.dnsAuthorization;
        if (prior?.expiresAt && Date.parse(prior.expiresAt) > now && prior.attemptId &&
            ['awaiting_consent', 'authorized'].includes(prior.state)) return;
        const remaining = proofs(managed, pin);
        if (input.intent === 'clean_up' ? !remaining.some(([, proof]) => proof.record) : remaining.length > 0) return;
        current.row.dnsAuthorization = { state: 'awaiting_consent', attemptId: id, expiresAt: stamp(attempt.expires) };
        return true;
      });
      if (!saved) return { status: 409, reason: 'Reload this target and resolve any pending DNS cleanup.' };
      persisted = true;
      returns.set(state, attempt);
      schedule(attempt);
      return { status: 200, body: { id, href, expiresAt: stamp(attempt.expires) } };
    } finally {
      if (!persisted) active.delete(key);
    }
  });

  const callback = integrationCallback(contract, site, 'cloudflare', async (query, request) => {
    const attempt = returns.get(query.state);
    const pending = attempt?.pending;
    if (!attempt || !pending || attempt.expires <= clock() || query.issuer && query.issuer !== provider.issuer) return;
    const identity = await identifyOperator(context, request);
    if (identity.status !== 200 || identity.operator.person.id !== attempt.actor || session(identity.operator) !== attempt.session ||
        !await owned(attempt.address, identity.operator)) return;
    if (returns.get(query.state) !== attempt) return;
    returns.delete(query.state);
    delete attempt.pending;
    const stillCurrent = async () => {
      const current = lookup((await ledger.read(attempt.address.teamId)).managed, attempt.address);
      return Boolean(current && current.rollout.revision === attempt.revision && bindingStamp(current) === attempt.stamp &&
        current.row.dnsAuthorization?.attemptId === attempt.id && admissible(current, attempt.intent) &&
        await available(attempt.target) && !attempt.closing && attempt.expires > clock());
    };
    try {
      if (query.code && !query.error && await stillCurrent()) {
        const grant = await attempt.connection.exchange(query.code, pending.verifier).catch(() => undefined);
        if (grant) {
          if (await stillCurrent()) {
            attempt.expires = Math.min(attempt.expires, grant.expires);
            if (attempt.expires > clock()) {
              attempt.token = grant.token;
              const authorized = await save(attempt, { state: 'authorized', expiresAt: stamp(attempt.expires) }, 'awaiting_consent');
              if (authorized && !attempt.closing) {
                schedule(attempt);
                if (attempt.intent === 'clean_up') await retire(attempt, 'consumed', true);
                return attempt.destination;
              }
            }
          }
          await attempt.connection.revoke(grant.token);
        }
      }
    } catch { /* Expose only the sanitized decision on the originating target. */ }
    await retire(attempt, 'cancelled', false, { code: 'verification_required',
      message: query.error ? 'Cloudflare did not grant consent. Authorize the reviewed account and zone again.' :
        'Cloudflare access could not be verified for this account and zone. Check the consent and the Marketplace DNS pin.' });
    return attempt.destination;
  });

  const cancel = bindProtectedOperation(contract, context, 'cancelServerRunnerDnsAuthorization', async ({ path, body, operator }) => {
    if (!session(operator) || !bootstrapDisclosureExpiry(operator.claims.authenticatedAt, clock())) return denied;
    const address = { teamId: String(path.teamId), rolloutId: String(path.rolloutId), targetId: String(path.targetId) };
    if (!await owned(address, operator)) return missing;
    const expected = (body as { expectedAttemptId: string }).expectedAttemptId;
    const attempt = active.get(addressKey(address));
    if (attempt?.id === expected && attempt.closing) return { status: 409, reason: 'DNS cleanup is in progress.' };
    if (attempt?.id === expected) {
      const result = await retire(attempt, 'cancelled', true);
      return result ? { status: 200, body: result } : stale;
    }
    const snapshot = (await ledger.read(address.teamId)).managed;
    const latest = lookup(snapshot, address)?.row.dnsAuthorization;
    if (latest?.attemptId !== expected) return stale;
    if (['cancelled', 'consumed', 'cleanup_pending'].includes(latest.state)) return { status: 200, body: latest };
    const saved = await ledger.change(address.teamId, operator.person.id, ({ managed }) => {
      const binding = lookup(managed, address);
      if (!binding || binding.row.dnsAuthorization?.attemptId !== expected) return;
      const pending = Object.values(managed.dnsProofs).some(proof => proof.runnerId === binding.runner.receipt.runnerId &&
          proof.installProfileDigest === binding.profileDigest && proof.state !== 'removed');
      binding.row.dnsAuthorization = { state: pending ? 'cleanup_pending' : 'cancelled', attemptId: expected };
      return binding.row.dnsAuthorization;
    });
    return saved ? { status: 200, body: saved } : stale;
  });

  return {
    routes: [start, cancel], callback,
    view(state: ManagedServerRunners, rollout: Model['ServerRunnerRollout']) {
      return { ...rollout, targets: rollout.targets.map(row => {
        if (row.target.tls.mode !== 'dns_01' || row.target.tls.credentialMode !== 'hub_oauth_bootstrap') return row;
        const address = { teamId: row.target.scope.teamId, rolloutId: rollout.id, targetId: row.target.targetId };
        const attempt = active.get(addressKey(address));
        const status = row.dnsAuthorization;
        if (!status) return { ...row, dnsAuthorization: inactive(row.installProfileDigest
          ? 'Authorize DNS for this server to start the certificate check.'
          : 'Approve the runner fingerprint before authorizing DNS.') };
        if (['authorized', 'awaiting_consent'].includes(status.state) && (!attempt || attempt.expires <= clock())) {
          const pending = row.runnerId && Object.values(state.dnsProofs).some(proof => proof.runnerId === row.runnerId && proof.installProfileDigest === row.installProfileDigest && proof.state !== 'removed');
          return { ...row, dnsAuthorization: { state: pending ? 'cleanup_pending' as const : 'expired' as const,
            ...(status.attemptId ? { attemptId: status.attemptId } : {}) } };
        }
        return row;
      }) };
    },
    async use<T>(target: Target, proof: DnsProofScope, action: (connection: OpenRunnerDns) => Promise<T>) {
      const attempt = [...active.values()].find(entry => entry.address.teamId === target.scope.teamId &&
        entry.address.targetId === target.targetId && runnerDocumentDigest(entry.target) === runnerDocumentDigest(target));
      if (!attempt?.token || attempt.closing || attempt.work || attempt.intent !== 'issue_certificate' || attempt.expires <= clock()) return;
      const current = lookup((await ledger.read(target.scope.teamId)).managed, attempt.address);
      const member = await context.store.getTeamMember(target.scope.teamId, attempt.actor);
      if (!current || !admissible(current, attempt.intent) || bindingStamp(current) !== attempt.stamp ||
          current.row.dnsAuthorization?.attemptId !== attempt.id || !member.ok || member.value.role !== 'owner' || !await available(target)) {
        await retire(attempt, 'cancelled', false);
        return;
      }
      if (attempt.work || attempt.closing || !attempt.token || attempt.expires <= clock() ||
          proof.record && proof.record.owner !== attempt.connection.owner) return;
      const work = runtime(target, proof, action, async () =>
        attempt.connection.broker(proof, () => !attempt.closing && attempt.expires > clock() ? attempt.token : undefined));
      attempt.work = work;
      try {
        const result = await work;
        if (!proof.record && result && typeof result === 'object' && 'body' in result && result.body &&
            typeof result.body === 'object' && 'proofId' in result.body && typeof result.body.proofId === 'string') {
          attempt.presentedProof = result.body.proofId;
        }
        return result;
      } finally { delete attempt.work; }
    },
    async observed(team: string, runnerId: string) {
      const attempts = [...active.values()].filter(entry => entry.address.teamId === team && entry.runnerId === runnerId && entry.token && !entry.closing);
      if (!attempts.length) return;
      const { managed } = await ledger.read(team);
      for (const attempt of attempts) {
        const current = lookup(managed, attempt.address);
        if (current?.row.target.workspaceIngressRevision) {
          const proxy = managed.sharedFleet?.observations[runnerId]?.proxy;
          const challenge = attempt.presentedProof && managed.dnsProofs[attempt.presentedProof];
          if (proxy?.workspaceIngress?.revision === current.row.target.workspaceIngressRevision &&
              proxy.workspaceIngress.https === 'verified' && challenge && challenge.state === 'removed' &&
              Date.parse(proxy.observedAt) > attempt.expires - maxAge) await retire(attempt, 'consumed', true);
          continue;
        }
        const tls = current?.runner.observed?.tls;
        if (current?.runner.receipt.state === 'ready' && tls?.state === 'verified' && tls.validUntil && tls.validUntil !== attempt.certificateUntil) {
          await retire(attempt, 'consumed', true);
        }
      }
    },
    async revoke(team: string, runnerId: string) {
      const attempt = [...active.values()].find(entry => entry.address.teamId === team && entry.runnerId === runnerId);
      if (attempt) await retire(attempt, 'cancelled', true);
    },
    async close() {
      await Promise.allSettled([...active.values()].map(attempt => retire(attempt, 'expired', false)));
    },
  };
}
