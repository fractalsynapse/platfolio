import { draft, type Draft } from '../managed/draft.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
import { world, type World } from '../entities/world.ts';
import type { Scenario } from '../scenarios/index.ts';

interface Run { id: string; screen: string; state: World; destination?: World; managed:Draft; accessed: number }
const registry = globalThis as typeof globalThis & { designRuns?: Map<string, Run>; designScope?: AsyncLocalStorage<Run> };
const runs = registry.designRuns ??= new Map();
export const context = registry.designScope ??= new AsyncLocalStorage<Run>();
export function session(id: string, screen: string, scenario: Scenario, origin: string): Run {
  const now = Date.now();
  for (const [key, run] of runs) if (run.accessed < now - 3600000) runs.delete(key);
  const current = runs.get(id);
  if (current) {
    current.accessed = now;
    return current;
  }
  const run = { id, screen, managed:draft(screen), state: world(scenario, origin), accessed: now };
  runs.set(id, run);
  return run;
}
export function reset(id: string) { runs.delete(id); }
export function current() {
  const run = context.getStore();
  if (!run) throw new Error('Missing design session');
  return run;
}
