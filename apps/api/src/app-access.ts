import { createHash, randomUUID } from 'node:crypto';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { customerLaunch } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { AppAccessDeliveryClaimSchema, AppAccessGrantErrorSchema, AppAccessGrantIntentSchema, AppAccessGrantPageSchema,
  AppAccessInviteResultSchema, AppAccessWorkerReadSchema, AppRecoveryStateSchema, type AppAccessGrantIntent } from '../../../packages/contracts/src/app-access-authority.ts';
import { AppRecoveryWorkerSchema, AppSecretEnvelopeSchema, type AppRecoveryWorker } from '../../../packages/contracts/src/customer-hosting-commands.ts';
import { appAccessTarget, type AppAccessPlacement } from '@platfolio/deployments/app-access-target';
import { appAccessReviews } from '@platfolio/deployments/app-access-reviews';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import type { AppDeploymentRecord } from '../../../packages/contracts/src/app-deployment.ts';

const recheck = 'Platfolio could not verify app access on the active deployment. Check Dependencies and try again.';

export function bindAppAccess(contract: ProductContract, context: KernelContext, installationId: string,
  worker: ReturnType<typeof customerLaunch>, siteOrigin: string) {
  const { store, identity } = context;
  const authorize = appAccessTarget(store, installationId, worker.teamId, identity.config.issuer);
  async function readAuthority(placement: AppAccessPlacement) {
    const command = placement.command;
    const reply = 'dependencyId' in command ? await worker.call('read-provisioned-app-access', command)
      : await worker.call('read-app-access-authority', command);
    return reply.ok ? AppAccessWorkerReadSchema.safeParse(reply.body).data : undefined;
  }

  const policy = bindOperatorReader(contract, context, 'getAppAccess', async (personId, { path }) => {
    const access = await authorize(personId, path);
    if (access.status !== undefined) return { status: access.status };
    const { scope, placement, current } = access;
    if (!placement) return { status: 200, body: { mode: 'closed', roles: [], scope, enrollment: 'unconfigured' } };
    const observed = await readAuthority(placement);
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
    const command = placement.command;
    const action = { intent, ...(expectedHostingDeploymentId ? { expectedHostingDeploymentId } : {}) };
    const result = 'dependencyId' in command ? await worker.call('provisioned-app-access-grants', { ...command, ...action })
      : await worker.call('app-access-grants', { ...command, ...action });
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

  async function inviteUser(personId: string, path: Record<string, unknown>, address: string, key: string,
    invitation: { role: string } | { deploymentId: string }) {
    const split = address.lastIndexOf('@');
    const mailbox = address.slice(0, split) + address.slice(split).toLowerCase();
    const access = await authorize(personId, path);
    if (access.status !== undefined) return { status: access.status };
    const { placement, current, scope, label } = access;
    if (!placement || 'deploymentId' in invitation && placement.deploymentId !== invitation.deploymentId) {
      return { status: 409, reason: 'Verify App access on the selected deployment first.' } as const;
    }
    const send = async () => {
      if (!await current()) return { status: 503, reason: recheck } as const;
      let role: string | undefined;
      if ('role' in invitation) role = invitation.role;
      else {
        const observed = await readAuthority(placement);
        if (!observed || !await current()) return { status: 503, reason: recheck } as const;
        role = observed.state === 'observed' && observed.policy.enrollment === 'verified' && observed.policy.mode !== 'closed'
          ? observed.policy.administratorRole : undefined;
        if (!role) return { status: 422, reason: 'The app does not advertise a role for the first administrator.' } as const;
      }
      const idempotencyKey = createHash('sha256').update(JSON.stringify([scope, personId, key])).digest('hex');
      const result = await call(placement, { action: 'invite', idempotencyKey, address: mailbox, role });
      if (!await current()) return { status: 503, reason: recheck } as const;
      const failure = AppAccessGrantErrorSchema.safeParse(result).data;
      if (failure?.error === 'unsupported') return { status: 409, reason: 'This app environment has not enabled invitations.' } as const;
      if (failure?.error === 'conflict') return { status: 409, reason: 'This invitation request already exists with different details.' } as const;
      if (failure?.error === 'invalid') return { status: 422, reason: 'Check the invited email address and select an available app role.' } as const;
      const created = AppAccessInviteResultSchema.safeParse(result).data?.grant;
      if (!created || created.address !== mailbox || created.role !== role) return { status: 503, reason: recheck } as const;
      if (created.status !== 'pending' || created.delivery !== 'unknown') return { status: 201, body: created } as const;
      const attempt = randomUUID();
      const claim = AppAccessDeliveryClaimSchema.safeParse(await call(placement, { action: 'claim_delivery', id: created.id, attempt })).data;
      if (!claim || claim.grant.id !== created.id || claim.grant.address !== mailbox || claim.grant.role !== role || !await current()) {
        return { status: 503, reason: recheck } as const;
      }
      if (!claim.claimed) return { status: 201, body: claim.grant } as const;
      const link = new URL('/invite/' + created.id, placement.command.callback).href;
      const message = await context.email.send({ correlationId: created.id, to: [mailbox], subject: 'You’re invited to ' + label,
        text: ['You’re invited to ' + label + ' (' + scope.environment + ') as ' + role + '.',
          'Open ' + link + ' and sign in with the identity that owns this email address.',
          'Confirm the invitation in the app before ' + created.expiresAt + '.'].join('\n\n'),
      }).catch(() => undefined);
      const recorded = AppAccessInviteResultSchema.safeParse(await call(placement, { action: 'record_delivery', id: created.id, attempt,
        delivery: message?.accepted ? 'sent' : 'failed' })).data?.grant;
      if (!await current()) return { status: 503, reason: recheck } as const;
      return { status: 201, body: recorded?.id === created.id && recorded.address === mailbox && recorded.role === role ? recorded : claim.grant } as const;
    };
    // The deployment queue already owns the app lock for the first invitation.
    return await ('deploymentId' in invitation ? send() : store.withAppDeploymentExecution(scope.appId, send)) ??
      ({ status: 409, reason: 'Another app change is in progress. Wait for it to finish, then retry.' } as const);
  }
  const invite = bindProtectedOperation(contract, context, 'inviteAppUser', ({ operator, path, headers, body }) => {
    const { address, role } = body as components['schemas']['AppUserInvite'];
    return inviteUser(operator.person.id, path, address, headers.get('Idempotency-Key')!, { role });
  });
  async function inviteFirstAdministrator(record: AppDeploymentRecord, address: string) {
    const result = await inviteUser(record.actorId, record, address, 'first-administrator-' + record.id, { deploymentId: record.id });
    if (result.status === 503) return;
    if (result.status !== 201 || !('body' in result)) return 'failed' as const;
    return result.body.delivery === 'unknown' ? 'unconfirmed' as const : result.body.delivery;
  }
  type RecoveryInput = Omit<Extract<AppRecoveryWorker, { mode: 'read' }>, 'binding' | 'deploymentId'> |
    Omit<Extract<AppRecoveryWorker, { mode: 'configure' }>, 'binding' | 'deploymentId'> |
    Omit<Extract<AppRecoveryWorker, { mode: 'disconnect' }>, 'binding' | 'deploymentId'> |
    Omit<Extract<AppRecoveryWorker, { mode: 'send' }>, 'binding' | 'deploymentId'>;
  async function recover(placement: AppAccessPlacement, input: RecoveryInput) {
    const command = AppRecoveryWorkerSchema.safeParse({ ...input, binding: placement.command, deploymentId: placement.deploymentId }).data;
    if (!command) return { status: 422 };
    const result = await worker.call('app-sign-in-recovery', command);
    return { status: result.status ?? 503, body: result.ok ? result.body : undefined };
  }
  const recoveryPolicy = bindOperatorReader(contract, context, 'getAppRecoveryDelegation', async (personId, { path }, operator) => {
    if (operator?.claims.clientId !== 'platfolio-web') return { status: 403 };
    const access = await authorize(personId, path);
    if (access.status !== undefined) return { status: access.status };
    if (!access.placement) return { status: 409, reason: 'Verify the application’s sign-in connection first.' };
    const result = await recover(access.placement, { mode: 'read' });
    const body = AppRecoveryStateSchema.safeParse(result.body).data;
    return body && await access.current() ? { status: 200, body } : { status: 503, reason: recheck };
  });
  const recoverySetup = bindProtectedOperation(contract, context, 'setAppRecoveryDelegation', async ({ operator, path, headers, body }) => {
    if (operator.claims.clientId !== 'platfolio-web') return { status: 403 };
    const input = body as { action: 'configure'; revision: number; encryptedHandoff: string } | { action: 'disconnect'; revision: number };
    if (input.action === 'configure' && !AppSecretEnvelopeSchema.safeParse(input.encryptedHandoff).success) return { status: 422 };
    const access = await authorize(operator.person.id, path);
    if (access.status !== undefined) return { status: access.status };
    const { placement, current, scope } = access;
    if (!placement) return { status: 409, reason: 'Verify the application’s sign-in connection first.' };
    const updated = await store.withAppDeploymentExecution(scope.appId, async () => {
      if (!await current()) return { status: 412 } as const;
      const result = await recover(placement, input.action === 'configure'
        ? { mode: 'configure', revision: input.revision, requestKey: headers.get('Idempotency-Key')!, envelope: input.encryptedHandoff }
        : { mode: 'disconnect', revision: input.revision });
      const body = AppRecoveryStateSchema.safeParse(result.body).data;
      if (result.status === 412 || !await current()) return { status: 412 } as const;
      if (result.status === 422) return { status: 422, reason: 'Verify the dedicated user-management grant on the app’s identity realm.' } as const;
      return body ? { status: 200, body } as const : { status: 503, reason: recheck } as const;
    });
    return updated ?? { status: 409, reason: 'Wait for the current app change and try again.' };
  });
  const reviews = appAccessReviews(store, installationId, siteOrigin, authorize, call, Date.now, recover);
  const plan = bindProtectedOperation(contract, context, 'planAppAccessChange', ({ operator, path, body, headers }) => {
    const input = body as components['schemas']['AppAccessChange'];
    if (input.action === 'change_enrollment') return reviews.previewEnrollment(operator.person.id, path, input, headers.get('Idempotency-Key')!);
    if (input.action === 'recover_app_account') {
      if (operator.claims.clientId !== 'platfolio-web') return Promise.resolve({ status: 403 });
      return reviews.previewRecovery(operator.person.id, path, input.grantId, headers.get('Idempotency-Key')!);
    }
    return reviews.preview(operator.person.id, path, input.grantId, headers.get('Idempotency-Key')!);
  });
  return { readers: [policy, grants, recoveryPolicy], routes: [invite, plan, recoverySetup], reviews, inviteFirstAdministrator };
}
