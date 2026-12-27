import { decisionScenarios, gatewayDecision } from '../../fixtures/scenarios/decisions.ts';
import type { Screen } from './index.ts';

// Literal segments take precedence over [id] and catch-all routes.
export function specificity(a: string, b: string) {
  const rank = (s: string) => (s.startsWith('[...') ? 2 : s.startsWith('[') ? 1 : 0);
  const left = a.split('/'),
    right = b.split('/');
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const delta = rank(left[i]!) - rank(right[i]!);
    if (delta) return delta;
  }
  return left.length - right.length;
}

export function identityTarget(screen: Screen) {
  return (
    screen.scenario === 'identity' ||
    screen.scenario?.startsWith('identity-') ||
    !!screen.url?.startsWith('/identity/')
  );
}

// Match the reviewed route allowlist, including its single optional thread suffix.
export function routePattern(page: string) {
  const path = ('/' + page).replace(/\/index$/, '') || '/';
  return new RegExp('^' + path.replace(/\[\w+\]/g, '[^/]+').replace('/[...thread]', '(?:/feedback/[^/]+)?') + '$');
}

// The operator and the application visitor have separate documents. Only
// these two local hosts have a companion operator route in the catalog.
export function applicationHost(screen: Screen) {
  const url = new URL(screen.url!, 'http://localhost');
  if (screen.scenario === 'report-external' && url.pathname === '/external/starter-web/domains')
    return 'report-host';
  if (
    screen.scenario?.startsWith('enroll-') &&
    url.pathname === '/external/workbench' &&
    url.searchParams.has('enroll')
  )
    return 'enroll';
}

// Keep impact reporting and parity comparisons on the same side of preview rewrites.
export function alternatePage(screen: Screen) {
  const url = new URL(screen.url!, 'http://localhost');
  const query = url.searchParams;
  const scenario = screen.scenario!;
  const decision = url.pathname.startsWith('/dashboard/operations/') ? 'operation-decision' : 'decision';
  if (scenario === 'managed') return 'dashboard/mockup-managed-app/[state]';
  const submitted = scenario === 'store-spoke-cloudflare-disconnect' || scenario === 'service-backup';
  if ((submitted || Object.hasOwn(decisionScenarios, scenario)) && !gatewayDecision(scenario)) return decision;
  const host = applicationHost(screen);
  if (host) return host;
  if (scenario.startsWith('provider-')) return query.has('grant') ? 'grant' : decision;
  if (
    query.has('invoice') &&
    (scenario.startsWith('commerce-development-invoice') || scenario === 'commerce-development-payment-due')
  )
    return 'billing';
  if (query.has('agent')) return 'agents';
  if (query.has('inspect')) return url.pathname.endsWith('/recovery') ? 'recovery-check' : 'inspection';
  if (query.has('choose') && scenario.startsWith('store-')) return 'integration-destination';
  if (query.has('step') && url.pathname.endsWith('/connections/server')) return 'provider';
}
