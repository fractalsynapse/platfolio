import { railwayIsWorkspaceToken, railwayWorkspaceTokenHasScope } from '../../../contracts/src/railway-workspace-token.ts';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { HttpRailwayTransport, RailwayAuthorizationDenied } from '../../../contracts/src/railway-transport.ts';
import { railwayWorkspaceReviewPurpose, railwayWorkspaceTokenPurpose } from '../../../workspaces/src/recovery-crypto.ts';
import type { customerOpenBao } from './customer-openbao.ts';

export interface RailwayWorkspaceGrant {
  kind: 'workspace_token';
  workspaceId: string;
  workspaceName?: string;
  review?: ReviewReceipt;
  token: string;
  rotationDueAt: string;
  retiringToken?: string;
  request: string;
  envelope: string;
}

type Vault = Pick<ReturnType<typeof customerOpenBao>, 'readGrant' | 'writeGrant' | 'decryptHandoff'>;
type Access = 'connected' | 'expired' | 'unavailable';
type TokenResult = 'verified' | 'refused' | 'unavailable' | 'conflict';
type Intent = 'connect' | 'replace';
type ReviewAddress = { installationId: string; session: string; requestKey: string };
type Prepare = ReviewAddress & { action: Intent; encryptedHandoff: string };
type Decide = ReviewAddress & { reviewId: string; digest: string; decision: 'confirm' | 'cancel' };
type ReviewReceipt = { id: string; digest: string; installationId: string; session: string; release: string };
type Preview = { id: string; digest: string; action: Intent; expiresAt: string; workspaceName: string };
type ProviderWorkspace = { id: string; name: string };
type PendingReview = {
  preview: Preview; scope: ReviewReceipt; workspaceId: string; version: number; token: string; envelope: string;
  decision?: { requestKey: string; intent: Decide['decision']; result: Promise<DecisionResult> };
};
type DecisionResult = TokenResult | 'canceled' | 'stale';
type ReviewResult = Preview | 'refused' | 'wrong_workspace' | 'stale' | 'unavailable' | 'busy';
const reviewLifetime = 5 * 60_000;
const tokenSyntax = /^[!-~]{16,2048}$/;
const workspaceIdSyntax = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/;
const rotateAfter = 30 * 24 * 60 * 60_000;
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

export function customerRailwayWorkspaceTokens(workspaceId: string, vault: Vault, request: typeof fetch) {
  const transport = new HttpRailwayTransport({ fetch: request, requestTimeoutMs: 5_000 });
  let observation: { version: number; at: number; check: Promise<Access> } | undefined;
  const reviews = new Map<string, PendingReview>();
  const preparations = new Map<string, { envelope: string; action: Intent; release: string; result: Promise<ReviewResult> }>();
  let nameObservation: { version: number; at: number; result: Promise<ProviderWorkspace | 'refused' | 'unavailable'> } | undefined;
  let retireCheck: { version: number; at: number; check: Promise<boolean> } | undefined;

  async function proveWorkspace(token: string, id: string): Promise<Access> {
    try {
      return await railwayWorkspaceTokenHasScope(transport, token, id) ? 'connected' : 'expired';
    } catch (error) {
      return error instanceof RailwayAuthorizationDenied ? 'expired' : 'unavailable';
    }
  }

  async function readAccess(version: number, grant: RailwayWorkspaceGrant): Promise<Access> {
    if (observation?.version !== version || Date.now() - observation.at >= 30_000) {
      observation = { version, at: Date.now(), check: proveWorkspace(grant.token, grant.workspaceId) };
    }
    return observation.check;
  }

  async function rejected(token: string) {
    try {
      await transport.graphql({
        operation: 'observeWorkspaceTokenRevocation',
        query: 'query { apiToken { workspaces { id } } }',
        credential: { kind: 'workspace', token },
      });
      return false;
    } catch (error) {
      return error instanceof RailwayAuthorizationDenied;
    }
  }

  async function isWorkspaceToken(token: string) {
    try {
      return await railwayIsWorkspaceToken(transport, token) ? 'verified' : 'refused';
    } catch {
      return 'unavailable';
    }
  }

  async function replace(teamId: string, input: { workspaceId: string; requestKey: string; encryptedHandoff: string }): Promise<TokenResult> {
    let token: string;
    try {
      token = vault.decryptHandoff(railwayWorkspaceTokenPurpose({ teamId, ...input }), input.encryptedHandoff);
    } catch {
      return 'refused';
    }
    if (!tokenSyntax.test(token)) return 'refused';
    const saved = await vault.readGrant();
    const prior = saved.grant && 'kind' in saved.grant ? saved.grant : undefined;
    if (input.workspaceId !== (prior?.workspaceId ?? workspaceId)) return 'refused';
    const request = digest(input.requestKey);
    const envelope = digest(input.encryptedHandoff);
    if (prior?.request === request) return prior.envelope === envelope ? 'verified' : 'conflict';
    const scope = await proveWorkspace(token, input.workspaceId);
    if (scope !== 'connected') return scope === 'expired' ? 'refused' : 'unavailable';
    const typed = await isWorkspaceToken(token);
    if (typed !== 'verified') return typed;
    return promote(saved, { token, workspaceId: input.workspaceId, request,
      envelope, ...(prior?.workspaceName ? { workspaceName: prior.workspaceName } : {}) });
  }

  async function promote({ grant, version }: Awaited<ReturnType<Vault['readGrant']>>,
    input: Pick<RailwayWorkspaceGrant, 'token' | 'workspaceId' | 'workspaceName' | 'request' | 'envelope' | 'review'>): Promise<TokenResult> {
    const prior = grant && 'kind' in grant ? grant : undefined;
    const { request: requestId, envelope, token } = input;
    if (prior?.request === requestId) return prior.envelope === envelope ? 'verified' : 'conflict';
    if (prior?.token === token) return 'refused';
    if (prior?.retiringToken && !await rejected(prior.retiringToken)) return 'conflict';
    const retiringToken = prior && !await rejected(prior.token) ? prior.token : undefined;
    const candidate: RailwayWorkspaceGrant = { ...input, kind: 'workspace_token',
      rotationDueAt: new Date(Date.now() + rotateAfter).toISOString(), ...(retiringToken ? { retiringToken } : {}) };
    try {
      await vault.writeGrant(candidate, version);
    } catch {
      const saved = await vault.readGrant();
      if (saved.grant && 'kind' in saved.grant && saved.grant.request === requestId) {
        return saved.grant.envelope === envelope ? 'verified' : 'conflict';
      }
      return saved.version !== version ? 'conflict' : 'unavailable';
    }
    return 'verified';
  }

  async function workspaceDetails(token: string, expectedId?: string): Promise<ProviderWorkspace | 'refused' | 'unavailable'> {
    try {
      const credential = { kind: 'workspace' as const, token };
      const { apiToken } = await transport.graphql<{ apiToken?: { workspaces: { id: string }[] } }>({
        operation: 'discoverWorkspaceToken',
        query: 'query { apiToken { workspaces { id } } }', credential,
      });
      const authorized = apiToken?.workspaces;
      const id = authorized?.length === 1 ? authorized[0]?.id : undefined;
      if (!id || !workspaceIdSyntax.test(id) || expectedId && id !== expectedId) return 'refused';
      const { workspace } = await transport.graphql<{ workspace?: ProviderWorkspace }>({
        operation: 'readWorkspaceTokenName',
        query: 'query ($workspaceId: String!) { workspace(workspaceId: $workspaceId) { id name } }',
        variables: { workspaceId: id }, credential,
      });
      const name = typeof workspace?.name === 'string' ? workspace.name.trim() : '';
      if (workspace?.id !== id || !name || name.length > 256 || /[\x00-\x1f\x7f]/.test(name)) return 'refused';
      return { id, name };
    } catch (error) {
      return error instanceof RailwayAuthorizationDenied ? 'refused' : 'unavailable';
    }
  }

  function prepare(teamId: string, release: string, input: Prepare): Promise<ReviewResult> {
    const key = JSON.stringify([input.installationId, input.session, input.requestKey]);
    const envelope = digest(input.encryptedHandoff);
    const prior = preparations.get(key);
    if (prior) return prior.envelope === envelope && prior.action === input.action && prior.release === release
      ? prior.result : Promise.resolve('stale');
    if (preparations.size >= 64) return Promise.resolve('busy');
    const result = begin();
    preparations.set(key, { envelope, action: input.action, release, result });
    const reset = setTimeout(() => { preparations.delete(key); }, reviewLifetime + 15_000);
    reset.unref();
    return result;

    async function begin(): Promise<ReviewResult> {
      let token: string;
      try {
        token = vault.decryptHandoff(railwayWorkspaceReviewPurpose({ teamId, ...input }), input.encryptedHandoff);
      } catch { return 'refused'; }
      if (!tokenSyntax.test(token)) return 'refused';
      const saved = await vault.readGrant();
      const existing = saved.grant && 'kind' in saved.grant ? saved.grant : undefined;
      const pinned = existing?.workspaceId ?? (saved.grant && 'access' in saved.grant ? workspaceId : undefined);
      if (input.action !== (existing ? 'replace' : 'connect')) return 'stale';
      if (existing?.token === token) return 'refused';
      const typed = await isWorkspaceToken(token);
      if (typed !== 'verified') return typed;
      const workspace = await workspaceDetails(token);
      if (typeof workspace === 'string') return workspace;
      if (pinned && pinned !== workspace.id) return 'wrong_workspace';
      const id = randomUUID();
      const digest = 'sha256:' + randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + reviewLifetime).toISOString();
      const preview = { id, digest, expiresAt, workspaceName: workspace.name, action: input.action };
      reviews.set(id, { preview, scope: { id, digest, release, session: input.session, installationId: input.installationId },
        workspaceId: workspace.id, version: saved.version, token, envelope });
      const expire = setTimeout(() => { reviews.delete(id); }, reviewLifetime);
      expire.unref();
      return preview;
    }
  }

  async function decide(release: string, input: Decide): Promise<DecisionResult> {
    const request = digest(input.requestKey);
    const scope = (receipt: ReviewReceipt) => receipt.id === input.reviewId && receipt.digest === input.digest &&
      receipt.release === release && receipt.session === input.session && receipt.installationId === input.installationId;
    const saved = await vault.readGrant();
    const prior = saved.grant && 'kind' in saved.grant ? saved.grant : undefined;
    if (prior?.review && scope(prior.review) && prior.request === request && input.decision === 'confirm') return 'verified';
    const review = reviews.get(input.reviewId);
    if (!review || !scope(review.scope) || Date.parse(review.preview.expiresAt) <= Date.now()) return 'stale';
    if (review.decision) return review.decision.requestKey === request && review.decision.intent === input.decision
      ? review.decision.result : 'stale';
    if (saved.version !== review.version) return 'stale';
    const result = finish(review);
    review.decision = { requestKey: request, intent: input.decision, result };
    return result;

    async function finish(review: PendingReview): Promise<DecisionResult> {
      const token = review.token;
      review.token = '';
      if (input.decision === 'cancel') return 'canceled';
      const workspace = await workspaceDetails(token, review.workspaceId);
      if (workspace === 'unavailable') return workspace;
      if (workspace === 'refused' || workspace.name !== review.preview.workspaceName ||
          Date.parse(review.preview.expiresAt) <= Date.now()) return 'stale';
      const typed = await isWorkspaceToken(token);
      if (typed !== 'verified') return typed;
      if (Date.parse(review.preview.expiresAt) <= Date.now()) return 'stale';
      return promote(saved, { token, workspaceId: workspace.id, workspaceName: workspace.name,
        request, envelope: review.envelope, review: review.scope });
    }
  }

  async function current() {
    const { grant, version } = await vault.readGrant();
    if (!grant || !('kind' in grant)) return null;
    if (nameObservation?.version !== version || Date.now() - nameObservation.at >= 30_000) {
      nameObservation = { version, at: Date.now(), result: workspaceDetails(grant.token, grant.workspaceId) };
    }
    const observed = await nameObservation.result;
    const access: Access = typeof observed === 'object' ? 'connected' : observed === 'refused' ? 'expired' : 'unavailable';
    const result = await observe(version, grant, access);
    return { ...result, details: { ...result.details, ...(typeof observed === 'object' ? { workspaceName: observed.name } : {}) } };
  }

  async function observe(version: number, grant: RailwayWorkspaceGrant, knownAccess?: Access) {
    const access = knownAccess ?? await readAccess(version, grant);
    if (grant.retiringToken && (retireCheck?.version !== version || Date.now() - retireCheck.at >= 30_000)) {
      const token = grant.retiringToken;
      retireCheck = { version, at: Date.now(), check: rejected(token).then(async (confirmed) => {
        if (!confirmed) return false;
        const { retiringToken: _retired, ...active } = grant;
        await vault.writeGrant(active, version).catch(() => undefined);
        return true;
      }) };
    }
    const retiring = Boolean(grant.retiringToken) && await retireCheck?.check !== true;
    return { access, details: { method: grant.kind, rotationDueAt: grant.rotationDueAt,
      ...(grant.workspaceName ? { workspaceName: grant.workspaceName } : {}),
      rotation: retiring || access === 'expired' || Date.parse(grant.rotationDueAt) <= Date.now()
        ? 'action_needed' as const : 'scheduled' as const } };
  }

  return { replace, prepare, decide, current, observe, readAccess, rejected };
}
