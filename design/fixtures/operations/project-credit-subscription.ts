import type { Model } from '../../nav/src/server/contracts.ts';
import type { World } from '../entities/world.ts';
import { changeFor } from './lifecycle.ts';
import { denied, missing, ok, problem } from './response.ts';

const teamId = 'harbor-studio';
const projects = ['platfolio', 'shared-identity'] as const;
type Project = typeof projects[number];
interface Invoice {
  quantity: number;
  paid: boolean;
  nextQuantity: number;
}
const directories = new WeakSet<World>();
const states = new WeakMap<World, { invoices: Map<Project, Invoice>; monthChanged: boolean; pauseCheckout: boolean; expireQuote: boolean }>();

function projectFor(value: string | undefined): Project | undefined {
  return projects.find(id => id === value);
}
function isProjectSubscription(world: World) {
  return directories.has(world) || /^priorities-credit-subscription(?:-|$)/.test(world.scenario);
}
function fixture(world: World) {
  const saved = states.get(world);
  if (saved) return saved;
  const invoices = new Map<Project, Invoice>();
  const [project, quantity] = world.scenario.includes('-second-') ? ['shared-identity', 7] as const : ['platfolio', 25] as const;
  if (world.scenario.endsWith('-pending') || world.scenario.endsWith('-paid')) {
    invoices.set(project, { quantity, paid: world.scenario.endsWith('-paid'), nextQuantity: quantity });
  }
  const state = { invoices, monthChanged: world.scenario.endsWith('-stale'),
    pauseCheckout: world.scenario.endsWith('-paused'), expireQuote: world.scenario.endsWith('-period-change') };
  states.set(world, state);
  return state;
}
function period(monthChanged: boolean) {
  const startsAt = monthChanged ? '2027-02-01T00:00:00.000Z' : '2027-01-01T00:00:00.000Z';
  const endsAt = monthChanged ? '2027-03-01T00:00:00.000Z' : '2027-02-01T00:00:00.000Z';
  return { startsAt, endsAt };
}
function projectPath(project: Project) {
  return '/dashboard/teams/' + teamId + '/projects/' + project + '/priorities';
}
function terms(quantity: number, startsAt: string) {
  return { paidCreditQuantity: quantity, unitAmountMinor: 50, monthlyPrice: { amountMinor: 50 * quantity, currency: 'usd' },
    effectiveAt: startsAt } as const;
}
function invoiceView(project: Project, invoice: Invoice, startsAt: string, endsAt: string): Model['OrderInvoice'] {
  return {
    id: project === 'platfolio' ? 'INV-1302' : 'INV-1303',
    amount: terms(invoice.quantity, startsAt).monthlyPrice,
    state: invoice.paid ? 'paid' : 'open', periodStartsAt: startsAt, periodEndsAt: endsAt,
    ...(!invoice.paid && { paymentRecovery: { rel: 'pay_invoice', href: 'https://invoice.stripe.com/i/fixture-project-credits-' + project } }),
  };
}

export function changeCreditReview(world: World, event: string) {
  if (event === 'directory' && world.scenario === 'priorities-compare') {
    directories.add(world);
    return true;
  }
  if (!isProjectSubscription(world) || (event !== 'pause' && event !== 'expire')) return false;
  const state = fixture(world);
  if (event === 'pause') state.pauseCheckout = true;
  else state.expireQuote = true;
  return true;
}

export function observeProjectInvoice(world: World, id: string) {
  const project = projectFor(id);
  const invoice = isProjectSubscription(world) && project ? fixture(world).invoices.get(project) : undefined;
  if (!invoice || invoice.paid) return false;
  invoice.paid = true;
  return true;
}

export function projectSubscriptionBudget(world: World, id: string) {
  const project = projectFor(id);
  if (!isProjectSubscription(world) || !project) return;
  const state = fixture(world);
  const invoice = state.invoices.get(project);
  const dates = period(state.monthChanged);
  const freeCredits = 100;
  const paidCredits = invoice?.paid ? invoice.quantity : 0;
  const allocated = project === 'platfolio' ? world.commerce.budget.allocated : 0;
  return {
    ...world.commerce.budget, ...dates, projectId: project, periodId: dates.startsAt.slice(0, 7), freeCredits,
    allocated, paidCredits, usable: freeCredits + paidCredits - allocated,
  };
}

export function projectCreditOperation(world: World, operation: string, path: Record<string, string>,
  body: Record<string, string>, query: URLSearchParams) {
  // Historical subscription fixtures exercise the unfiltered team billing API.
  if (!isProjectSubscription(world)) {
    if (operation === 'listSubscriptions' && query.has('projectId')) return missing;
    return;
  }
  if (!['listSubscriptions', 'quoteOffer', 'startCheckout', 'listOrderInvoices', 'planSubscription'].includes(operation)) return;
  if (path.teamId !== teamId || !world.teams.some(team => team.id === teamId && team.role === 'owner')) return denied;
  const state = fixture(world);
  const { startsAt, endsAt } = period(state.monthChanged);
  const checkoutPaused = state.pauseCheckout;
  const project = projectFor(query.get('projectId') ??
    (path.offerId ?? body.offerId)?.replace(/^development-/, '') ??
    (path.orderId ?? path.subscriptionId)?.replace(/^credits-/, ''));
  const invoice = project && state.invoices.get(project);
  if (operation === 'listSubscriptions') {
    if (query.has('projectId') && !project) return missing;
    const items: Model['Subscription'][] = [...state.invoices].filter(([id]) => !project || id === project).map(([id, row]) => ({
      id: 'credits-' + id, projectId: id, status: !row.paid ? 'pending' : row.nextQuantity === 0 ? 'ending' : 'active',
      capacity: row.paid ? row.quantity : 0, nextCapacity: row.nextQuantity,
      ...(row.paid ? { currentCreditTerms: terms(row.quantity, startsAt), renewsAt: endsAt, revision: 1,
        ...(row.nextQuantity > 0 && { nextCreditTerms: terms(row.nextQuantity, endsAt) }),
      } : { outstandingInvoice: invoiceView(id, row, startsAt, endsAt) }),
    }));
    return ok({ items, ...(project ? { checkoutPaused } : { eligibleProjectIds: [...projects] }) });
  }
  if (!project) return missing;
  if (operation === 'listOrderInvoices') return invoice ? ok({ items: [invoiceView(project, invoice, startsAt, endsAt)] }) : missing;

  const offerId = 'development-' + project;
  const quantity = Number(query.get('paidCreditQuantity') ?? body.paidCreditQuantity ?? '0');
  const quote = terms(quantity, startsAt);
  if (operation === 'quoteOffer') {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) return problem(400, 'Choose a monthly quantity.');
    return ok({ teamId, offerId, offerRevision: 1, price: quote.monthlyPrice,
      eligibility: checkoutPaused ? 'blocked' : 'eligible',
      developmentCredits: { ...quote, initialPayment: { amount: quote.monthlyPrice, periodEndsAt: endsAt, nextRenewalAt: endsAt } } });
  }
  if (operation === 'startCheckout') {
    if (checkoutPaused) return problem(503, 'New payments are paused.');
    if (state.expireQuote && !state.monthChanged) {
      state.monthChanged = true;
      return problem(409, 'Review the current credit quantity, price and effective period.');
    }
    const price = body.expectedPrice as unknown as Model['Price'];
    if (body.expectedCreditPeriodStart !== startsAt || price.amountMinor !== quantity * 50 || price.currency !== 'usd' ||
        (invoice && invoice.quantity !== quantity)) return problem(409, 'Review the current credit quantity, price and effective period.');
    if (!invoice) state.invoices.set(project, { quantity, paid: false, nextQuantity: quantity });
    return ok({ id: 'credits-' + project, teamId, offerId, offerRevision: 1, price: quote.monthlyPrice, state: 'checkout_open' });
  }
  if (!invoice?.paid || path.subscriptionId !== 'credits-' + project || body.effectiveAt !== endsAt) return missing;
  const command = body.action === 'stop_renewal' ? 'stop-development-renewal'
    : body.action === 'resume_renewal' ? 'resume-development-renewal' : 'change-development-capacity';
  const change = changeFor('review-' + command, world.installation, startsAt);
  if (!change) return missing;
  delete change.decision;
  change.plan.id = 'project-renewal-' + project;
  change.plan.scope.teamId = teamId;
  change.plan.changes = [quantity === 0 ? 'Stop automatic renewal' : quantity + ' paid credits per month'];
  change.plan.evidence = [{ source: 'platfolio', freshness: 'current',
    link: { rel: 'development', href: world.installation.origin + projectPath(project) } }];
  world.change = change;
  world.commerce.pending = { id: change.plan.id, complete: () => {
    invoice.nextQuantity = quantity;
    if (change.operation && change.plan.evidence) change.operation.evidence.push(...change.plan.evidence);
  } };
  return ok(change.plan, 201);
}
