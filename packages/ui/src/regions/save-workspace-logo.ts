import {avatarInputType, avatarLimit} from '@platfolio/api-contract/avatars';
import type {createProductClient} from '@platfolio/ui/sdk';

export async function saveWorkspaceLogo(client: ReturnType<typeof createProductClient>, teamId: string, spokeId: string, form: FormData) {
  let logo: string | null = null;
  if (form.get('action') === 'logo') {
    const file = form.get('upload');
    const url = String(form.get('logo') ?? '').trim();
    if (file && typeof file !== 'string' && file.size) {
      const type = avatarInputType(file.type);
      if (url || !type || file.size > avatarLimit) return 'Choose a single PNG, JPEG or WebP up to 1 MiB, or enter a URL.';
      logo = 'data:' + type + ';base64,' + Buffer.from(await file.arrayBuffer()).toString('base64');
    } else {
      if (!url.startsWith('https://')) return 'Choose an image or enter an HTTPS URL.';
      logo = url;
    }
  }
  const result = await client.PUT('/teams/{teamId}/spokes/{spokeId}/logo', {
    params: { path: {teamId, spokeId}, header: {
      'Idempotency-Key': String(form.get('key') ?? ''), 'If-Match': '"' + String(form.get('revision') ?? '') + '"',
    } }, body: {logo},
  }).catch(() => null);
  if (result?.response.status === 204) return;
  if (result?.response.status === 412) return 'The logo changed. Reload this page before saving again.';
  return result?.error?.detail ?? result?.error?.title ?? 'Unable to save the workspace logo.';
}
