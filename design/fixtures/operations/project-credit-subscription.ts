import type { World } from '../entities/world.ts';

const teams = { 'harbor-studio': 'Harbor Studio' } as const;
const projects = { platfolio: 'Platfolio', 'shared-identity': 'Shared Identity' } as const;
type Project = keyof typeof projects;
type Step = 'overview' | 'quantity' | 'review' | 'expired' | 'pending' | 'paid';
interface Invoice {
  quantity: number;
  paid: boolean;
  reference: string;
  nextQuantity: number;
}

const unitAmountMinor = 50;
const maxQuantity = 1000;
const journey = /^priorities-credit-subscription(?:-|$)/;
const flows = new WeakMap<World, { invoices: Map<Project, Invoice>; expired: boolean }>();

function projectFor(projectId: string): Project | undefined {
  return Object.hasOwn(projects, projectId) ? projectId as Project : undefined;
}

function createInvoice(project: Project, quantity: number, paid: boolean): Invoice {
  return { quantity, paid, nextQuantity: quantity, reference: project === 'platfolio' ? 'INV-1302' : 'INV-1303' };
}

function state(world: World) {
  const saved = flows.get(world);
  if (saved) return saved;
  const invoices = new Map<Project, Invoice>();
  if (world.scenario === 'priorities-credit-subscription-pending') invoices.set('platfolio', createInvoice('platfolio', 25, false));
  if (world.scenario === 'priorities-credit-subscription-paid') invoices.set('platfolio', createInvoice('platfolio', 25, true));
  if (world.scenario === 'priorities-credit-subscription-second-pending') invoices.set('shared-identity', createInvoice('shared-identity', 7, false));
  if (world.scenario === 'priorities-credit-subscription-second-paid') invoices.set('shared-identity', createInvoice('shared-identity', 7, true));
  const record = { invoices, expired: world.scenario === 'priorities-credit-subscription-stale' };
  flows.set(world, record);
  return record;
}

export function projectSubscriptionBudget(world: World, projectId: string) {
  const project = projectFor(projectId);
  if (!journey.test(world.scenario) || !project) return;
  const fixture = state(world);
  const invoice = fixture.invoices.get(project);
  const freeCredits = 100;
  const paidCredits = invoice?.paid ? invoice.quantity : 0;
  const allocated = project === 'platfolio' ? world.commerce.budget.allocated : 0;
  return {
    ...world.commerce.budget, projectId, periodId: fixture.expired ? 'february-2027' : 'january-2027', freeCredits,
    allocated, paidCredits, usable: freeCredits + paidCredits - allocated,
  };
}

export async function projectCreditSubscription(world: World, url: URL, request: Request, authenticated: boolean) {
  if (!journey.test(world.scenario)) return;
  const route = /^\/dashboard\/teams\/harbor-studio\/projects\/([^/]+)\/priorities$/.exec(url.pathname);
  const project = route && projectFor(route[1]!);
  if (!project) return;
  if (!authenticated || !world.teams.some(team => team.id === 'harbor-studio' && team.role === 'owner')) return;
  const fixture = state(world);
  const invoice = fixture.invoices.get(project);
  const requested = url.searchParams.get('funding') ?? 'overview';
  const step = ['overview', 'quantity', 'review', 'expired', 'pending', 'paid'].includes(requested)
    ? requested as Step : 'overview';
  const raw = url.searchParams.get('quantity');
  const quantity = raw && /^\d+$/.test(raw) && Number(raw) <= maxQuantity &&
    (Number(raw) >= 1 || invoice?.paid) ? Number(raw) : undefined;
  const base = url.pathname;
  const paused = world.scenario === 'priorities-credit-subscription-paused';
  const response = (destination: Step) => ({
    redirect: base + '?' + new URLSearchParams({
      funding: destination,
      ...(quantity !== undefined && ['quantity', 'review', 'expired'].includes(destination)
        ? { quantity: String(quantity) } : {}),
    }),
  });
  if (request.method === 'POST' && (step === 'review' || step === 'pending')) {
    const action = (await request.formData()).get('fundingAction');
    if (step === 'review' && action === 'issue' && !paused && quantity && !invoice?.paid) {
      if (world.scenario === 'priorities-credit-subscription-period-change' && !fixture.expired) {
        fixture.expired = true;
        return response('expired');
      }
      if (!invoice) fixture.invoices.set(project, createInvoice(project, quantity, false));
      return response('pending');
    }
    if (step === 'pending' && action === 'confirm' && invoice && !invoice.paid) {
      invoice.paid = true;
      return response('paid');
    }
    if (step === 'review' && action === 'renew' && invoice?.paid && quantity !== undefined && (!paused || quantity === 0)) {
      invoice.nextQuantity = quantity;
      return response('overview');
    }
    return { status: 409 as const };
  }
  const renewal = invoice?.paid ?? false;
  if (step === 'review' && quantity === undefined) return response('quantity');
  if (step === 'pending' && !invoice) return response('overview');
  if (step === 'paid' && !invoice?.paid) return response('overview');
  if (step === 'pending' && invoice?.paid) return response('paid');
  if (invoice && !invoice.paid && (step === 'quantity' || step === 'review')) return response('pending');
  const creditMonth = fixture.expired ? 'February 2027' : 'January 2027';
  const nextPeriod = fixture.expired ? 'March 1, 2027 UTC' : 'February 1, 2027 UTC';
  const visibleQuantity = (step === 'paid' || step === 'pending') ? invoice?.quantity : quantity;
  return { view: {
    projectName: projects[project], teamName: teams['harbor-studio'], step,
    ...(visibleQuantity === undefined ? {} : { quantity: visibleQuantity }),
    maxQuantity, amountMinor: (visibleQuantity ?? 0) * unitAmountMinor, unitAmountMinor,
    creditMonth, expiresOn: nextPeriod, renewsOn: nextPeriod, base,
    ...(invoice ? { invoiceRef: invoice.reference } : {}),
    ...(invoice?.paid ? { nextQuantity: invoice.nextQuantity } : {}),
    checkoutPaused: paused, renewal,
    ...(step === 'pending' ? { paymentAction: base + '?funding=pending' } : {}),
  } };
}
