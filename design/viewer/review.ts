import type { Catalog } from './catalog/index.ts';
export const scopes = ['workflow', 'screen', 'page', 'component', 'region', 'global'] as const;
export const categories = [
  'general',
  'layout',
  'appearance',
  'component',
  'copy',
  'navigation',
  'interaction',
  'responsive',
  'accessibility',
  'functionality',
  'fixture',
] as const;
export const priorities = ['high', 'normal', 'low'] as const;
export const cells = [1440, 768, 360].flatMap((w) => ['light', 'dark'].map((t) => w + '/' + t));
export type Context = { workflow: string; screen: string };
export type Target = {
  id: string;
  component: string;
  region: string;
  record: string;
  role: string;
  name: string;
  path: string;
  frames: string[];
  ancestors: string[];
};
export type Note = {
  id: string;
  workflow: string;
  screen: string;
  target?: Target | undefined;
  scope: (typeof scopes)[number];
  blocking: boolean;
  affected: string[];
  status: string;
  text: string;
  priority: (typeof priorities)[number];
  category: (typeof categories)[number];
  expected: string;
  theme: string;
  viewport: string;
  width: number;
  at: string;
};
export const key = (c: Context) => c.workflow + '/' + c.screen;
export const activeNote = (f: Pick<Note, 'status'>) =>
  !['resolved', 'accepted', 'withdrawn'].includes(f.status);
export function contexts(catalog: Catalog) {
  const all = Object.entries(catalog.workflows).flatMap(([workflow, w]) =>
    w.screens.map((screen) => ({ workflow, screen })),
  );
  const seen = new Set(all.map((c) => c.screen));
  return all.concat(
    Object.keys(catalog.screens)
      .filter((id) => !seen.has(id))
      .map((screen) => ({ workflow: 'other', screen })),
  );
}
export type Targets = Record<string, string[]>;
export function affected(
  catalog: Catalog,
  all: Context[],
  c: Context,
  scope: Note['scope'],
  target: Target | undefined,
  inventory: Targets,
) {
  const tag = scope === 'region' ? target?.region : target?.component;
  return all
    .filter((row) => {
      if (key(row) === key(c)) return true;
      switch (scope) {
        case 'workflow':
          return false;
        case 'global':
          return true;
        case 'screen':
          return row.screen === c.screen;
        case 'page':
          return catalog.screens[row.screen]!.page === catalog.screens[c.screen]!.page;
        default:
          return !!tag && inventory[row.screen]?.includes(scope + ':' + tag);
      }
    })
    .map(key);
}
export function status(decision: { status: string; at: string } | undefined, notes: Note[], changed = false) {
  const blockers = notes.filter((f) => f.blocking);
  if (blockers.some(activeNote)) return 'changes-requested';
  if (blockers.some((f) => f.at > (decision?.at ?? '') && ['resolved', 'accepted'].includes(f.status)))
    return 'ready-for-review';
  if (changed) return 're-review-required';
  return decision?.status ?? 'unreviewed';
}
