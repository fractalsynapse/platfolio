import type { KernelContext } from '@platfolio/kernel';
import { identifyOperator } from './operator.ts';

export async function readAvatarAsset(context: KernelContext, request: Request, id: string) {
  const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
  if (!/^[a-f0-9]{64}$/.test(id)) return new Response(null, { status: 404, headers });
  try {
    const identity = request.headers.has('Authorization') ? await identifyOperator(context, request) : undefined;
    const bytes = await context.store.readProfileAvatar(id, identity?.status === 200 ? identity.operator.person.id : undefined);
    return bytes ? new Response(new Uint8Array(bytes), { headers: { ...headers, 'Content-Type': 'image/webp' } })
      : new Response(null, { status: 404, headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
