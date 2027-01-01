import {submitChoice,dnsPath} from '../../../fixtures/operations/dns-choice.ts';
import { launchAuthorization } from '../../../fixtures/operations/connections.ts';
import { catalog } from '../../../viewer/catalog/index.ts';
import { serverInputs } from './inputs.ts';
import { createServer } from 'node:http';
import { listen, start } from '../server.ts';
import { dispatch } from '../../../fixtures/operations/product.ts';
import { gatewayDecision } from '../../../fixtures/scenarios/decisions.ts';
import { integrationMarketplace, scenarios, type Scenario } from '../../../fixtures/scenarios/index.ts';
import { context, reset, session } from '../../../fixtures/runtime/session.ts';
import { entryOutcome } from '../../../fixtures/entities/outcome.ts';

// A lane has one outstanding case and its own loopback transport. Different credentials,
// identities or teams must never share a mutable API server across parallel comparisons.
export const handle = '4'.repeat(43);
import {ReporterGrant,reporterOrigin} from '../../../fixtures/operations/external-feedback.ts';
export async function lane(external?:{grant:ReporterGrant;hub?:string;intake?:string}) {
  let simulated = false;
  let interaction = false;
  let providerChoice=false;
  let workerConsent=false;
  let injected = false;
  let support: ReturnType<typeof import('./reach-feedback.ts').reporterApi> | undefined;
  let revoked = false;
  let prepared = false;
  const redeemed=new WeakSet<object>();
  let handoff: string | undefined;
  let run: ReturnType<typeof session> | undefined;
  const servers = new Map<string, Awaited<ReturnType<typeof start>>>();
  const api = createServer(async (request, response) => {
    const row = run;
    const json = (data: unknown, status = 200) =>
      response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    if (!row) return json(null, 503);
    const { origin } = row.state.installation;
    try {
      if (interaction && request.url==='/authorize/fractalsynapse/railway') {
        const auth=launchAuthorization(row.state);
        if (!auth?.pending()) return json(null,409);
        if (request.method==='GET') {
          response.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(
            '<h1>Authorize Railway</h1><form method="post"><button name="next" value="authorize">Allow access</button><button name="next" value="cancel">Cancel</button></form>');
          return;
        }
        if (request.method!=='POST' || request.headers.origin!==url) return json(null,403);
        let body='';
        for await (const part of request) body+=part;
        if (body!=='next=authorize' && body!=='next=cancel') return json(null,400);
        const target=auth.finish(body==='next=authorize');
        if (!target) return json(null,409);
        response.writeHead(303,{location:origin+target}).end();
        return;
      }
      // The synthetic recovery URL is a provider entry, outside the web
      // gateway. Only the active January renewal can be settled here.
      if (interaction && request.url==='/payments/development') {
        const {commerce,installation,teams}=row.state;
        const subscription=commerce.subscriptions[0];
        const invoice=commerce.invoices.get('development')?.[0];
        const order=commerce.orders.get('development');
        const credits=commerce.budget;
        if (installation.role!=='hub' || !teams.some(t=>t.id===commerce.teamId && t.role==='owner') ||
            order?.teamId!==commerce.teamId || order.state!=='fulfilled' || invoice?.id!=='INV-1301' ||
            invoice.state!=='open' || invoice.paymentRecovery?.href!==origin+request.url ||
            invoice.amount.currency!=='usd' || invoice.amount.amountMinor!==2500 ||
            subscription?.outstandingInvoice!==invoice || subscription.status!=='past_due' ||
            subscription.nextCapacity!==50 || subscription.capacity!==0 || credits.periodId!=='january-2027' ||
            credits.paidCredits!==0 || credits.usable!==100) return json(null,403);
        if (request.method==='GET') {
          response.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(
            '<h1>Confirm payment</h1><p>Order '+order.id+' · USD '+(order.price.amountMinor/100).toFixed(2)+
            '</p><form method="post"><button name="confirm" value="yes">Confirm payment</button></form>');
          return;
        }
        if (request.method!=='POST' || request.headers.origin!==origin) return json(null,403);
        let answer='';
        for await (const chunk of request) answer+=chunk;
        if (answer!=='confirm=yes') return json(null,400);
        invoice.state='paid';
        delete invoice.paymentRecovery;
        delete subscription.outstandingInvoice;
        subscription.status='active';
        subscription.capacity=subscription.nextCapacity;
        credits.paidCredits=subscription.capacity;
        credits.usable=credits.freeCredits+credits.paidCredits;
        response.writeHead(303,{location:origin+'/dashboard/teams/'+encodeURIComponent(order.teamId)+
          '/development?invoice='+encodeURIComponent(invoice.id)}).end();
        return;
      }
      if (interaction && request.url==='/payments/onboard') {
        const {commerce,teams,installation}=row.state;
        if (row.state.scenario!=='commerce-seller-not-connected' || installation.role!=='hub' ||
            commerce.teamId!=='fractalsynapse' || commerce.seller.status!=='not_connected' ||
            !teams.some(t=>t.id===commerce.teamId && t.role==='owner')) return json(null,403);
        if (request.method==='GET') {
          response.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(
            '<h1>Connect seller account</h1><form method="post"><button>Cancel</button></form>');
          return;
        }
        if (request.method!=='POST' || request.headers.origin!==url) return json(null,403);
        let body='';
        for await (const part of request) body+=part;
        if (body!=='') return json(null,400);
        response.writeHead(303,{location:origin+'/dashboard/teams/'+commerce.teamId+'/seller'}).end();
        return;
      }
      // Local provider for a web checkout. The return is derived from the actual
      // order created by the gateway. Confirmation is not a settlement event.
      if (interaction && request.url === '/pay/development-inv-1042') {
        const { commerce, teams, installation } = row.state;
        const order = commerce.orders.get('development-inv-1042');
        if (installation.role !== 'hub' || !teams.some(t => t.id === commerce.teamId && t.role === 'owner') ||
            order?.teamId !== commerce.teamId || order?.state !== 'checkout_open' ||
            order.checkout?.href !== 'https://checkout.stripe.com' + request.url ||
            order.developmentCredits?.paidCreditQuantity !== 50 || order.price.currency !== 'usd' ||
            commerce.budget.paidCredits !== 0 || order.receiptId) return json(null,403);
        if (request.method === 'GET') {
          response.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(
            '<h1>Confirm payment</h1><p>Order '+order.id+' · USD '+(order.price.amountMinor/100).toFixed(2)+
            '</p><form method="post"><button name="confirm" value="yes">Confirm payment</button></form>');
          return;
        }
        if (request.method !== 'POST' || request.headers.origin !== url) return json(null,403);
        let answer = '';
        for await (const chunk of request) answer += chunk;
        if (answer !== 'confirm=yes') return json(null,400);
        order.state = 'processing';
        delete order.checkout;
        response.writeHead(303,{location:origin+'/dashboard/teams/'+encodeURIComponent(order.teamId)+'/orders/'+order.id}).end();
        return;
      }
      if (workerConsent && request.method==='POST' && request.url==='/inputs') return json({});
      if (providerChoice && request.method==='POST') {
        if (request.url==='/inputs') return json({});
        if (interaction && request.url==='/dns-choice') {
          let body='';
          for await (const chunk of request) body+=chunk;
          return json(null,submitChoice(row.state,dnsPath,new URLSearchParams(body))?200:409);
        }
      }
      if (request.url === '/inputs' && request.method === 'POST' && injected) {
        let path = '';
        for await (const chunk of request) path += chunk;
        const inputs = await context.run(row, () => serverInputs(path));
        prepared = true;
        return json(inputs);
      }
      if (request.url==='/internal/server-owner-setup/password') {
        if (!interaction || request.method!=='POST' || row.screen!=='server-spoke-owner-setup-preview' ||
            row.state.owner?.setup.currentStep!=='verify_mail' || redeemed.has(row) ||
            request.headers.authorization!=='Bearer '+'e'.repeat(64)) return json(null,403);
        let body='';
        for await (const chunk of request) body+=chunk;
        const sample=JSON.parse(body);
        if (sample.handle!==handle || sample.password!=='sample-owner-only') return json(null,422);
        redeemed.add(row);
        response.writeHead(204).end();
        return;
      }
      if (request.url === '/internal/web-session') {
        let body = '';
        for await (const chunk of request) body += chunk;
        const command = JSON.parse(body);
        if (command.action === 'begin') {
          handoff = command.handoff.destination;
          return json(true);
        }
        if (command.handle !== handle || revoked) return json(null);
        if (command.action==='revoke' && command.endIdentity===true) {
          revoked=true;
          return json(true);
        }
        return json(command.action === 'active' ? { access: 'fixture' } : command.action === 'touch');
      }
      if (external && request.method==='POST' && (request.url==='/api/v1/support/handoffs' ||
          request.url==='/api/v2/support/projects/platfolio/session')) {
        let body='';
        for await (const chunk of request) body+=chunk;
        const input=JSON.parse(body);
        const auth=request.headers.authorization;
        const result=external.hub && request.url.endsWith('/session') ?
          external.grant.redeem(input,auth??null):
          !external.hub && request.url.endsWith('/handoffs') && auth==='Bearer fixture' && row.state.scenario==='connect-feedback' ?
            external.grant.issue(input):undefined;
        return result?json(result):json(null,403);
      }
      if (request.url === '/api/v1/support/project') {
        const connect = row.state.scenario === 'connect-feedback';
        return json({
          id: 'platfolio',
          title: 'Platfolio',
          role: connect ? 'hub' : 'private',
          allowedOrigins: [external?.grant.origin??(connect?reporterOrigin:origin)],
          hubOrigin: external?.hub??row.state.fundingOrigin,
          intakeOrigin: external?.intake??origin,
        });
      }
      if (support && request.url?.startsWith('/api/v2/support/projects/platfolio/')) {
        const result = await support(request);
        response
          .writeHead(result.status, Object.fromEntries(result.headers))
          .end(Buffer.from(await result.arrayBuffer()));
        return;
      }
      if (request.url === '/api/v2/setup' && !row.state.owner)
        return json({ title: 'Owner access required' }, 403);
      if (!request.url?.startsWith('/api/v2/')) return json({}, 404);
      const init: RequestInit = {};
      if (request.method !== 'GET') {
        const write =
          row.state.scenario === 'report-review'
            ? '/api/v2/priority-credits/feedback/review-dns/approval'
            : row.state.scenario === 'relay-unavailable'
              ? '/api/v2/account/password-reset'
              : undefined;
        // Screenshot entry remains read-only. A trusted transition can use
        // the same isolated fixture dispatcher as an independent journey.
        if (
          interaction
            ? !['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method ?? '')
            : request.method !== 'POST' || (!simulated && request.url !== write)
        )
          return json({}, 405);
        let body = '';
        for await (const chunk of request) body += chunk;
        init.method = request.method!;
        if (body) init.body = body;
        init.headers = Object.fromEntries(
          ['idempotency-key', 'if-match', 'content-type'].flatMap((key) =>
            request.headers[key] ? [[key, String(request.headers[key])]] : [],
          ),
        );
      }
      if (request.url.includes('/attachments/') && request.headers.authorization!=='Bearer fixture') return json(null,403);
      const result = await context.run(row, () =>
        dispatch(row.state, new Request(origin + request.url, init)),
      );
      response.writeHead(result.status, Object.fromEntries(result.headers)).end(Buffer.from(await result.arrayBuffer()));
    } catch (error) {
      console.error('Fixture transport failed', row.state.scenario, request.url, String(error));
      if (!response.headersSent) json({}, 500);
      else response.end();
    }
  });
  const url = await listen(api);
  return {
    apiOrigin: url,
    async prepare(
      id: string,
      scenario: Scenario,
      path: string,
      mode: 'entry' | 'controls' | 'inputs' | 'journey' = 'entry',
      inbox?:import('../../../fixtures/entities/world.ts').InitialInbox,
      dnsAction=false,
      supportAction=false,
      hubFeedback=false,
    ) {
      interaction = false;
      simulated = mode !== 'entry';
      prepared = false;
      workerConsent=supportAction && path==='/dashboard/teams/fractalsynapse/support/platfolio/agent' &&
        (scenario==='triage-authorize' || scenario==='triage-expired' || scenario==='triage-worker');
      providerChoice=dnsAction && path===dnsPath;
      injected = mode === 'inputs';
      if (run) reset(run.id);
      const role = path.startsWith('/priority-credits/')
        ? 'hub'
        : scenarios[scenario].world.startsWith('spoke')
          ? 'spoke'
          : 'hub';
      const enabled = integrationMarketplace(scenario);
      const key = role + String(enabled) + String(injected)+String(providerChoice)+String(workerConsent);
      if (!servers.has(key))
        servers.set(
          key,
          await start(
            injected || providerChoice || workerConsent ? 'test-results/ui-state-web/server/entry.mjs' : 'apps/web/dist/server/entry.mjs',
            url,
            '/status',
            role,
            enabled,
            true,
          ),
        );
      const { origin } = servers.get(key)!;
      revoked = false;
      run = session(
        crypto.randomUUID(),
        id,
        scenario === 'report-confirmed' ? 'report-review' : scenario,
        origin,inbox,
      );
      const current = run;
      support =
        (mode === 'journey' && /^(report-|feedback)/.test(scenario)) || ['domains-before','domains-details'].includes(scenario) ||
        (hubFeedback && scenario==='hub' && path==='/dashboard/teams/fractalsynapse' && id==='dashboard-teams-fractalsynapse-c58a1a61')
          ? (await import('./reach-feedback.ts')).reporterApi(run.state)
          : undefined;
      const notes: string[] = [];
      const expectedOutcome = entryOutcome(run.state);
      if (expectedOutcome)
        notes.push('Persisted result checked at entry and through authenticated team activity.');
      if (run.state.mode === 'unsupported' || run.state.mode === 'unavailable')
        notes.push('Capture capability supplied by the feedback fixture: ' + run.state.mode);
      if (run.state.change?.decision && !run.state.change.plan.expected && !gatewayDecision(scenario))
        notes.push('Design decision record');
      const signedIn = needsOperator(path, catalog.screens[id]?.url);
      handoff = undefined;
      return {
        origin,
        signedIn,
        role,
        notes,
        run,
        expectedOutcome,
        beginInteraction: () => {
          if (run !== current) throw Error('Inactive interaction session');
          interaction = true;
        },
        prepared: () => prepared,
        destination: () => handoff,
      };
    },
    stop() {
      if (run) reset(run.id);
      for (const server of servers.values()) server.stop();
      api.closeAllConnections();
      api.close();
    },
  };
}

// Public detail pages and their authenticated continuations share the same
// pathname. Selecting a priority fixture does not sign in a public visitor.
export function needsOperator(path: string, entry?: string) {
  const url = new URL(entry ?? path, 'http://127.0.0.1');
  return (
    (url.pathname === path && path.startsWith('/integrations/') && url.searchParams.has('choose')) ||
    (url.pathname === path && path.startsWith('/proposals/') && url.searchParams.has('ballot')) ||
    path.startsWith('/priority-credits/') ||
    path === '/feedback-connect' ||
    path.endsWith('/deploy') ||
    path.startsWith('/dashboard') ||
    path.startsWith('/embed/')
  );
}
