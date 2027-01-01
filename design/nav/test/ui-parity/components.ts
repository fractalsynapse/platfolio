import type { Quality } from './quality.ts';

export type ComponentMatrix = Record<string, string[]>;
export function componentCell(audit: Record<'design' | 'web', Pick<Quality,'regions'|'controls'>>) {
  const states: string[] = [];
  for (const side of ['design', 'web'] as const) {
    for (const region of audit[side].regions) states.push(side + ' region ' + region);
    for (const [state, count] of Object.entries(audit[side].controls))
      states.push(side + ' ' + state + ' ×' + count);
  }
  return states.sort();
}
export function compareComponents(reference: ComponentMatrix, current: ComponentMatrix) {
  const differences: Record<string, { missing: string[]; extra: string[] }> = {};
  for (const key of new Set([...Object.keys(reference), ...Object.keys(current)])) {
    const expected = reference[key] ?? [],
      actual = current[key] ?? [];
    const missing = expected.filter((state) => !actual.includes(state));
    const extra = actual.filter((state) => !expected.includes(state));
    if (!reference[key] || !current[key] || missing.length || extra.length)
      differences[key] = { missing, extra };
  }
  return differences;
}
