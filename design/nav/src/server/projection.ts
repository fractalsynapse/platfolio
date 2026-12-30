import { productClient } from '../../../fixtures/operations/product.ts';
import { proposalInputs } from './proposal.ts';
import type { APIContext } from 'astro';
import type { PageInputs } from '../../../../apps/web/src/server/page-inputs.d.ts';
import { current } from '../../../fixtures/runtime/session.ts';
import { gatewayDecision } from '../../../fixtures/scenarios/decisions.ts';
import { providerPath } from '../../../fixtures/operations/providers.ts';
import { agentInputs } from './agents.ts';
import { invoiceInputs } from './billing.ts';
import { decisionPage } from './decision.ts';
import { grantInputs } from './grant.ts';
import { inspectionPage } from './inspection.ts';
import { selectionInputs } from './integration-destination.ts';
import { providerInputs } from './provider.ts';

// A proposed state supplies data to the same route. Never replace the
// product page with an alternate review document to display these inputs.
export async function projection(
  ctx: APIContext,
  destination: URL,
): Promise<PageInputs | Response | undefined> {
  const { state: w } = current();
  const url = new URL(destination);
  const { pathname: path, searchParams: query } = url;
  const entry = { url, request: ctx.request, redirect: ctx.redirect };
  if (w.scenario === 'checkout-paused' && path === '/marketplace/field-notes/releases/0.2.1')
    return { checkoutPaused: true };
  if (path.startsWith('/proposals/') && query.has('ballot') && w.scenario.startsWith('priorities-')) {
    const data = await proposalInputs({ ...entry, params: { proposalId: path.split('/')[2] } });
    return data instanceof Response ? data : { allocation: data.allocation };
  }
  if (w.scenario === 'deployment-work' && /^\/dashboard\/teams\/[^/]+\/apps$/.test(path)) {
    const team = w.teams.find((t) => t.slug === path.split('/')[3]);
    if (team) {
      const latest = await productClient().GET('/teams/{teamId}/deployments', {
        params: { path: { teamId: team.id }, query: { limit: 100 } },
      });
      return { work: latest.data?.items };
    }
  }
  if (path.includes('/apps/') && path.endsWith('/domains')) {
    const dns = w.domains;
    const enabled =
      w.scenario.startsWith('domains-') &&
      [
        'wrong-zone',
        'missing',
        'managed',
        'needed',
        'failed',
        'review',
        'verified',
        'manual',
        'delegation',
        'return',
        'provider-review',
        'choose',
        'changed',
        'switch',
        'authorize',
      ].includes(dns.mode);
    if (enabled && ctx.request.method === 'POST') {
      const form = await ctx.request.clone().formData();
      const next = String(form.get('dns'));
      if (['review', 'manual', 'delegation', 'verified', 'switch', 'return'].includes(next)) {
        if (form.has('provider'))
          dns.provider = form.get('provider') === 'Secondary DNS' ? 'Secondary DNS' : 'Cloudflare';
        dns.mode = next;
        if (next === 'verified')
          for (const row of dns.items) {
            row.dns = 'verified';
            row.https = 'ready';
            row.endpoint = 'verified';
            Object.assign(row, { records: row.records.map((record) => ({ ...record, status: 'verified' })) });
          }
        return ctx.redirect(path, 303);
      }
    }
    if (enabled) return { choice: { mode: dns.mode, hostname: dns.hostname, provider: dns.provider } };
  }
  const pinned = w.change?.plan.action === 'redeploy' && w.change.plan.expected;
  if (w.scenario !== 'managed' && w.change?.decision && !pinned && !w.change.plan.publication?.taggedCompose && !gatewayDecision(w.scenario)) {
    const id = w.change.plan.id;
    const progress = path === '/dashboard/operations/' + id;
    if (progress || path === '/dashboard/changes/' + id) {
      const decision = await decisionPage(entry, progress);
      return decision instanceof Response
        ? decision
        : progress
          ? { progress: { decision } }
          : { review: { decision } };
    }
  }
  if (path.startsWith('/integrations/') && query.has('choose') && w.scenario.startsWith('store-')) {
    query.set('id', path.split('/')[2]!);
    const integration = await selectionInputs(entry);
    return integration instanceof Response ? integration : { integration };
  }
  if (
    path === '/dashboard/teams/fractalsynapse/development' &&
    query.has('invoice') &&
    (w.scenario.startsWith('commerce-development-invoice') ||
      w.scenario === 'commerce-development-payment-due')
  ) {
    const development = await invoiceInputs(entry);
    return development instanceof Response ? development : { development };
  }
  if (path === '/dashboard/teams/product-engineering/settings' && query.has('agent')) {
    const settings = await agentInputs(entry);
    return settings instanceof Response ? settings : { settings };
  }
  if (path.startsWith('/dashboard/administration') && query.has('inspect') && w.owner) {
    const inspection = await inspectionPage(entry);
    return inspection instanceof Response
      ? inspection
      : path.endsWith('/recovery')
        ? { recovery: { inspection } }
        : { administration: { inspection } };
  }
  if (path === providerPath && query.has('grant') && w.scenario.startsWith('provider-')) {
    const configuration = await grantInputs(entry);
    return configuration instanceof Response ? configuration : { configuration };
  }
  const provider = /^\/dashboard\/teams\/([^/]+)\/connections\/server$/.exec(path);
  if (provider && query.has('step')) {
    query.set('team', provider[1]!);
    const connection = await providerInputs(entry);
    return connection instanceof Response ? connection : { connection };
  }
}
