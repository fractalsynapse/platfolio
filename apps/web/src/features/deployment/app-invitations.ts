import { randomUUID } from 'node:crypto';
import type { createProductClient } from '@platfolio/ui/sdk';
import type { components } from '@platfolio/api-contract/product-types';

type Client = ReturnType<typeof createProductClient>;
type Policy = components['schemas']['AppAccess'];
type Address = { teamId: string; appId: string; environment: string };
const grants = '/teams/{teamId}/apps/{appId}/environments/{environment}/app-access/grants' as const;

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
  if (revoking) {
    const result = await client.POST('/teams/{teamId}/apps/{appId}/environments/{environment}/app-access/plans', {
      params: { path, header: { 'Idempotency-Key': key } }, body: { action: 'revoke_app_grant', grantId: String(form?.get('grantId') ?? '') },
    }).catch(() => null);
    if (result?.data) return { redirectTo: '/dashboard/changes/' + encodeURIComponent(result.data.id) } as const;
    error = result?.error?.detail ?? 'Platfolio couldn’t review this grant. Check the app’s identity connection and reload App access.';
  } else if (form && canInviteAppUser(policy)) {
    const result = await client.POST(grants, { params: { path, header: { 'Idempotency-Key': key } }, body: { address, role } }).catch(() => null);
    if (result?.data) return { redirectTo: url.pathname + '?view=app-access&invited=' + encodeURIComponent(result.data.id) } as const;
    error = result?.error?.detail ?? 'Platfolio couldn’t send the invitation. Check the app’s identity connection and try again.';
    if (result?.response.status === 409) key = randomUUID();
  }
  const after = url.searchParams.get('cursor');
  const page = policy.enrollment === 'verified' ? await client.GET(grants, {
    params: { path, query: { ...(after ? { cursor: after } : {}) } },
  }).catch(() => null) : undefined;
  const invited = url.searchParams.get('invited');
  return { page: page?.data, unavailable: page !== undefined && !page?.data,
    form: { address, role, key, error }, showForm: !revoking && canInviteAppUser(policy) && (Boolean(form) || url.searchParams.has('invite')),
    revokeError: revoking ? error : undefined,
    ...(invited ? { invited: page?.data?.items.find(({ id }) => id === invited) } : {}),
  };
}
