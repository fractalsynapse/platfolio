import type { components } from '@platfolio/api-contract/product-types';
import type { productClient } from './product.ts';

type Client = ReturnType<typeof productClient>;
type Schemas = components['schemas'];

export async function teamIntegrations(request: Request, teamId: string, owner: boolean, role: 'hub' | 'spoke', client: Client) {
  const url = new URL(request.url);
  const view: 'installed' | 'integrations' = url.searchParams.get('view') === 'installed' ? 'installed' : 'integrations';
  const integrationId = url.searchParams.get('integration');
  const search = url.searchParams.get('q')?.trim() ?? '';
  const add = owner && role === 'spoke' && url.searchParams.has('add');
  const activeCursor = view === 'installed' ? url.searchParams.get('cursor') ?? undefined : undefined;
  const cursor = view === 'integrations' ? url.searchParams.get('cursor') ?? undefined : undefined;
  const [installed, catalog, releases, integration, platformList, candidates] = await Promise.all([
    client.GET('/teams/{teamId}/integrations/installed', {
      params: { path: { teamId }, query: { limit: 100, ...(activeCursor ? { cursor: activeCursor } : {}) } },
    }).catch(() => undefined),
    view === 'integrations' && !integrationId && !add ? client.GET('/integrations', { params: { query: {
      limit: 30, ...(search ? { q: search } : {}), ...(cursor ? { cursor } : {}),
    } } }).catch(() => undefined) : undefined,
    integrationId ? client.GET('/integrations/{integrationId}/releases', {
      params: { path: { integrationId }, query: { limit: 30, ...(cursor ? { cursor } : {}) } },
    }).catch(() => undefined) : undefined,
    integrationId ? client.GET('/integrations/{integrationId}', { params: { path: { integrationId } } }).catch(() => undefined) : undefined,
    role === 'spoke' ? client.GET('/teams/{teamId}/apps', { params: { path: { teamId }, query: { limit: 100 } } }).catch(() => undefined) : undefined,
    view === 'installed' && role === 'hub' ? client.GET('/teams/{teamId}/integrations/staging-candidates', {
      params: { path: { teamId }, query: { limit: 100 } },
    }).catch(() => undefined) : undefined,
  ]);
  let imported: Schemas['IntegrationPackageValidation'] | undefined;
  let error: string | undefined;
  let next: string | undefined;
  if (request.method === 'POST' && owner) {
    const form = await request.formData().catch(() => null);
    const value = (key: string) => String(form?.get(key) ?? '').trim();
    const requestKey = value('requestKey');
    const packageName = value('package');
    if (value('action') === 'validate' && add) {
      const response = await client.POST('/teams/{teamId}/integrations/validations', {
        params: { path: { teamId }, header: { 'Idempotency-Key': requestKey } },
        body: { package: packageName, version: value('version') },
      }).catch(() => undefined);
      imported = response?.data;
      if (!imported) error = response?.error?.detail ?? 'Enter a compatible package name and exact published npm version.';
    } else {
      const action = value('action') as Schemas['IntegrationActivationPreview']['action'];
      const platformId = value('platformId');
      const current = installed?.data?.items.find(item => item.package === packageName && (item.platformId ?? '') === platformId);
      const revision = value('revision');
      const expectedRevision = revision ? Number(revision) : current?.scope === 'workspace' ? 0 : current?.revision ?? 0;
      const releaseId = value('releaseId');
      const validationId = value('validationId');
      const response = await client.POST('/teams/{teamId}/integrations/plans', {
        params: { path: { teamId }, header: { 'Idempotency-Key': requestKey } },
        body: { package: packageName, action: action === 'enable' && current?.state === 'enabled' && current.scope !== 'workspace' ? 'update' : action,
          expectedRevision, ...(platformId ? { platformId } : {}), ...(releaseId ? { releaseId } : {}),
          ...(validationId ? { validationId } : {}) },
      }).catch(() => undefined);
      if (response?.data) next = '/dashboard/changes/' + encodeURIComponent(response.data.id);
      else error = response?.error?.detail ?? 'Platfolio couldn’t prepare this integration change.';
    }
  }
  return { view, add, search, imported, error, next, installed: installed?.data,
    candidates: candidates?.data?.items ?? [], catalog: catalog?.data, releases: releases?.data, integration: integration?.data, platforms: platformList?.data?.items ?? [],
  };
}
