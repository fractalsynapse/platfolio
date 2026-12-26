import { randomUUID } from 'node:crypto';
import type { createProductClient } from '@platfolio/ui/sdk';
import type { components } from '@platfolio/api-contract/product-types';

type Client = ReturnType<typeof createProductClient>;
type Policy = components['schemas']['AppAccess'];
type Address = { teamId: string; appId: string; environment: string };
const grants = '/teams/{teamId}/apps/{appId}/environments/{environment}/app-access/grants' as const;
const recoveryPath = '/teams/{teamId}/apps/{appId}/environments/{environment}/app-access/recovery' as const;

export function canInviteAppUser(policy: Policy) {
  return policy.enrollment === 'verified' && policy.mode !== 'closed' && policy.roles.length > 0;
}

export async function appInvitationPage(client: Client, path: Address, request: Request, url: URL, policy: Policy) {
  const form = request.method === 'POST' ? await request.formData().catch(() => null) : undefined;
  const address = String(form?.get('address') ?? '');
  const role = String(form?.get('role') ?? (policy.roles.length === 1 ? policy.roles[0] : ''));
  let key = String(form?.get('requestKey') ?? randomUUID());
  let error: string | undefined;
  const revoking = form?.get('intent') === 'revoke';
  const recovering = form?.get('intent') === 'recover';
  const recoveryAction = form?.get('intent') === 'configure-recovery' ? 'configure' :
    form?.get('intent') === 'disconnect-recovery' ? 'disconnect' : undefined;
  const mode = form?.get('mode');
  const enrollment = form?.get('intent') === 'enrollment';
  const reviewing = revoking || enrollment || recovering;
  let recoveryError: string | undefined;
  if (form && recoveryAction) {
    const revision = Number(form.get('recoveryRevision'));
    const body = recoveryAction === 'configure' ? { action: recoveryAction, revision,
      encryptedHandoff: String(form.get('encryptedHandoff') ?? '') } as const : { action: recoveryAction, revision } as const;
    const result = await client.PUT(recoveryPath, { params: { path, header: { 'Idempotency-Key': key } }, body }).catch(() => null);
    if (result?.data) return { redirectTo: url.pathname + '?view=app-access#account-recovery' } as const;
    recoveryError = result?.error?.detail ?? 'Platfolio couldn’t verify the recovery delegation.';
  } else if (reviewing) {
    const change: components['schemas']['AppAccessChange'] | undefined = recovering || revoking
      ? { action: recovering ? 'recover_app_account' : 'revoke_app_grant', grantId: String(form?.get('grantId') ?? '') } :
      mode === 'closed' || mode === 'invite_only' || mode === 'public' ? { action: 'change_enrollment', mode,
        ...(mode === 'public' ? { defaultRole: role } : {}) } : undefined;
    const result = change && await client.POST('/teams/{teamId}/apps/{appId}/environments/{environment}/app-access/plans', {
      params: { path, header: { 'Idempotency-Key': key } }, body: change,
    }).catch(() => null);
    if (result?.data) return { redirectTo: '/dashboard/changes/' + encodeURIComponent(result.data.id) } as const;
    error = result?.error?.detail ?? 'Platfolio couldn’t review this change. Check the app’s identity connection and reload App access.';
  } else if (form && canInviteAppUser(policy)) {
    const result = await client.POST(grants, { params: { path, header: { 'Idempotency-Key': key } }, body: { address, role } }).catch(() => null);
    if (result?.data) return { redirectTo: url.pathname + '?view=app-access&invited=' + encodeURIComponent(result.data.id) } as const;
    error = result?.error?.detail ?? 'Platfolio couldn’t send the invitation. Check the app’s identity connection and try again.';
    if (result?.response.status === 409) key = randomUUID();
  }
  const after = url.searchParams.get('cursor');
  // Both reads verify the same deployment under the worker's exclusive hosting operation.
  const page = policy.enrollment === 'verified' ? await client.GET(grants, {
    params: { path, query: { ...(after ? { cursor: after } : {}) } },
  }).catch(() => null) : undefined;
  const recovery = policy.identityBindingId
    ? await client.GET(recoveryPath, { params: { path } }).catch(() => null) : undefined;
  const invited = url.searchParams.get('invited');
  return { page: page?.data, unavailable: page !== undefined && !page?.data,
    form: { address, role, key, error }, showForm: !reviewing && !recoveryAction && canInviteAppUser(policy) && (Boolean(form) || url.searchParams.has('invite')),
    recovery: recovery?.data, recoveryError, recoveryEditing: url.searchParams.has('configureRecovery') || Boolean(recoveryError), path,
    reviewError: reviewing ? error : undefined,
    ...(invited ? { invited: page?.data?.items.find(({ id }) => id === invited) } : {}),
  };
}
