import { randomBytes, randomUUID, verify } from 'node:crypto';
import type { Store } from '@platfolio/contracts';
import { runnerDigest, runnerDocumentDigest, runnerFingerprint, runnerPublicKey, type RunnerSchemas as Model } from './server-runner-wire.ts';
import type { RunnerWork } from './server-runner-jobs.ts';
import { managedCredentialDigests, managedServerRunners, type ManagedServerRunners } from './managed-server-runners.ts';

type Failure = { status: 401 | 403 | 404 | 409 | 412 | 422 | 429 | 503; reason?: string; code?: 'verification_required' | 'idempotency_conflict' };
export type RunnerResult<T> = Failure | { status: 200 | 201 | 202; body: T };
export type RunnerRecord = {
  key: string;
  registration: Model['ServerRunnerRegistration'];
  runner?: Model['ServerRunner'];
};
type Challenge = { expiresAt: number; salt: string; input: Model['ServerRunnerEnrollmentRequest'] };
type Setup = { revision: number; verifier: string; expiresAt: number; challenges: Record<string, Challenge> };
type Redemption = { expiresAt: number; input: string; receipt: Model['ServerRunnerRegistrationReceipt'] };
export type RunnerLedger = {
  setup?: Setup;
  managed: ManagedServerRunners;
  redeemed: Record<string, Redemption>;
  runners: Record<string, RunnerRecord>;
  jobs: Record<string, RunnerWork>;
  revocations: Record<string, { actor: string; reason: string; at: string; bindingRevision: number }>;
  nonces: Record<string, number>;
  requests: Record<string, { digest: string; expiresAt: number; reply?: unknown }>;
};
type ReadProof = { claims: { sub: string; jti: string; exp: number } };
export const stamp = (time: number) => new Date(time).toISOString();
export const missing = { status: 404 } as const;
export const stale = { status: 412 } as const;
const denied = { status: 401 } as const;
const conflict = { status: 409, code: 'idempotency_conflict' } as const;
const expiry = 15 * 60_000;

export function runnerLedger(document: unknown): RunnerLedger {
  const saved = document as Partial<RunnerLedger> | undefined;
  return { redeemed: {}, runners: {}, jobs: {}, revocations: {}, nonces: {}, requests: {}, ...saved, managed: managedServerRunners(saved?.managed) };
}

function preflightPassed(value: Model['ServerRunnerPreflight']) {
  return Object.values(value).every(check => check === 'passed');
}

export function presentRunner(runner: Model['ServerRunner'], now: number): Model['ServerRunner'] {
  if (runner.state === 'revoked' || !runner.lastHeartbeatAt) return runner;
  if (now - Date.parse(runner.lastHeartbeatAt) >= 120_000) return { ...runner, state: 'offline', canLaunch: false,
    blockers: [{ code: 'service_unreachable', message: 'Check the systemd service and outbound HTTPS from the server.' }] };
  return runner;
}

export function serverRunnerState(store: Store['serverRunners'], hubId: string, hub: string, api: string, clock = Date.now) {
  const scope = (teamId: string) => ({ hubId, teamId });
  const read = async (team: string) => runnerLedger(await store.read(hubId, team));

  async function change<T>(team: string, owner: string | undefined, action: (ledger: RunnerLedger, now: number) => T) {
    return store.change(hubId, team, owner, document => {
      const ledger = runnerLedger(document);
      const now = clock();
      for (const [id, value] of Object.entries(ledger.redeemed)) if (value.expiresAt <= now) delete ledger.redeemed[id];
      for (const [id, expiresAt] of Object.entries(ledger.nonces)) if (expiresAt <= now) delete ledger.nonces[id];
      for (const [id, value] of Object.entries(ledger.requests)) if (value.expiresAt <= now) delete ledger.requests[id];
      const result = action(ledger, now);
      return { result, document: ledger,
        codeDigests: [...managedCredentialDigests(ledger.managed, now), ...Object.keys(ledger.redeemed), ...(ledger.setup && ledger.setup.expiresAt > now ? [ledger.setup.verifier] : [])] };
    });
  }

  function setupView(team: string, teamName: string, current: Setup | undefined, used: boolean, now: number): Model['ServerRunnerSetup'] {
    return { scope: scope(team), teamName, hub, api, bootstrapScript: hub + '/install/server-runner.sh', revision: current?.revision ?? 0,
      state: !current ? 'none' : current.expiresAt <= now ? 'expired' : used ? 'used' : 'available',
      ...(current ? { expiresAt: stamp(current.expiresAt) } : {}) };
  }

  function challengeBytes(team: string, id: string, challenge: Challenge, revision: number) {
    return Buffer.from(JSON.stringify(['platfolio-server-runner-enrollment-v1', api, scope(team), id, stamp(challenge.expiresAt),
      challenge.salt, revision, challenge.input.signingPublicKey, runnerDocumentDigest(challenge.input)]));
  }

  return {
    read, change,
    async setup(team: string, name: string) {
      const ledger = await read(team);
      return setupView(team, name, ledger.setup, Boolean(ledger.setup && ledger.redeemed[ledger.setup.verifier]), clock());
    },
    async issue(team: string, name: string, owner: string, revision: number, requestKey: string): Promise<RunnerResult<Model['ServerRunnerSetupCode']>> {
      return await change(team, owner, (ledger, now) => {
        const key = runnerDocumentDigest(['issue', owner, requestKey]);
        const previous = ledger.requests[key];
        if (previous) return previous.digest === String(revision)
          ? { status: 409, code: 'verification_required', reason: 'Reset the code to make a new copy available.' } as const : conflict;
        if (revision !== (ledger.setup?.revision ?? 0)) return stale;
        const code = randomBytes(32).toString('base64url');
        ledger.setup = { revision: revision + 1, verifier: runnerDigest(code), expiresAt: now + expiry, challenges: {} };
        ledger.requests[key] = { expiresAt: now + expiry, digest: String(revision) };
        return { status: 201, body: { setup: setupView(team, name, ledger.setup, false, now), code } } as const;
      }) ?? missing;
    },
    async challenge(code: string, input: Model['ServerRunnerEnrollmentRequest'], teamName: (team: string) => Promise<string | undefined>):
      Promise<RunnerResult<Model['ServerRunnerEnrollmentChallenge']>> {
      const verifier = runnerDigest(code);
      const team = await store.teamForCode(hubId, verifier);
      const name = team && await teamName(team);
      if (!team || !name) return denied;
      runnerPublicKey(input.signingPublicKey);
      return await change(team, undefined, (ledger, now) => {
        const setup = ledger.setup;
        if (!setup || setup.verifier !== verifier || setup.expiresAt <= now || ledger.redeemed[verifier]) return denied;
        for (const [id, challenge] of Object.entries(setup.challenges)) if (challenge.expiresAt <= now) delete setup.challenges[id];
        if (Object.keys(setup.challenges).length >= 5) return { status: 429 } as const;
        const id = randomUUID();
        const challenge: Challenge = { input, expiresAt: Math.min(setup.expiresAt, now + 120_000), salt: randomBytes(32).toString('base64url') };
        setup.challenges[id] = challenge;
        return { status: 201, body: { id, scope: scope(team), teamName: name, expiresAt: stamp(challenge.expiresAt),
          signingBytes: challengeBytes(team, id, challenge, setup.revision).toString('base64url') } } as const;
      }) ?? denied;
    },
    async register(code: string, input: Model['ServerRunnerEnrollmentProof'], requestKey: string): Promise<RunnerResult<Model['ServerRunnerRegistrationReceipt']>> {
      const verifier = runnerDigest(code);
      const team = await store.teamForCode(hubId, verifier);
      if (!team) return denied;
      return await change(team, undefined, (ledger, now) => {
        const intent = runnerDocumentDigest([input, requestKey]);
        const replay = ledger.redeemed[verifier];
        if (replay) return replay.input === intent ? { status: 201, body: replay.receipt } as const : conflict;
        const setup = ledger.setup;
        const challenge = setup?.challenges[input.challengeId];
        if (!setup || setup.verifier !== verifier || !challenge || challenge.expiresAt <= now) return denied;
        const key = challenge.input.signingPublicKey;
        const signature = Buffer.from(input.signature, 'base64url');
        if (signature.length !== 64 || signature.toString('base64url') !== input.signature ||
            !verify(null, challengeBytes(team, input.challengeId, challenge, setup.revision), runnerPublicKey(key), signature)) return denied;
        const sameKey = Object.values(ledger.runners).filter(row => row.key === key);
        const pending = sameKey.find(row => row.registration.state === 'pending');
        if (pending && runnerDocumentDigest(pending.registration.host) === runnerDocumentDigest(challenge.input.host)) {
          const receipt = runnerReceipt(pending);
          ledger.redeemed[verifier] = { expiresAt: setup.expiresAt, input: intent, receipt };
          setup.challenges = {};
          return { status: 201, body: receipt } as const;
        }
        if (sameKey.some(row => row.registration.state === 'pending' || row.runner?.state === 'revoked')) {
          return { status: 409, reason: 'Generate a new runner identity before registering this server.' } as const;
        }
        if (Object.values(ledger.runners).some(row => row.key === key && row.runner)) return { status: 409, reason: 'This identity is already approved.' } as const;
        const runnerId = randomUUID();
        const review = { runnerId, scope: scope(team), keyFingerprint: runnerFingerprint(key), submittedAt: stamp(now),
          state: 'pending' as const, host: challenge.input.host, preflight: challenge.input.preflight };
        ledger.runners[runnerId] = { key, registration: { ...review, reviewDigest: runnerDocumentDigest(review) } };
        const receipt = { runnerId, scope: scope(team), state: 'pending' as const, keyFingerprint: review.keyFingerprint };
        ledger.redeemed[verifier] = { expiresAt: setup.expiresAt, input: intent, receipt };
        setup.challenges = {};
        return { status: 201, body: receipt } as const;
      }) ?? denied;
    },
    async decide(team: string, runnerId: string, owner: string, input: Model['ServerRunnerRegistrationDecision'], requestKey: string):
      Promise<RunnerResult<Model['ServerRunnerRegistration']>> {
      return await change(team, owner, (ledger, now) => {
        const row = ledger.runners[runnerId];
        if (!row) return missing;
        const key = runnerDocumentDigest(['decision', owner, requestKey]);
        const intent = runnerDocumentDigest([runnerId, input]);
        const result = ledger.requests[key];
        if (result) return result.digest === intent ? { status: 200, body: result.reply as Model['ServerRunnerRegistration'] } as const : conflict;
        const review = row.registration;
        if (review.state !== 'pending' || review.reviewDigest !== input.expectedDigest) return stale;
        if (input.action === 'approve' && input.keyFingerprint !== review.keyFingerprint) {
          return { status: 422, reason: 'The runner fingerprint did not match the terminal.' } as const;
        }
        const decision = { ...review, state: input.action === 'approve' ? 'approved' as const : 'rejected' as const,
          decisionBy: owner, decisionAt: stamp(now), ...(input.action === 'reject' ? { reason: input.reason } : {}) };
        row.registration = { ...decision, reviewDigest: runnerDocumentDigest(decision) };
        if (input.action === 'approve') row.runner = { id: runnerId, scope: scope(team), host: review.host, approvedAt: stamp(now),
          bindingRevision: 1, canLaunch: false, workspaceCount: 0, keyFingerprint: review.keyFingerprint, state: 'checking' };
        ledger.requests[key] = { digest: intent, expiresAt: now + expiry, reply: row.registration };
        return { status: 200, body: row.registration } as const;
      }) ?? missing;
    },
    async authenticated<T>(team: string, proof: ReadProof, key: string, action: (ledger: RunnerLedger, row: RunnerRecord, now: number) => T) {
      return await change(team, undefined, (ledger, now) => {
        const row = ledger.runners[proof.claims.sub];
        const nonce = proof.claims.sub + ':' + proof.claims.jti;
        if (!row || row.key !== key || proof.claims.exp * 1000 <= now || ledger.nonces[nonce]) return denied;
        ledger.nonces[nonce] = proof.claims.exp * 1000;
        return action(ledger, row, now);
      }) ?? denied;
    },
  };
}

export function runnerHeartbeat(ledger: RunnerLedger, row: RunnerRecord, input: Model['ServerRunnerHeartbeat'], key: string, now: number):
    RunnerResult<Model['ServerRunnerHeartbeatReceipt']> {
  const runner = row.runner;
  if (!runner || runner.state === 'revoked') return denied;
  const requestId = runnerDocumentDigest(['heartbeat', runner.id, key]);
  const intent = runnerDocumentDigest(input);
  const replay = ledger.requests[requestId];
  if (replay) return replay.digest === intent ? { status: 200, body: replay.reply as Model['ServerRunnerHeartbeatReceipt'] } : conflict;
  if (runner.bindingRevision !== input.expectedBindingRevision) return stale;
  const approvedHost = row.registration.host;
  const changedHost = approvedHost.hostname !== input.host.hostname || approvedHost.workspaceDomain !== input.host.workspaceDomain ||
    approvedHost.architecture !== input.host.architecture || approvedHost.distribution !== input.host.distribution;
  const state = !changedHost && preflightPassed(input.preflight) ? 'ready' : 'needs_attention';
  runner.state = state;
  runner.canLaunch = state === 'ready';
  runner.lastHeartbeatAt = stamp(now);
  runner.preflight = input.preflight;
  runner.host = { ...approvedHost, distributionVersion: input.host.distributionVersion, runnerVersion: input.host.runnerVersion };
  runner.blockers = state === 'ready' ? [] : [{ code: 'verification_required', message: changedHost
    ? 'Restore the reviewed hostname, architecture and private domain or enroll a replacement.'
    : 'Run the server runner doctor and resolve the failed host checks.' }];
  const body = { state, receivedAt: stamp(now), bindingRevision: runner.bindingRevision } as const;
  ledger.requests[requestId] = { digest: intent, expiresAt: now + 120_000, reply: body };
  return { status: 200, body };
}

export function runnerReceipt(row: RunnerRecord): Model['ServerRunnerRegistrationReceipt'] {
  const { registration, runner } = row;
  return { runnerId: registration.runnerId, scope: registration.scope, keyFingerprint: registration.keyFingerprint,
    state: runner?.state === 'revoked' ? 'revoked' : registration.state,
    ...(runner?.state !== 'revoked' && runner ? { bindingRevision: runner.bindingRevision } : {}) };
}
