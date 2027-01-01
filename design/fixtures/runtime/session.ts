import {acceptInvitation} from '../operations/accept-invitation.ts';
import type {IdentityMailbox} from './identity-mail.ts';
import { startProvider } from '../operations/providers.ts';
import { startApps } from '../operations/apps.ts';
import {commerceOperation} from '../operations/commerce.ts';
import { startMaintenance } from '../operations/services.ts';
import { startLaunch } from '../operations/launch.ts';
import { startStoreReview } from '../operations/store.ts';
import { startManaged } from '../managed/install.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
import { world, type World, type InitialInbox } from '../entities/world.ts';
import type { Scenario } from '../scenarios/index.ts';

interface Run extends IdentityMailbox { reporterGrant?:import('../operations/external-feedback.ts').ReporterGrant; funding?: World; operator?: World; dock?: 'feedback'; id: string; screen: string; state: World; destination?: World; accessed: number }
const registry = globalThis as typeof globalThis & { designRuns?: Map<string, Run>; designScope?: AsyncLocalStorage<Run> };
const runs = registry.designRuns ??= new Map();
export const context = registry.designScope ??= new AsyncLocalStorage<Run>();

// Vite reloads this module while the process-wide runs retain their old shape.
// Add new fixture domains once per reload without replacing edits or linked records.
const initialized = new WeakSet<Run>();
function restoreDefaults(state: World) {
  const defaults = world(state.scenario, state.installation.origin);
  for (const [key, value] of Object.entries(defaults)) {
    if (!Object.hasOwn(state, key)) Reflect.set(state, key, value);
  }
}

export function session(id: string, screen: string, scenario: Scenario, origin: string, inbox?: InitialInbox): Run {
  const now = Date.now();
  for (const [key, run] of runs) if (run.accessed < now - 3600000) runs.delete(key);
  const current = runs.get(id);
  if (current) {
    if (inbox) throw Error("Cannot reseed an existing session");
    if (!initialized.has(current)) {
      restoreDefaults(current.state);
      if (current.destination) restoreDefaults(current.destination);
      initialized.add(current);
    }
    current.accessed = now;
    return current;
  }
  const run = { id, screen, state: world(scenario, origin, inbox), accessed: now };
  startStoreReview(run.state);
  startLaunch(run.state);
  startMaintenance(run.state);
  if (['commerce-development-fractal-review-50','commerce-development-fractal-review-100','commerce-development-harbor-review-50'].includes(scenario)) {
    const {teamId,subscriptions}=run.state.commerce;
    const sub=subscriptions[0]!;
    commerceOperation(run.state,'planSubscription',{teamId,subscriptionId:sub.id},
      {expectedRevision:String(sub.revision),action:'change_next_quantity',paidCreditQuantity:String(sub.nextCapacity)},new URLSearchParams());
    if (!run.state.change || run.state.change.approval) throw Error('Missing unapproved renewal');
  }
  startApps(run.state);
  if (scenario==='managed' || scenario==='managed-public') startManaged(run.state,screen);
  startProvider(run.state);
  if (scenario==='joined-workbench' &&
      acceptInvitation(run.state,run.state.invitations.find(i=>i.id==='welcome')).status!==200)
    throw Error('Missing Workbench invitation');
  initialized.add(run);
  runs.set(id, run);
  return run;
}
// Public navigation does not sign out an operator. Keep the identity bound
// to the precise fixture installation, including across preview reloads.
// An embedded app has its own session and cannot sign in its parent.
export function operatorSession(run: Run, installation: World, path: string, query = new URLSearchParams()) {
  if ((path.startsWith('/proposals/') && query.has('ballot')) || path === '/dashboard' || path.startsWith('/dashboard/')) run.operator = installation;
  return run.operator === installation;
}
// Request contexts may contain a copy scoped to the destination installation.
// End only the matching operator session, preserving edits in both installations.
export function signOut({id,state}: Pick<Run,'id'|'state'>) {
  const run = runs.get(id);
  if (run?.operator === state) delete run.operator;
}
export function reset(id: string) { runs.delete(id); }
export function current() {
  const run = context.getStore();
  if (!run) throw new Error('Missing design session');
  return run;
}
