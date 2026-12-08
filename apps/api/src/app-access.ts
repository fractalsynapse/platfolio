import { createHash, randomUUID } from 'node:crypto';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { customerLaunch } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { AppAccessDeliveryClaimSchema, AppAccessGrantErrorSchema, AppAccessGrantIntentSchema, AppAccessGrantPageSchema,
  AppAccessInviteResultSchema, AppAccessWorkerReadSchema, type AppAccessGrantIntent } from '../../../packages/contracts/src/app-access-authority.ts';
import { appAccessTarget, type AppAccessPlacement } from '@platfolio/deployments/app-access-target';
import { appAccessReviews } from '@platfolio/deployments/app-access-reviews';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';

const recheck = 'Platfolio could not verify app access on the active deployment. Check Dependencies and try again.';

export function bindAppAccess(contract: ProductContract, context: KernelContext, installationId: string,
  worker: ReturnType<typeof customerLaunch>, siteOrigin: string) {
  const { store, identity } = context;
  const authorize = appAccessTarget(store, installationId, worker.teamId, identity.config.issuer);

  const policy = bindOperatorReader(contract, context, 'getAppAccess', async (personId, { path }) => {
    const access = await authorize(personId, path);
    if (access.status !== undefined) return { status: access.status };
    const { scope, placement, current } = access;
    if (!placement) return { status: 200, body: { mode: 'closed', roles: [], scope, enrollment: 'unconfigured' } };
    const reply = await worker.call('read-app-access-authority', placement.command);
    const observed = reply.ok ? AppAccessWorkerReadSchema.safeParse(reply.body).data : undefined;
    if (!observed || !await current()) return { status: 503, reason: recheck };
    const { mode, roles, enrollment, defaultRole } = observed.state === 'observed' ? observed.policy :
      { mode: 'closed', roles: [], enrollment: 'unsupported', defaultRole: undefined } as const;
    const body: components['schemas']['AppAccess'] = { scope, mode, roles: [...roles], enrollment,
      ...(defaultRole === undefined ? {} : { defaultRole }), identityBindingId: placement.id,
      issuer: observed.issuer, callback: placement.command.callback,
      evidence: [{ source: 'application', freshness: 'current', observedAt: new Date().toISOString(),
        result: enrollment === 'verified' ? 'verified' : 'unknown',
        reference: observed.state === 'unsupported' ? 'App access authority unavailable' : 'App access authority observed' }],
    };
    return { status: 200, body };
  });

  async function call(placement: AppAccessPlacement, intent: AppAccessGrantIntent, expectedHostingDeploymentId?: string) {
    const result = await worker.call('app-access-grants', { ...placement.command, intent, ...(expectedHostingDeploymentId ? { expectedHostingDeploymentId } : {}) });
    return result.ok ? result.body : undefined;
  }
  const grants = bindOperatorReader(contract, context, 'listAppAccessGrants', async (personId, { path, query }) => {
    const access = await authorize(personId, path);
    if (access.status !== undefined) return { status: access.status };
    if (!access.placement) return { status: 200, body: { items: [] } };
    const intent = AppAccessGrantIntentSchema.safeParse({ action: 'list', limit: Math.min(25, Number(query.limit ?? 25)),
      ...(query.cursor === undefined ? {} : { after: query.cursor }) }).data;
    if (!intent) return { status: 400, reason: 'Open the first page of app access grants and try again.' };
    const result = await call(access.placement, intent);
    if (!await access.current()) return { status: 503, reason: recheck };
    if (AppAccessGrantErrorSchema.safeParse(result).data?.error === 'unsupported') return { status: 200, body: { items: [] } };
    const page = AppAccessGrantPageSchema.safeParse(result).data;
    return page ? { status: 200, body: page } : { status: 503, reason: recheck };
  });

  const invite = bindProtectedOperation(contract, context, 'inviteAppUser', async ({ operator, path, headers, body }) => {
    const personId = operator.person.id;
    const { address, role } = body as components['schemas']['AppUserInvite'];
    const split = address.lastIndexOf('@');
    const mailbox = address.slice(0, split) + address.slice(split).toLowerCase();
    const access = await authorize(personId, path);
    if (access.status !== undefined) return { status: access.status };
    const { placement, current, scope, label } = access;
    if (!placement) return { status: 409, reason: 'Connect and verify Shared Identity on this app environment first.' };
    const settled = await store.withAppDeploymentExecution<{ status: 409 | 422 | 503; reason: string } |
      { status: 201; body: object }>(scope.appId, async () => {
      if (!await current()) return { status: 503, reason: recheck } as const;
      const idempotencyKey = createHash('sha256').update(JSON.stringify([scope, personId, headers.get('Idempotency-Key')])).digest('hex');
      const result = await call(placement, { action: 'invite', idempotencyKey, address: mailbox, role });
      if (!await current()) return { status: 503, reason: recheck };
      const failure = AppAccessGrantErrorSchema.safeParse(result).data;
      if (failure?.error === 'unsupported') return { status: 409, reason: 'This app environment has not enabled invitations.' };
      if (failure?.error === 'conflict') return { status: 409, reason: 'This invitation request already exists with different details.' };
      if (failure?.error === 'invalid') return { status: 422, reason: 'Check the invited email address and select an available app role.' };
      const created = AppAccessInviteResultSchema.safeParse(result).data?.grant;
      if (!created || created.address !== mailbox || created.role !== role) return { status: 503, reason: recheck };
      if (created.status !== 'pending' || created.delivery !== 'unknown') return { status: 201, body: created };
      const attempt = randomUUID();
      const claim = AppAccessDeliveryClaimSchema.safeParse(await call(placement, { action: 'claim_delivery', id: created.id, attempt })).data;
      if (!claim || claim.grant.id !== created.id || claim.grant.address !== mailbox || claim.grant.role !== role || !await current()) {
        return { status: 503, reason: recheck };
      }
      if (!claim.claimed) return { status: 201, body: claim.grant };
      const link = new URL('/invite/' + created.id, placement.command.callback).href;
      const message = await context.email.send({ correlationId: created.id, to: [mailbox], subject: 'You’re invited to ' + label,
        text: ['You’re invited to ' + label + ' (' + scope.environment + ') as ' + role + '.',
          'Open ' + link + ' and sign in with the identity that owns this email address.',
          'Confirm the invitation in the app before ' + created.expiresAt + '.'].join('\n\n'),
      }).catch(() => undefined);
      const recorded = AppAccessInviteResultSchema.safeParse(await call(placement, { action: 'record_delivery', id: created.id, attempt,
        delivery: message?.accepted ? 'sent' : 'failed' })).data?.grant;
      if (!await current()) return { status: 503, reason: recheck };
      return { status: 201, body: recorded?.id === created.id && recorded.address === mailbox && recorded.role === role ? recorded : claim.grant } as const;
    });
    return settled ?? { status: 409, reason: 'Another app change is in progress. Wait for it to finish, then retry.' };
  });
  const reviews = appAccessReviews(store, installationId, siteOrigin, authorize, call);
  const plan = bindProtectedOperation(contract, context, 'planAppAccessChange', ({ operator, path, body, headers }) => {
    const input = body as components['schemas']['AppAccessChange'];
    if (input.action !== 'revoke_app_grant') return Promise.resolve({ status: 422 as const, reason: 'This app does not support reviewing enrollment changes yet.' });
    return reviews.preview(operator.person.id, path, input.grantId, headers.get('Idempotency-Key')!);
  });
  return { readers: [policy, grants], routes: [invite, plan], reviews };
}
