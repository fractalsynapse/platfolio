import type { components } from '@platfolio/api-contract/product-types';
import type { productClient } from './product.ts';

type Client = ReturnType<typeof productClient>;
type SubmissionInput = components['schemas']['IntegrationSubmissionInput'];

export async function integrationSubmissions(request: Request, client: Client, teamId: string, owner: boolean) {
  const query = new URL(request.url).searchParams;
  const submissionId = query.get('submission');
  const cursor = query.get('cursor') ?? undefined;
  let error: string | undefined;
  let created: string | undefined;
  if (request.method === 'POST' && owner) {
    const form = await request.formData().catch(() => null);
    const value = (name: string) => String(form?.get(name) ?? '').trim();
    const result = await client.POST('/teams/{teamId}/publishing/integration-submissions', {
      params: { path: { teamId }, header: { 'Idempotency-Key': value('requestKey') } },
      body: { package: value('package'), version: value('version'), source: value('source'), notes: value('notes'),
        proof: value('proof') as SubmissionInput['proof'] },
    }).catch(() => undefined);
    created = result?.data?.id;
    if (!created) error = result?.error?.detail ?? 'Platfolio couldn’t submit this release. Check the exact package version and publisher evidence.';
  }
  const selected = submissionId ? await client.GET('/teams/{teamId}/publishing/integration-submissions/{submissionId}', {
    params: { path: { teamId, submissionId } },
  }).catch(() => undefined) : undefined;
  const list = submissionId ? undefined : await client.GET('/teams/{teamId}/publishing/integration-submissions', {
    params: { path: { teamId }, query: { limit: 30, ...(cursor ? { cursor } : {}) } },
  }).catch(() => undefined);
  return { created, error, selected, list };
}
