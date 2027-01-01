import type { Review } from './server/contracts.ts';
import { key, status, cells, type Note, type Context } from './review.ts';

export function reviewStatus(
  row: Context,
  reviews: Review[],
  notes: Note[],
  impact: Record<string, string[]>,
) {
  const events = reviews.find((r) => key(r) === key(row))?.history ?? [];
  const current = status(
    events.at(-1),
    notes.filter((f) => f.affected.includes(key(row))),
    !!impact[key(row)]?.length,
  );
  if (current !== 'accepted') return current;
  const approved = new Set(events.flatMap((event) => Object.keys(event.coverage)));
  return approved.size === cells.length ? 'accepted' : 'in-review';
}
