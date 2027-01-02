import {launchAuthorization} from '../../../fixtures/operations/connections.ts';
import {orderedTeams} from '../../../../apps/web/src/server/team.ts';
import type { AstroGlobal } from 'astro';
import { current } from '../../../fixtures/runtime/session.ts';

export async function providerInputs(Astro: Pick<AstroGlobal, 'url' | 'request' | 'redirect'>) {
  const { state } = current();
  const team = state.teams.find((t) => t.id === Astro.url.searchParams.get('team') && t.role === 'owner');
  const step = Astro.url.searchParams.get('step') ?? '';
  if (!team) return new Response(null, { status: 404 });
  const back = '/dashboard/teams/' + team.slug + '/connections';
  const connection = state.access.byTeam.get(team.id)?.find((row) => row.id === step);
  if (!connection) return new Response(null, { status: 404 });
  const launch=['launch-connect','launch-grant'].includes(state.scenario) && step==='railway';
  const authorization=launchAuthorization(state);
  if (launch && (team.id!=='fractalsynapse' || !authorization?.pending())) return new Response(null,{status:409});
  const next = 'authorize';
  const title = 'Authorize ' + connection.label;
  const description = 'Allow ' + team.displayName + ' to use the selected example account.';
  const evidence = 'Access stays inside the simulated installation.';
  const label = 'Allow access';
  if (Astro.request.method === 'POST') {
    const form = await Astro.request.formData();
    if (launch && form.get('next')==='cancel') {
      const target=authorization?.finish(false);
      return target ? Astro.redirect(target,303) : new Response(null,{status:409});
    }
    if (form.get('next') !== next) return new Response(null, { status: 409 });
    if (launch) {
      const target=authorization?.finish(true);
      return target ? Astro.redirect(target,303) : new Response(null,{status:409});
    }
    connection.status = 'verified';
    if (connection.evidence) connection.evidence.result = 'verified';
    return Astro.redirect(back + '/' + step, 303);
  }
  const view = {
    access: {
      team,
      teams: orderedTeams(state.teams),
      review: { title, description, evidence, next, label, back, error: false, cancelConsent:launch },
    },
  };
  return view;
}
