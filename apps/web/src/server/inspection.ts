import type { productClient } from './product.ts';
import type { PageInputs } from './page-inputs.d.ts';

// Only the authorized setup response may select an active diagnostic. An
// inspect query cannot manufacture a successful recovery or owner challenge.
export async function readInspection(
  client: ReturnType<typeof productClient>,
  url: URL,
): Promise<PageInputs['administration']> {
  const step = url.searchParams.get('inspect');
  if (!step) return;
  const result = await client.GET('/setup').catch(() => null);
  const data = result?.data?.inspection;
  if (!data || data.step !== step) return;
  return {
    inspection: {
      title: data.subject,
      detail: data.detail,
      status: data.status,
      blocked: data.blocked,
      items: data.facts.map(({ name, value }) => [name, value]),
      action: data.recommendation,
      confirmation: data.confirmation,
      back: '/dashboard/administration',
    },
  };
}
