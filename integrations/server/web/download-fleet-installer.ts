import type { components } from '../../../packages/api-contract/src/generated/product.d.ts';
import { productApiOrigin, type productClient } from '../../../apps/web/src/server/product.ts';
import { fleetInstallerFilename } from '../src/fleet/installer-filename.ts';

export async function downloadFleetInstaller(client: ReturnType<typeof productClient>, access: string, teamId: string,
  key: string, body: components['schemas']['SharedServerFleetInstallerInput']) {
  const prepared = await client.POST('/extensions/server/teams/{teamId}/fleet/installer', {
    params: { path: { teamId }, header: { 'Idempotency-Key': key } }, body,
  }).catch(() => null);
  if (prepared?.error?.code === 'verification_required') return { stepUp: true } as const;
  if (prepared?.data) {
    const file = await consumeFleetInstaller(access, teamId, prepared.data);
    if (file) return file;
  }
  return { error: prepared?.error?.detail ?? 'Platfolio could not verify this download. Download the current installer from Server runners.' } as const;
}

export async function consumeFleetInstaller(access: string, teamId: string, prepared: Pick<components['schemas']['SharedServerFleetInstaller'], 'download'>) {
  const url = URL.parse(prepared.download.href);
  const expected = '/api/v2/extensions/server/teams/' + encodeURIComponent(teamId) + '/fleet/installer/';
  if (!url?.pathname.startsWith(expected) || !/^[a-f0-9-]{36}$/.test(url.pathname.slice(expected.length))) return;
  const file = await fetch(new URL(url.pathname, productApiOrigin()), { redirect: 'error',
    headers: { Authorization: 'Bearer ' + access }, signal: AbortSignal.timeout(25000) }).catch(() => null);
  if (file?.ok && file.headers.get('content-type') === 'application/x-sh') return new Response(file.body, {
    headers: { 'Content-Type': 'application/x-sh', 'Cache-Control': 'no-store',
      'Content-Disposition': 'attachment; filename="' + fleetInstallerFilename + '"', 'X-Content-Type-Options': 'nosniff' },
  });
}
