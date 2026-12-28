import {orderedTeams} from '../../../../apps/web/src/server/team.ts';
import type { AstroGlobal } from 'astro';
import { current } from '../../../fixtures/runtime/session.ts';
import { providerPath, providerTask, startProvider } from '../../../fixtures/operations/providers.ts';

export async function grantInputs(Astro: Pick<AstroGlobal, 'url' | 'request' | 'redirect'>) {
  const { state } = current();
  const task = providerTask(state);
  const team = state.teams.find((row) => row.id === 'product-engineering' && row.role === 'owner');
  if (!task || !team || Astro.url.searchParams.get('grant') !== task.task)
    return new Response(null, { status: 404 });
  const wrong = task.phase === 'blocked' && !state.change?.approval;
  let error = wrong;
  if (Astro.request.method === 'POST') {
    const form = await Astro.request.formData();
    if (form.get('resource') === task.resource) {
      startProvider(state, true);
      return Astro.redirect('/dashboard/changes/provider-' + task.task, 303);
    }
    error = true;
  }
  const title = task.subject;
  const guidance =
    task.phase === 'needed'
      ? 'Access to ' + task.resource + ' is required before this task can continue.'
      : task.changes[1];

  const pageProps = { title, team, task, error, guidance, providerPath, teams: orderedTeams(state.teams) } as const;
  const view = { grant: pageProps };
  return view;
}
