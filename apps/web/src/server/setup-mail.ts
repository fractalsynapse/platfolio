import { redirect } from './session.ts';
import type { productClient } from './product.ts';

export async function submitRelay(request: Request, client: ReturnType<typeof productClient>, returnTo: 'setup' | 'administration') {
  const form = await request.formData().catch(() => null);
  if (!form) return { error: 'Check the relay settings and try again.' };
  const transport = form.get('transport');
  if (transport !== 'tls' && transport !== 'starttls') return { error: 'Choose the encryption your relay supports.' };
  const result = await client.PUT('/setup/mail', {
    params: { header: { 'Idempotency-Key': String(form.get('requestKey') ?? '') } },
    body: { host: String(form.get('host') ?? '').trim(), port: Number(form.get('port')), username: String(form.get('username') ?? '').trim(),
      password: String(form.get('password') ?? ''), from: String(form.get('from') ?? '').trim(), transport },
  }).catch(() => null);
  if (result?.data) return { response: redirect('/dashboard/operations/' + encodeURIComponent(result.data.id) + '?from=' + returnTo) };
  return { error: result?.error?.detail ?? result?.error?.title ?? 'Platfolio couldn’t verify the relay.' };
}
