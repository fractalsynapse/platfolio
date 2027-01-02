import type { components } from '@platfolio/api-contract/product-types';

type Ballot = components['schemas']['TeamBallot'];
type Entry = { shortlisted?: boolean; credits?: number };
type Draft = { revision: string; entries: Record<string, Entry> };

export function mountPriorityBallot(view: HTMLElement) {
  // Keep filter links and workspace switches identical to a direct visit.
  view.querySelector<HTMLFormElement>('form.priority-filters')?.addEventListener('formdata', ({ formData }) => {
    for (const key of ['q', 'topic', 'state', 'changedSince']) {
      if (formData.get(key) === '') formData.delete(key);
    }
    if (formData.get('sort') === 'priority') formData.delete('sort');
  });
  const ballot = JSON.parse(view.dataset.ballot!) as Ballot;
  const revision = view.dataset.revision!;
  const key = 'platfolio.priority-draft.' + view.dataset.scope;
  const form = view.querySelector<HTMLFormElement>('[data-save-priority]')!;
  const status = view.querySelector<HTMLElement>('[data-draft-status]')!;
  const interests = Array.from(view.querySelectorAll<HTMLInputElement>('input[data-interest]'));
  const amounts = Array.from(view.querySelectorAll<HTMLInputElement>('input[data-credits]'));
  const originals = new Map(interests.map(input => [input.dataset.interest!, input.dataset.original === 'true']));
  const originalCredits = new Map(ballot.allocations.map(({ proposalId, credits }) => [proposalId, credits]));
  const button = form.querySelector<HTMLButtonElement>('button')!;
  const empty = () => ({ revision, entries: {} });
  let draft: Draft = empty();
  try {
    if (view.dataset.saved) sessionStorage.removeItem(key);
    else {
      const stored = sessionStorage.getItem(key);
      if (stored) draft = JSON.parse(stored) as Draft;
    }
  } catch { draft = empty(); }

  const selected = (id: string) => draft.entries[id]?.shortlisted ?? originals.get(id) ?? false;
  const pending = () => {
    const credits = new Map(originalCredits);
    for (const [id, entry] of Object.entries(draft.entries)) {
      if (entry.shortlisted === false) credits.delete(id);
      else if (entry.credits !== undefined) credits.set(id, entry.credits);
    }
    return Array.from(credits, ([proposalId, units]) => ({ proposalId, credits: units })).filter(row => row.credits > 0);
  };

  const refresh = () => {
    for (const input of interests) input.checked = selected(input.dataset.interest!);
    for (const input of amounts) {
      const id = input.dataset.credits!;
      const prior = originalCredits.get(id) ?? 0;
      const current = selected(id) ? draft.entries[id]?.credits ?? prior : 0;
      input.disabled = !selected(id) || (input.dataset.open === 'false' && prior === 0);
      if (input.dataset.open === 'false') input.max = String(prior);
      if (input.value !== String(current)) input.value = String(current);
    }
    const available = ballot.budget.usable + ballot.allocations.reduce((sum, row) => sum + row.credits, 0) - pending().reduce((sum, row) => sum + row.credits, 0);
    const changes = Object.keys(draft.entries).length;
    status.hidden = changes === 0;
    status.textContent = draft.revision !== revision
      ? 'The team ballot changed. Review the current ballot before reapplying your draft.'
      : available < 0 ? 'Reduce allocations by ' + Math.abs(available) + ' credits before saving.' : available + ' credits available after your changes.';
    button.disabled = !changes || available < 0 || draft.revision !== revision;
    try { sessionStorage.setItem(key, JSON.stringify(draft)); } catch { /* Controls still work for this page. */ }
  };

  for (const input of interests) input.addEventListener('change', () => {
    const id = input.dataset.interest!;
    draft.entries[id] = { ...draft.entries[id], shortlisted: input.checked, ...(!input.checked ? { credits: 0 } : {}) };
    refresh();
  });
  for (const input of amounts) input.addEventListener('change', () => {
    const id = input.dataset.credits!;
    const credits = Number(input.value);
    if (Number.isInteger(credits) && credits >= 0 && credits <= Number(input.max)) {
      draft.entries[id] = { ...draft.entries[id], credits };
    }
    refresh();
  });

  form.addEventListener('submit', event => {
    if (button.disabled) {
      event.preventDefault();
      return;
    }
    const shortlistChanges = Object.entries(draft.entries).flatMap(([proposalId, entry]) =>
      entry.shortlisted === undefined ? [] : [{ proposalId, shortlisted: entry.shortlisted }]);
    form.querySelector<HTMLInputElement>('[name=ballot]')!.value = JSON.stringify({
      periodId: ballot.budget.periodId, allocations: pending(), shortlistChanges,
    });
  });
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'button secondary';
  reset.textContent = 'Discard draft';
  reset.addEventListener('click', () => { draft = empty(); refresh(); });
  form.append(reset);
  form.hidden = false;
  refresh();
}
