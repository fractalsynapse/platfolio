import {submitChoice} from '../../../fixtures/operations/dns-choice.ts';
import { productClient } from '../../../fixtures/operations/product.ts';
import { proposalInputs } from './proposal.ts';
import type { APIContext } from 'astro';
import type { PageInputs } from '../../../../apps/web/src/server/page-inputs.d.ts';
import { current } from '../../../fixtures/runtime/session.ts';
import { gatewayDecision } from '../../../fixtures/scenarios/decisions.ts';
import { observeGrant, grantPath } from '../../../fixtures/operations/providers.ts';
import { agentInputs } from './agents.ts';
import { invoiceInputs } from './billing.ts';
import { decisionPage } from './decision.ts';
import { inspectionPage } from './inspection.ts';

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
      const form = new URLSearchParams(await ctx.request.clone().text());
      if (form.has('dns')) {
        if (ctx.request.headers.get('origin')!==new URL(ctx.request.url).origin) return new Response(null,{status:403});
        return submitChoice(w,path,form) ? ctx.redirect(path,303) : new Response(null,{status:409});
      }
    }
    if (enabled) return { choice: { mode: dns.mode, hostname: dns.hostname, provider: dns.provider } };
  }
  const pinned = w.change?.plan.action === 'redeploy' && w.change.plan.expected;
  // A receipt POST already returns a complete linked operation and plan.
  // Let the normal gateway read them once and build the decision record.
  const receiptJob=w.change?.plan.action==='retain_release' && w.change.decision && 'record' in w.change.decision;
  const replacementJob=w.scenario==='service-replace' && w.change?.plan.action==='replace';
  if (!receiptJob && !replacementJob && w.scenario !== 'managed' && w.change?.plan.action!=='bind' && w.change?.decision && !pinned && !w.change.plan.publication?.taggedCompose && !gatewayDecision(w.scenario,w.change?.plan.action)) {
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
  if (
    path === '/dashboard/teams/fractalsynapse/development' &&
    query.has('invoice') &&
    (w.scenario.startsWith('commerce-development-invoice') ||
      w.scenario === 'commerce-development-payment-due')
  ) {
    const development = await invoiceInputs(entry);
    return development instanceof Response ? development : { development };
  }
  // The fallback key form uses the shared owner and expiry checks against the local client.
  // The separate key-issued entry still needs its one-time preview initialization.
  if (path === '/dashboard/teams/product-engineering/settings' && query.has('agent') && query.get('agent')!=='issue') {
    const settings = await agentInputs(entry);
    return settings instanceof Response ? settings : { settings };
  }
  if (path.startsWith('/dashboard/administration') && query.has('inspect') && w.owner && !w.admin.observation) {
    const inspection = await inspectionPage(entry);
    return inspection instanceof Response
      ? inspection
      : path.endsWith('/recovery')
        ? { recovery: { inspection } }
        : { administration: { inspection } };
  }
  if (path===grantPath(query.get('grant')) && ctx.request.method==='POST' && query.has('grant') && w.scenario.startsWith('provider-')) {
    const form=await ctx.request.clone().formData().catch(()=>null);
    const resource=form?.get('resource');
    if (typeof resource==='string') observeGrant(w,query.get('grant'),resource);
  }
}
