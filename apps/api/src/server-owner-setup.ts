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
  verifyServerOwnerSetup, workspaceBootstrapMount, workspaceBootstrapPurpose, type RunnerSchemas, type ServerOwnerSetupScope, type WorkspaceBootstrapPurpose,
} from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { operationPath } from './public-operations.ts';
import { productProblem } from './product-problem.ts';
import { serverBootstrapCredentials } from './server-bootstrap-credentials.ts';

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
    matchesWorkspaceOwnerSetup(ledger, runnerId, observation.bindingRevision, evidence, now));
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
    if (!work) return { ownerSetup: 'waiting_for_verification' as const };
    const evidence = setupEvidence(ledger, work, now);
    return {
      ownerSetup: evidence?.state === 'temporary_credential_active' ? 'available' as const : evidence?.state ?? 'unavailable' as const,
      ...(evidence?.credentialAccess ? { credentialAccess: evidence.credentialAccess } : {}),
    };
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
    const { browserChallenge, credentialPurpose } = body as { browserChallenge: string; credentialPurpose?: WorkspaceBootstrapPurpose };
    const { origins, placement, bindingRevision } = work.intent.reviewed;
    const access = (evidence: SetupEvidence | undefined) => credentialPurpose
      ? evidence?.credentialAccess?.[credentialPurpose]
      : evidence?.state === 'temporary_credential_active' ? 'available' : evidence?.state;
    const evidence = access(setupEvidence(ledger, work, now));
    if (!evidence || evidence === 'unavailable') return { status: 503, reason: 'Wait for the private workspace to verify the temporary credential.' };
    if (evidence !== 'available') return { status: 409, reason: 'This account uses its existing password. Open its sign-in page.' };
    const scope: ServerOwnerSetupScope = { hubSite, hubApi, teamId, spokeId, runnerId: work.intent.runnerId,
      bindingRevision, placementId: placement.placementId, site: origins.site, api: origins.api, identity: origins.identity,
      owner: serverOwnerFingerprint(claims.email) };
    const requestKey = runnerDocumentDigest(['server-owner-setup', spokeId, person.id, headers.get('Idempotency-Key')]);
    const digest = runnerDocumentDigest([scope, browserChallenge, ...(credentialPurpose ? [credentialPurpose] : [])]);
    const reservation = await state.change(teamId, person.id, (rows, at) => {
      const current = currentPlacement(rows, spokeId, at);
      if (current?.intent.id !== work.intent.id || Date.parse(fresh) <= at ||
          access(setupEvidence(rows, current, at)) !== 'available') return;
      const previous = rows.requests[requestKey];
      if (previous) return previous.digest === digest ? previous.reply as { id: string; issuedAt: number; expiresAt: number } : undefined;
      const claim = { id: randomUUID(), issuedAt: at, expiresAt: Math.min(at + lifetime, Date.parse(fresh)) };
      rows.requests[requestKey] = { digest, expiresAt: claim.expiresAt, reply: claim };
      return claim;
    });
    if (!reservation) return { status: 409, reason: 'Owner setup changed. Open a new handoff from the workspace page.' };
    return { status: 200, body: { setupUrl: new URL('/setup/server-owner', origins.site).href,
      expiresAt: new Date(reservation.expiresAt).toISOString(),
      ticket: signServerOwnerSetup({ ...scope, ...reservation, browserChallenge, ...(credentialPurpose ? { credentialPurpose } : {}) }, key) } };
  });
  return { route, originalOwner, status };
}

type SetupSession = { expiresAt: number; writing?: true; purpose?: WorkspaceBootstrapPurpose; binding?: string };
type SetupJournal = { used?: Record<string, number>; sessions?: Record<string, SetupSession> };
const credential = /^[A-Za-z0-9_-]{43}$/;

export function bindLocalServerOwnerSetup(contract: ProductContract, store: Store['serverRunners'], config: BootConfig,
    env: NodeJS.ProcessEnv, installationId: string, site: string, api: string, request: typeof fetch, clock = Date.now, credentialDirectory = workspaceBootstrapMount) {
  const localTeam = config.customerLaunch?.teamId;
  const operator = config.customerLaunch?.ownerSubject;
  if (!localTeam || !operator || !config.privateSetupKey || !env.PLATFOLIO_WEB_SESSION_KEY || !env.PLATFOLIO_SERVER_OWNER_SETUP) return [];
  const trust = ownerSetupTrustSchema.parse(JSON.parse(env.PLATFOLIO_SERVER_OWNER_SETUP));
  if (trust.spokeId !== installationId || trust.site !== site || trust.api !== api ||
      config.issuer !== trust.identity + '/realms/platfolio') throw new Error('Server owner setup needs its exact reviewed workspace binding.');
  const sharedKey = createHash('sha256').update(env.PLATFOLIO_WEB_SESSION_KEY).digest();
  const identity = privateSetupIdentity({ issuer: config.issuer, ownerSubject: operator, clientSecret: config.privateSetupKey }, request);
  const credentials = serverBootstrapCredentials(credentialDirectory, trust, config.privateSetupKey,
    env.PLATFOLIO_INTERNAL_IDENTITY_ORIGIN ?? trust.identity, request);
  const binding = runnerDocumentDigest(trust);
  const siteAuthorized = (input: Request) => {
    const provided = input.headers.get('Authorization')?.match(/^Bearer ([^\s,]+)$/)?.[1];
    return provided && timingSafeEqual(sharedKey, createHash('sha256').update(provided).digest());
  };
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
  const reveal = contract.operations.get('revealLocalServerSpokeBootstrap');
  if (!handshake || !reveal) throw new Error('Missing Server owner setup contract.');
  return [{
    method: 'POST', path: operationPath(contract.base, handshake), async request(input: Request) {
      if (input.headers.get('Origin') !== site) return productProblem(403);
      const body: unknown = await input.json().catch(() => null);
      if (!validateRequestBody(contract.api, handshake.operationId, body).ok) return productProblem(400);
      const { ticket, browserVerifier } = body as { ticket: string; browserVerifier: string };
      const claim = verifyServerOwnerSetup(ticket, trust, browserVerifier, clock());
      if (!claim) return productProblem(403, 'Open a fresh owner setup handoff from the hub.');
      if (claim.credentialPurpose) {
        const material = await credentials.read(claim.credentialPurpose);
        if (material.state !== 'available') return credentialUnavailable(material.state);
      } else {
        const status = await identity.status().catch(() => undefined);
        if (!status) return productProblem(503);
        if (!status.temporaryPasswordActive) return productProblem(409, 'The workspace owner password is already set.');
      }
      const handle = randomBytes(32).toString('base64url');
      const accepted = await change((used, sessions, now) => {
        if (used[claim.id] || claim.expiresAt <= now) return false;
        used[claim.id] = claim.expiresAt;
        sessions[runnerDigest(handle)] = { expiresAt: claim.expiresAt, binding,
          ...(claim.credentialPurpose ? { purpose: claim.credentialPurpose } : {}) };
        return true;
      });
      if (!accepted) return productProblem(409, 'Open a fresh owner setup handoff from the hub.');
      const seconds = Math.max(1, Math.floor((claim.expiresAt - clock()) / 1000));
      const name = claim.credentialPurpose ? bootstrapCookie(claim.credentialPurpose) : cookie;
      return new Response(null, { status: 204, headers: { ...noStore,
        'Set-Cookie': name + '=' + handle + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + seconds } });
    },
  }, {
    method: 'POST', path: '/internal/server-owner-setup/password', async request(input: Request) {
      if (!siteAuthorized(input)) return productProblem(403);
      const inputBody = await input.json().catch(() => null) as { handle?: string; password?: string } | null;
      const { handle, password } = inputBody ?? {};
      if (typeof handle !== 'string' || !credential.test(handle) || typeof password !== 'string' ||
          password.length < 12 || password.length > 256) return productProblem(400, 'Enter a password between 12 and 256 characters.');
      const id = runnerDigest(handle);
      const started = await change((_, sessions) => {
        const session = sessions[id];
        if (!session || session.writing || session.purpose || session.binding && session.binding !== binding) return false;
        session.writing = true;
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
  }, {
    method: 'POST', path: operationPath(contract.base, reveal), async request(input: Request) {
      if (input.headers.get('Origin') !== site || !siteAuthorized(input)) return productProblem(403);
      const requested = workspaceBootstrapPurpose.safeParse(input.headers.get('X-Platfolio-Bootstrap-Purpose'));
      if (!requested.success) return productProblem(403);
      const purpose = requested.data;
      const prefix = bootstrapCookie(purpose) + '=';
      const handle = input.headers.get('Cookie')?.split(';').map(pair => pair.trim()).find(pair => pair.startsWith(prefix))?.slice(prefix.length);
      if (!handle || !credential.test(handle)) return productProblem(403);
      const id = runnerDigest(handle);
      const authorized = () => change((_, sessions) => {
        const session = sessions[id];
        return session?.purpose === purpose && session.binding === binding ? session.expiresAt : undefined;
      });
      const expiry = await authorized();
      if (!expiry) return productProblem(403);
      const material = await credentials.read(purpose);
      if (material.state !== 'available') return credentialUnavailable(material.state);
      if (await authorized() !== expiry) return productProblem(403);
      return Response.json({ username: material.username, temporaryPassword: material.password,
        expiresAt: new Date(expiry).toISOString(), ...(purpose === 'identity_admin' ?
          { consoleUrl: new URL('/admin/master/console/', trust.identity).href } : {}),
      }, { headers: noStore });
    },
  }, {
    method: 'GET', path: '/internal/server-owner-setup/credentials', async request(input: Request) {
      if (!siteAuthorized(input)) return productProblem(403);
      const [owner, admin] = await Promise.all([credentials.read('owner'), credentials.read('identity_admin')]);
      return Response.json({ owner: owner.state, identity_admin: admin.state }, { headers: noStore });
    },
  }];
}

function bootstrapCookie(purpose: WorkspaceBootstrapPurpose) {
  return '__Host-platfolio-workspace-bootstrap-' + purpose;
}

function credentialUnavailable(state: Exclude<RunnerSchemas['SpokeBootstrapAccessState'], 'available'>) {
  return state === 'unavailable' ? productProblem(503, 'Wait for the private workspace to verify this account.')
    : productProblem(409, 'This account uses its existing password. Open its sign-in page.');
}
