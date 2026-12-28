import type { AstroGlobal } from 'astro';
import { redirect } from '../../../../apps/web/src/server/session.ts';

// The design installation has no bootstrap credential or password exchange.
export async function ownerAccess({ request }: Pick<AstroGlobal, 'request'>) {
  return request.method === 'POST' ? redirect('/dashboard/setup') : { showPassword: true };
}
