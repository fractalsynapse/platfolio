import {orderedTeams} from '../../../../apps/web/src/server/team.ts';
import type { AstroGlobal } from 'astro';
import { stages } from '../../../fixtures/scenarios/ssh.ts';
import { current } from '../../../fixtures/runtime/session.ts';

export async function providerInputs(Astro: Pick<AstroGlobal, 'url' | 'request' | 'redirect'>) {
  const { state } = current();
  const team = state.teams.find((t) => t.id === Astro.url.searchParams.get('team') && t.role === 'owner');
  const step = Astro.url.searchParams.get('step') ?? '';
  if (!team) return new Response(null, { status: 404 });
  const back = '/dashboard/teams/' + team.slug + '/connections';
  const connection = state.access.byTeam.get(team.id)?.find((row) => row.id === step);
  const ssh = Object.hasOwn(stages, step) ? stages[step] : undefined;
  if (!ssh && !connection) return new Response(null, { status: 404 });
  const [title, description, evidence, next, label] = ssh ?? [
    'Authorize ' + connection?.label,
    'Allow ' + team.displayName + ' to use the selected example account.',
    'Access stays inside the simulated installation.',
    'authorize',
    'Allow access',
  ];
  if (Astro.request.method === 'POST') {
    const form = await Astro.request.formData();
    if (!next || form.get('next') !== next) return new Response(null, { status: 409 });
    if (connection) {
      connection.status = 'verified';
      if (connection.evidence) connection.evidence.result = 'verified';
      return Astro.redirect(back + '/' + step, 303);
    }
    if (next === 'key-verified')
      state.access.byTeam.get(team.id)!.find((row) => row.id === 'server')!.status = 'verified';
    return Astro.redirect(back + '/server?step=' + next, 303);
  }
  const view = {
    access: {
      team,
      teams: orderedTeams(state.teams),
      review: { title, description, evidence, next, label, back, error: step === 'expired' },
    },
  };
  return view;
}
