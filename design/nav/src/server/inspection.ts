import type { AstroGlobal } from 'astro';
import { current } from '../../../fixtures/runtime/session.ts';
import { installationCheck } from '../../../fixtures/scenarios/inspection.ts';

export async function inspectionPage(Astro: Pick<AstroGlobal, 'request'|'redirect'|'url'>) {
  const { state } = current();
  const step = Astro.url.searchParams.get('inspect')!;
  const check = installationCheck(state, step);
  if (!state.owner || !check) return new Response(null,{status:404});
  const back = '/dashboard/administration';
  if (
    Astro.request.method === 'POST' &&
    (!check.confirmation || (await Astro.request.formData()).has('confirm'))
  ) {
    state.admin.visited.add(step);
    if (check.next === 'restored') state.owner.setup.vault = 'ready';
    return Astro.redirect(check.next.startsWith('/') ? check.next : back + '?inspect=' + check.next, 303);
  }
  return { ...check, back };
}
