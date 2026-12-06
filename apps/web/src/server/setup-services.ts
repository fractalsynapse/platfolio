import type { components } from '@platfolio/api-contract/product-types';
import type { productClient } from './product.ts';
import { redirect } from './session.ts';

type Setup = components['schemas']['Setup'];
type Client = ReturnType<typeof productClient>;

export function setupMarketplaceTeam(setup: Setup) {
  if (setup.next?.rel !== 'marketplace-connection') return;
  const match = /^\/api\/v2\/teams\/([^/]+)\/marketplace-connection$/.exec(new URL(setup.next.href).pathname);
  if (match?.[1]) return { teamId: decodeURIComponent(match[1]) };
}

export function marketplaceAuthorization(url: URL) {
  const id = url.searchParams.get('enrollmentIntentId');
  if (id && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) return id;
}

export async function submitSetupServices(request: Request, sdk: Client, path: NonNullable<ReturnType<typeof setupMarketplaceTeam>>,
  setup: Setup, services: { connection: components['schemas']['MarketplaceConnection'] | undefined;
    registry: components['schemas']['Registry'] | undefined },
  authorization?: string) {
  const { connection, registry } = services;
  const form = await request.formData().catch(() => null);
  const action = form?.get('setupAction');
  const reauthorize = action === 'reauthorize-marketplace';
  if (reauthorize && !authorization) return { error: 'Open a fresh authorization from this workspace on the hub.' };
  if (!reauthorize && action !== 'services' && action !== 'skip-marketplace') return { error: 'Submit the setup form again.' };
  const marketplace = reauthorize || (action === 'services' && form?.get('marketplace') === 'on');
  if (marketplace && !connection?.hubTeamId) return { error: 'Check the workspace’s marketplace connection and try again.' };
  const header = { 'Idempotency-Key': String(form?.get('requestKey') ?? '') };
  if (!reauthorize) {
    const saved = await sdk.PUT('/setup', { params: { header }, body: { marketplace, registry: registry?.mode ?? 'included' } }).catch(() => null);
    if (!saved?.data) return { error: saved?.error?.detail ?? saved?.error?.title ?? 'Platfolio couldn’t save the setup choices.' };
  }
  if (!marketplace || setup.marketplace === 'connected') return { response: redirect('/dashboard/setup') };
  const operation = await sdk.POST('/teams/{teamId}/marketplace-connection', { params: { path, header },
    body: { hubTeamId: connection!.hubTeamId!, enable: true,
      ...(reauthorize && authorization ? { enrollmentIntentId: authorization } : {}) } }).catch(() => null);
  if (!operation?.data) return { error: operation?.error?.detail ?? operation?.error?.title ?? 'Platfolio couldn’t start marketplace enrollment.' };
  const query = new URLSearchParams({ from: 'setup', ...(reauthorize && authorization ? { enrollmentIntentId: authorization } : {}) });
  return { response: redirect('/dashboard/operations/' + encodeURIComponent(operation.data.id) + '?' + query) };
}
