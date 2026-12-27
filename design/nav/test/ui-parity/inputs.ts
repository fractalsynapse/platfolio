import type { PageInputs } from '../../../../apps/web/src/server/page-inputs.d.ts';
import { current } from '../../../fixtures/runtime/session.ts';
import { productClient } from '../../../fixtures/operations/product.ts';
import { installationCheck } from '../../../fixtures/scenarios/inspection.ts';
import { alternatePage } from '../../../viewer/catalog/targets.ts';
import { catalog, type Screen } from '../../../viewer/catalog/index.ts';
import { entryOutcome } from '../../../fixtures/entities/outcome.ts';
import { agentInputs } from '../../src/server/agents.ts';
import { invoiceInputs } from '../../src/server/billing.ts';
import { decisionPage } from '../../src/server/decision.ts';
import { grantInputs } from '../../src/server/grant.ts';
import { selectionInputs } from '../../src/server/integration-destination.ts';
import { proposalInputs } from '../../src/server/proposal.ts';
import { providerInputs } from '../../src/server/provider.ts';

// Render independently from the web lane's own records. Never use the design
// response, the browser DOM or a screenshot to select or supply a view.
export function needsServerInputs(screen: Screen) {
  const url = new URL(screen.url!, 'http://localhost');
  const scenario = screen.scenario!;
  return (
    scenario === 'triage-authorize' ||
    !!alternatePage(screen) ||
    (scenario.startsWith('priorities-') && url.searchParams.has('ballot')) ||
    (scenario.startsWith('domains-') &&
      url.pathname.endsWith('/domains') &&
      !['domains-add', 'domains-details'].includes(scenario)) ||
    scenario === 'deployment-work' ||
    scenario === 'checkout-paused'
  );
}

function required<T>(data: T | Response): T {
  if (data instanceof Response) throw Error('Missing input document · ' + data.status);
  return data;
}

async function project(screen: Screen, url: URL): Promise<PageInputs> {
  const { state } = current();
  const segments = url.pathname.split('/');
  const entry = {
    url,
    params: { proposalId: segments.at(-1) },
    request: new Request(url),
    redirect: () => {
      throw Error('Unexpected redirect during input preparation');
    },
  };
  switch (alternatePage(screen)) {
    case 'decision':
      return { review: { decision: required(await decisionPage(entry, false)) } };
    case 'operation-decision':
      return { progress: { decision: required(await decisionPage(entry, true)) } };
    case 'grant':
      return { configuration: required(await grantInputs(entry)) };
    case 'inspection':
    case 'recovery-check': {
      const check = installationCheck(state, url.searchParams.get('inspect')!);
      if (!state.owner || !check) throw Error('Owner inspection unavailable');
      const inspection = { ...check, back: '/dashboard/administration' };
      return url.pathname.endsWith('/recovery')
        ? { recovery: { inspection } }
        : { administration: { inspection } };
    }
    case 'billing':
      return { development: required(await invoiceInputs(entry)) };
    case 'agents':
      return { settings: required(await agentInputs(entry)) };
    case 'integration-destination':
      url.searchParams.set('id', segments[2]!);
      return { integration: required(await selectionInputs(entry)) };
    case 'provider':
      url.searchParams.set('team', segments[3]!);
      return { connection: required(await providerInputs(entry)) };
  }
  if (url.searchParams.has('ballot')) return { allocation: required(await proposalInputs(entry)).allocation };
  if (state.scenario === 'checkout-paused') return { checkoutPaused: true };
  if (state.scenario === 'deployment-work') {
    const team = state.teams.find((t) => t.slug === segments[3]);
    if (!team) throw Error('Unknown deployment team');
    const response = await productClient().GET('/teams/{teamId}/deployments', {
      params: { path: { teamId: team.id }, query: { limit: 100 } },
    });
    if (!response.data) throw Error('Missing deployments');
    return { work: response.data.items };
  }
  if (state.scenario.startsWith('domains-') && url.pathname.endsWith('/domains')) {
    const { mode, hostname, provider } = state.domains;
    return { choice: { mode, hostname, provider } };
  }
  return {};
}

export async function serverInputs(path: string) {
  const { state, screen: id } = current();
  const screen = catalog.screens[id]!;
  if (screen.url !== path) throw Error('Unexpected request for paired inputs');
  const pageInputs = needsServerInputs(screen)
    ? await project(screen, new URL(path, state.installation.origin))
    : {};
  if (state.mode === 'unsupported' || state.mode === 'unavailable') pageInputs.captureIssue = state.mode;
  return { pageInputs, workspaceOutcome: entryOutcome(state) };
}
