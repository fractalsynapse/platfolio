import { createHash, randomBytes, randomUUID, timingSafeEqual, type KeyObject } from 'node:crypto';
import type { ProductContract } from '@platfolio/api-contract/product';
import { validateRequestBody } from '@platfolio/api-contract';
import type { Store } from '@platfolio/contracts';
import type { BootConfig } from '@platfolio/control-plane';
import { privateSetupIdentity } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { bootstrapDisclosureExpiry } from '@platfolio/workspaces/bootstrap';
import { presentRunner, type RunnerLedger, type serverRunnerState } from '../../../integrations/server/src/fleet/server-runner-state.ts';
import { projectWorkspaceIngress } from '../../../integrations/server/src/fleet/workspace-ingress.ts';
import { runnerWorkspace } from '../../../integrations/server/src/fleet/server-runner-jobs.ts';
import {
  ownerSetupTrustSchema, runnerDigest, runnerDocumentDigest, serverOwnerFingerprint, signServerOwnerSetup,
  verifyServerOwnerSetup, type RunnerSchemas, type ServerOwnerSetupScope,
} from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { operationPath } from './public-operations.ts';
import { productProblem } from './product-problem.ts';

const lifetime = 5 * 60_000;
const cookie = '__Host-platfolio-server-owner';
const noStore = { 'Cache-Control': 'no-store' };
const invalid = { status: 404 } as const;

function currentPlacement(ledger: RunnerLedger, id: string, now: number) {
  const work = runnerWorkspace(ledger, id);
  if (work && Object.values(ledger.jobs).some(job => job.intent.spokeId === id &&
      job.createdAt > work.createdAt && !['succeeded', 'failed', 'cancelled'].includes(job.state))) return;
  if (!work?.report?.observed || Object.values(work.report.observed.services).some(result => result !== 'passed')) return;
  const { intent } = work;
  const row = ledger.managed.runners[intent.runnerId];
  const registration = ledger.runners[intent.runnerId]?.runner;
  const revision = row?.receipt.bindingRevision ?? registration?.bindingRevision;
  if (revision !== intent.reviewed.bindingRevision ||
      !(row ? row.receipt.state === 'ready' : registration && presentRunner(registration, now).state === 'ready')) return;
  const fleet = ledger.managed.sharedFleet;
  const ingress = fleet && projectWorkspaceIngress(fleet, ledger.managed, now, true);
  if (intent.reviewed.installer.provenance && (ingress?.state !== 'ready' ||
      !Object.values(intent.reviewed.origins).every(origin => new URL(origin).hostname.endsWith('.' + ingress.workspaceDomain)))) return;
  return work;
}

type SetupEvidence = RunnerSchemas['ServerWorkspaceOwnerSetupObservation'];

export function matchesWorkspaceOwnerSetup(ledger: RunnerLedger, runnerId: string, bindingRevision: number,
    evidence: SetupEvidence, now: number) {
  const age = now - Date.parse(evidence.observedAt);
  if (!(age >= -5000 && age < 90_000)) return false;
  const work = currentPlacement(ledger, evidence.spokeId, now);
  return work?.intent.runnerId === runnerId && work.intent.reviewed.bindingRevision === bindingRevision &&
    work.intent.reviewed.placement.placementId === evidence.placementId;
}

function setupEvidence(ledger: RunnerLedger, work: NonNullable<ReturnType<typeof currentPlacement>>, now: number) {
  const { runnerId, spokeId, reviewed } = work.intent;
  const observation = ledger.managed.sharedFleet?.observations[runnerId];
  if (!observation || observation.bindingRevision !== reviewed.bindingRevision) return;
  const age = now - Date.parse(observation.observedAt);
  if (!(age >= -5000 && age < 90_000)) return;
  return observation.workspaceOwnerSetup?.find(evidence => evidence.spokeId === spokeId &&
    matchesWorkspaceOwnerSetup(ledger, runnerId, observation.bindingRevision, evidence, now))?.state;
}

export function bindServerOwnerSetup(contract: ProductContract, context: KernelContext, state: ReturnType<typeof serverRunnerState>,
    config: BootConfig, hubSite: string, hubApi: string, key: KeyObject, clock: () => number) {
  async function originalOwner(ledger: RunnerLedger, spokeId: string, teamId: string, person: string) {
    const original = Object.values(ledger.jobs).find(({ intent }) =>
      intent.spokeId === spokeId && intent.reviewed.action === 'launch');
    if (!original) return false;
    const review = await context.store.readWorkspaceReview(original.intent.operationId, person);
    return review?.teamId === teamId && review.approvalId === original.intent.approvalId;
  }
  function status(ledger: RunnerLedger, spokeId: string) {
    const now = clock();
    const work = currentPlacement(ledger, spokeId, now);
    if (!work) return 'waiting_for_verification' as const;
    const evidence = setupEvidence(ledger, work, now);
    return evidence === 'temporary_credential_active' ? 'available' as const : evidence ?? 'unavailable' as const;
  }

  const route = bindProtectedOperation(contract, context, 'beginServerSpokeOwnerSetup', async ({ operator, path, body, headers }) => {
    const { person, claims } = operator;
    const teamId = String(path.teamId), spokeId = String(path.spokeId);
    const membership = await context.store.getTeamMember(teamId, person.id);
    if (!membership.ok) return invalid;
    if (membership.value.role !== 'owner' || claims.issuer !== config.issuer ||
        !claims.emailVerified || !claims.email) return { status: 403 };
    const now = clock();
    const fresh = bootstrapDisclosureExpiry(claims.authenticatedAt, now);
    if (!fresh) return { status: 403, code: 'verification_required', reason: 'Confirm your hub sign-in before opening owner setup.' };
    const ledger = await state.read(teamId);
    if (!await originalOwner(ledger, spokeId, teamId, person.id)) return invalid;
    const work = currentPlacement(ledger, spokeId, now);
    if (!work) return { status: 409, reason: 'Verify the private workspace and fleet gateway before opening owner setup.' };
    const { browserChallenge } = body as { browserChallenge: string };
    const { origins, placement, bindingRevision } = work.intent.reviewed;
    const evidence = setupEvidence(ledger, work, now);
    if (!evidence) return { status: 503, reason: 'The runner has yet to verify owner setup on the private workspace.' };
    if (evidence === 'complete') return { status: 409, reason: 'The workspace owner password is already set.' };
    const scope: ServerOwnerSetupScope = { hubSite, hubApi, teamId, spokeId, runnerId: work.intent.runnerId,
      bindingRevision, placementId: placement.placementId, site: origins.site, api: origins.api, identity: origins.identity,
      owner: serverOwnerFingerprint(claims.email) };
    const requestKey = runnerDocumentDigest(['server-owner-setup', spokeId, person.id, headers.get('Idempotency-Key')]);
    const digest = runnerDocumentDigest([scope, browserChallenge]);
    const reservation = await state.change(teamId, person.id, (rows, at) => {
      const current = currentPlacement(rows, spokeId, at);
      if (current?.intent.id !== work.intent.id || Date.parse(fresh) <= at ||
          setupEvidence(rows, current, at) !== 'temporary_credential_active') return;
      const previous = rows.requests[requestKey];
      if (previous) return previous.digest === digest ? previous.reply as { id: string; issuedAt: number; expiresAt: number } : undefined;
      const claim = { id: randomUUID(), issuedAt: at, expiresAt: Math.min(at + lifetime, Date.parse(fresh)) };
      rows.requests[requestKey] = { digest, expiresAt: claim.expiresAt, reply: claim };
      return claim;
    });
    if (!reservation) return { status: 409, reason: 'Owner setup changed. Open a new handoff from the workspace page.' };
    return { status: 200, body: { setupUrl: new URL('/setup/server-owner', origins.site).href,
      expiresAt: new Date(reservation.expiresAt).toISOString(),
      ticket: signServerOwnerSetup({ ...scope, ...reservation, browserChallenge }, key) } };
  });
  return { route, originalOwner, status };
}

type SetupSession = { expiresAt: number; writing?: true };
type SetupJournal = { used?: Record<string, number>; sessions?: Record<string, SetupSession> };
const credential = /^[A-Za-z0-9_-]{43}$/;

export function bindLocalServerOwnerSetup(contract: ProductContract, store: Store['serverRunners'], config: BootConfig,
    env: NodeJS.ProcessEnv, installationId: string, site: string, api: string, request: typeof fetch, clock = Date.now) {
  const localTeam = config.customerLaunch?.teamId;
  const operator = config.customerLaunch?.ownerSubject;
  if (!localTeam || !operator || !config.privateSetupKey || !env.PLATFOLIO_WEB_SESSION_KEY || !env.PLATFOLIO_SERVER_OWNER_SETUP) return [];
  const trust = ownerSetupTrustSchema.parse(JSON.parse(env.PLATFOLIO_SERVER_OWNER_SETUP));
  if (trust.spokeId !== installationId || trust.site !== site || trust.api !== api ||
      config.issuer !== trust.identity + '/realms/platfolio') throw new Error('Server owner setup needs its exact reviewed workspace binding.');
  const sharedKey = createHash('sha256').update(env.PLATFOLIO_WEB_SESSION_KEY).digest();
  const identity = privateSetupIdentity({ issuer: config.issuer, ownerSubject: operator, clientSecret: config.privateSetupKey }, request);
  function change<T>(action: (used: Record<string, number>, sessions: Record<string, SetupSession>, now: number) => T) {
    return store.change(installationId + ':server-owner-setup', localTeam!, undefined, previous => {
      const document = previous as SetupJournal | undefined;
      const now = clock();
      const used = Object.fromEntries(Object.entries(document?.used ?? {}).filter(([, expires]) => expires > now));
      const sessions = Object.fromEntries(Object.entries(document?.sessions ?? {}).filter(([, session]) => session.expiresAt > now));
      const result = action(used, sessions, now);
      return { result, document: { used, sessions } };
    });
  }

  const handshake = contract.operations.get('exchangeServerSpokeOwnerSetup');
  if (!handshake) throw new Error('Missing Server owner setup contract.');
  return [{
    method: 'POST', path: operationPath(contract.base, handshake), async request(input: Request) {
      if (input.headers.get('Origin') !== site) return productProblem(403);
      const body: unknown = await input.json().catch(() => null);
      if (!validateRequestBody(contract.api, handshake.operationId, body).ok) return productProblem(400);
      const { ticket, browserVerifier } = body as { ticket: string; browserVerifier: string };
      const claim = verifyServerOwnerSetup(ticket, trust, browserVerifier, clock());
      if (!claim) return productProblem(403, 'Open a fresh owner setup handoff from the hub.');
      const status = await identity.status().catch(() => undefined);
      if (!status) return productProblem(503);
      if (!status.temporaryPasswordActive) return productProblem(409, 'The workspace owner password is already set.');
      const handle = randomBytes(32).toString('base64url');
      const accepted = await change((used, sessions, now) => {
        if (used[claim.id] || claim.expiresAt <= now) return false;
        used[claim.id] = claim.expiresAt;
        sessions[runnerDigest(handle)] = { expiresAt: claim.expiresAt };
        return true;
      });
      if (!accepted) return productProblem(409, 'Open a fresh owner setup handoff from the hub.');
      const seconds = Math.max(1, Math.floor((claim.expiresAt - clock()) / 1000));
      return new Response(null, { status: 204, headers: { ...noStore,
        'Set-Cookie': cookie + '=' + handle + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + seconds } });
    },
  }, {
    method: 'POST', path: '/internal/server-owner-setup/password', async request(input: Request) {
      const provided = input.headers.get('Authorization')?.match(/^Bearer ([^\s,]+)$/)?.[1];
      if (!provided || !timingSafeEqual(sharedKey, createHash('sha256').update(provided).digest())) return productProblem(403);
      const inputBody = await input.json().catch(() => null) as { handle?: string; password?: string } | null;
      const { handle, password } = inputBody ?? {};
      if (typeof handle !== 'string' || !credential.test(handle) || typeof password !== 'string' ||
          password.length < 12 || password.length > 256) return productProblem(400, 'Enter a password between 12 and 256 characters.');
      const id = runnerDigest(handle);
      const started = await change((_, sessions) => {
        if (!sessions[id] || sessions[id].writing) return false;
        sessions[id].writing = true;
        return true;
      });
      if (!started) return productProblem(409, 'This setup session expired. Open a fresh handoff from the hub.');
      const replaced = await identity.replaceInitialOwnerPassword(password).catch(() => undefined);
      await change((_, sessions) => {
        if (replaced === 'invalid' && sessions[id]) delete sessions[id].writing;
        else delete sessions[id];
      });
      if (replaced === 'changed') return new Response(null, { status: 204, headers: noStore });
      if (replaced === 'invalid') return productProblem(422, 'Choose a password that meets the private workspace password requirements.');
      if (replaced === 'retired') return productProblem(409, 'The workspace owner password is already set.');
      return productProblem(503, 'The workspace could not confirm the password change. Open a fresh setup handoff if sign-in fails.');
    },
  }];
}
