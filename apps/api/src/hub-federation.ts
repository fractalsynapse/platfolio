import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components, operations } from '@platfolio/api-contract/product-types';
import type { BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { spokeSignInRegistration } from '../../control-plane/src/hub-sign-in-registration.ts';
import { hubSignInScope, hubSignInService } from '../../control-plane/src/hub-sign-in-service.ts';
import { bindProtectedOperation, type OperatorInput } from './protected-operation.ts';
import { setupDigest, type setupOperations } from './setup-operations.ts';

type DTO = components['schemas'];
type Confirmation = operations['confirmHubLink']['requestBody']['content']['application/json'];
const opaque = () => randomBytes(32).toString('base64url');
const now = () => new Date().toISOString();
const localRequired = { status: 403, reason: 'Use your private workspace sign-in for this change.' } as const;
const startAgain = { status: 409, reason: 'Open Sign-in methods and start linking again.' } as const;
const unavailable = { status: 503, reason: 'The hub could not verify this account. Your local sign-in is available.' } as const;

export function bindHubFederation(contract: ProductContract, context: KernelContext, config: BootConfig,
  installationId: string, siteOrigin: string, journal: ReturnType<typeof setupOperations>, request: typeof fetch) {
  const teamId = config.role === 'private' ? config.customerLaunch?.teamId : undefined;
  if (!teamId || !config.spokeSignInRegistration && !config.hubIdentity) return [];
  const { store } = context;
  const registration = config.spokeSignInRegistration ? spokeSignInRegistration(config.spokeSignInRegistration, request) : undefined;
  const identity = hubSignInService(teamId, config.hubIdentity, request, registration);
  const linkedIssuers = new Set(identity.candidates.map(({ trust }) => trust.issuer));
  const callback = new URL('/callback', siteOrigin).href;

  const local = ({ operator }: OperatorInput) => operator.claims.issuer === config.issuer && operator.claims.clientId === 'platfolio-web';
  const membership = (id: string) => store.getTeamMember(teamId, id);
  const linked = async (id: string) => (await store.listIdentities(id)).filter(({ issuer }) => linkedIssuers.has(issuer));
  const serialized = <T>(task: () => Promise<T>) => store.withHubIdentityExecution(teamId, task);

  const read = bindProtectedOperation(contract, context, 'getFederation', async ({ operator }) => {
    const id = operator.person.id;
    if (!(await membership(id)).ok) return { status: 404 };
    const [active, links, enabled, disabled] = await Promise.all([identity.enabled(context), linked(id),
      store.latestSetupOperation(id, 'enable_hub_sign_in', true), store.latestSetupOperation(id, 'disable_hub_sign_in', true)]);
    const latest = disabled && (!enabled || disabled.createdAt >= enabled.createdAt) ? disabled : enabled;
    const verifying = latest?.state === 'applying' && latest.expiresAt > now();
    const failed = latest?.action === 'enable_hub_sign_in' && latest.state !== 'succeeded' && !verifying;
    const body: DTO['Federation'] = { enabled: Boolean(active), hubAccountLinked: links.length > 0,
      status: verifying ? 'registering' : active ? 'ready' : failed ? 'failed' : 'disabled',
      ...(active ? { issuer: active.trust.issuer } : {}),
      ...(latest ? { evidence: { source: 'platfolio', freshness: 'current', observedAt: latest.finishedAt ?? latest.createdAt,
        ...(verifying ? { link: { rel: 'operation', href: new URL('/dashboard/operations/' + latest.id, siteOrigin).href } } : {}) } } : {}),
    };
    return { status: 200, body };
  });

  const toggle = bindProtectedOperation(contract, context, 'setFederation', async (input) => {
    if (!local(input)) return localRequired;
    const actorId = input.operator.person.id;
    const member = await membership(actorId);
    if (!member.ok) return { status: 404 };
    if (member.value.role !== 'owner') return { status: 403 };
    const { enabled } = input.body as DTO['FederationWrite'];
    return journal.submit(actorId, enabled ? 'enable_hub_sign_in' : 'disable_hub_sign_in', input.headers.get('Idempotency-Key')!, enabled,
      async () => {
        const reconciled = await serialized(() => identity.reconcile(context, actorId, enabled));
        return reconciled === true ? 'succeeded' : reconciled === false ? 'failed' : 'uncertain';
      });
  });

  const continuation = bindProtectedOperation(contract, context, 'createContinuation', async (input) => {
    if (!local(input)) return localRequired;
    const personId = input.operator.person.id;
    if (!(await membership(personId)).ok) return { status: 404 };
    const { routeId, installationId: requestedInstallation, ...parameters } = input.body as DTO['ContinuationInput'];
    if (routeId !== 'account-sign-in' || Object.keys(parameters).length || requestedInstallation && requestedInstallation !== installationId) {
      return { status: 422, reason: 'Start from Sign-in methods in this workspace.' };
    }
    const issued = await serialized(() => store.hubLinkRecords.reserveHubLink({ id: randomUUID(), personId,
      key: setupDigest(input.headers.get('Idempotency-Key')), expiresAt: new Date(Date.now() + 5 * 60_000).toISOString() }, now()));
    return issued ? { status: 200, body: { id: issued.id, expiresAt: issued.expiresAt } }
      : { status: 409, reason: 'A sign-in change is already in progress. Try again shortly.' };
  });

  const begin = bindProtectedOperation(contract, context, 'beginHubLink', async (input) => {
    if (!local(input)) return localRequired;
    const personId = input.operator.person.id;
    if (!(await membership(personId)).ok) return { status: 404 };
    const current = await identity.enabled(context);
    if (!current) return { status: 409, reason: 'A local owner must enable hub sign-in first.' };
    const { continuation } = input.body as DTO['FlowStart'];
    const prepared = await store.hubLinkRecords.prepareHubLink(continuation, personId, { ...current.trust,
      state: opaque(), verifier: opaque(), key: setupDigest(input.headers.get('Idempotency-Key')) }, now());
    const attempt = prepared?.attempt;
    if (!prepared || !attempt || attempt.issuer !== current.trust.issuer || attempt.clientId !== current.trust.clientId) return startAgain;
    const href = new URL(attempt.issuer + '/protocol/openid-connect/auth');
    href.search = new URLSearchParams({ response_type: 'code', scope: 'openid ' + hubSignInScope, client_id: attempt.clientId,
      redirect_uri: callback, state: attempt.state, code_challenge: createHash('sha256').update(attempt.verifier).digest('base64url'),
      code_challenge_method: 'S256', prompt: 'login' }).toString();
    return { status: 200, body: { id: prepared.id, href: href.href, expiresAt: prepared.expiresAt } };
  });

  const confirm = bindProtectedOperation(contract, context, 'confirmHubLink', async (input) => {
    if (!local(input)) return localRequired;
    const personId = input.operator.person.id;
    if (!(await membership(personId)).ok) return { status: 404 };
    const { state, issuer, code } = input.body as Confirmation;
    const current = await identity.enabled(context);
    if (!current || current.trust.issuer !== issuer) return startAgain;
    const continuation = await store.hubLinkRecords.takeHubLink(state, personId, issuer, now());
    const attempt = continuation?.attempt;
    if (!attempt || attempt.clientId !== current.trust.clientId) return startAgain;
    const token = await request(issuer + '/protocol/openid-connect/token', { method: 'POST', redirect: 'error',
      signal: AbortSignal.timeout(4500), body: new URLSearchParams({ grant_type: 'authorization_code', client_id: attempt.clientId,
        redirect_uri: callback, code_verifier: attempt.verifier, code }) }).catch(() => undefined);
    if (!token?.ok) return token?.status === 400 ? startAgain : unavailable;
    const evidence: unknown = await token.json().catch(() => null);
    const access = (evidence as { access_token?: unknown } | null)?.access_token;
    const proof = typeof access === 'string' ? await identity.verify(access, current) : undefined;
    if (!proof) return { status: 403, reason: 'The hub did not confirm proof for this workspace’s dedicated client.' };
    return await serialized(async () => {
      const stillEnabled = await identity.enabled(context);
      if (!stillEnabled || stillEnabled.trust.issuer !== issuer || stillEnabled.trust.clientId !== attempt.clientId ||
          !(await membership(personId)).ok) return startAgain;
      const { subject } = proof.claims;
      const existing = await linked(personId);
      if (existing.some((entry) => entry.issuer !== issuer || entry.subject !== subject)) {
        return { status: 409, reason: 'Unlink the existing hub account before linking another.' } as const;
      }
      const result = await store.linkIdentity({ personId, issuer, subject });
      if (!result.ok) return { status: 409, reason: 'This hub account could not be linked to your local account.' } as const;
      await store.appendAudit({ actorKind: 'user', actorRef: personId, action: 'hub-identity.link', target: personId, detail: {} });
      return { status: 204 } as const;
    }) ?? startAgain;
  });

  const unlink = bindProtectedOperation(contract, context, 'unlinkHubAccount', async (input) => {
    if (!local(input)) return localRequired;
    const personId = input.operator.person.id;
    if (!(await membership(personId)).ok) return { status: 404 };
    return await serialized(async () => {
      if (!(await membership(personId)).ok) return { status: 404 } as const;
      for (const { issuer, subject } of await linked(personId)) {
        if (issuer === config.issuer) continue;
        const removed = await store.unlinkOwnedIdentity(issuer, subject, personId);
        if (!removed.ok) return unavailable;
        if (removed.value.removed) {
          await store.appendAudit({ actorKind: 'user', actorRef: personId, action: 'hub-identity.unlink', target: personId, detail: {} });
        }
      }
      return { status: 204 } as const;
    }) ?? startAgain;
  });
  return [read, toggle, continuation, begin, confirm, unlink];
}
