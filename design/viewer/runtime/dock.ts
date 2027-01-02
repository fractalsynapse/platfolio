import {changes,leaveChanges,reviewing} from './changes.ts';
import { reviewStatus } from '../status.ts';
import { inspector } from './inspector.ts';
import type { Target } from '../review.ts';
import type { Catalog } from '../catalog/index.ts';
import {
  affected,
  categories,
  priorities,
  scopes,
  cells,
  contexts,
  key,
  activeNote,
  type Context,
  type Note,
  type Targets,
} from '../review.ts';
import type { Review, Feedback, Mutation } from '../server/contracts.ts';

type Snapshot = {
  version: string;
  nonce: string;
  reviewer: string;
  reviews: Review[];
  items: Feedback[];
  inventory?: Targets;
  impact?: Record<string, string[]>;
  technical?: Record<string, string>;
  signature?: string;
};
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = '') {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = cls;
  return element;
}
function button(text: string, click: () => void, cls = '') {
  const b = node('button', text, cls);
  b.type = 'button';
  b.onclick = click;
  return b;
}
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replaceAll('-', ' ');
function select(values: readonly string[], value: string) {
  const input = node('select');
  for (const v of values) input.add(new Option(title(v), v));
  input.value = value;
  return input;
}
function field(label: string, input: HTMLElement) {
  const l = node('label', label);
  l.append(input);
  return l;
}
export function mountReview(
  catalog: Catalog,
  frame: HTMLIFrameElement,
  theme: HTMLSelectElement,
  viewport: HTMLSelectElement,
  go: (id: string, key: string) => void,
  _hash: (id: string, key: string) => string,
  addressChanged: () => void,
) {
  const all = contexts(catalog);
  const numbers = new Map(all.map((r,i) => [key(r),i+1]));
  const dock = el('design-dock'),
    open = el('review-open'),
    content = el('review-content'),
    notice = el('review-message');
  const dialog = el<HTMLDialogElement>('review-dialog'),
    fields = el('review-fields'),
    form = el<HTMLFormElement>('review-form'),
    submit = el<HTMLButtonElement>('review-submit');
  const size = el('dock-size');
  const narrow = matchMedia('(max-width:900px)');
  let percent = 0;
  const storageKey = () => 'design.dock.' + (narrow.matches ? 'height' : 'width');
  const extent = () => narrow.matches ? innerHeight : innerWidth;
  function resize(value: number) {
    const min = Math.min(65, Math.max(20, Math.ceil(100 * (narrow.matches ? 140 : 300) / extent())));
    percent = Math.min(65, Math.max(min, Math.round(value)));
    dock.style.setProperty('--dock-size', percent + (narrow.matches ? 'dvh' : 'vw'));
    size.setAttribute('aria-orientation', narrow.matches ? 'horizontal' : 'vertical');
    size.setAttribute('aria-valuemin', String(min));
    size.setAttribute('aria-valuemax', '65');
    size.setAttribute('aria-valuenow', String(percent));
    size.setAttribute('aria-valuetext', percent + '%');
  }
  function restoreSize() {
    resize(Number(localStorage.getItem(storageKey())) || (narrow.matches ? 42 : 34));
  }
  window.addEventListener('resize', restoreSize);
  restoreSize();
  const coordinate = (e: PointerEvent) => narrow.matches ? e.clientY : e.clientX;
  let start = 0;
  size.onpointerdown = e => {
    if (e.button !== 0 || !e.isPrimary) return;
    size.setPointerCapture(e.pointerId);
    start = coordinate(e) + percent * extent() / 100;
  };
  size.onpointermove = e => {
    if (size.hasPointerCapture(e.pointerId)) resize((start - coordinate(e)) * 100 / extent());
  };
  size.onlostpointercapture = () => localStorage.setItem(storageKey(), String(percent));
  size.onkeydown = e => {
    const [grow, shrink] = narrow.matches ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
    if (![grow, shrink, 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    resize(e.key === 'Home' ? 0 : e.key === 'End' ? 65 : percent + (e.key === grow ? 1 : -1));
    localStorage.setItem(storageKey(), String(percent));
  };
  let data: Snapshot | undefined,
    c: Context | undefined,
    choices: string[] = [],
    tab = reviewing() ? 'Changes' : 'Screen',
    notes: Note[] = [];
  let changeDraft:{row:Context;description:string}|undefined;
  let epoch = 0;
  const seen = new Map<string, Set<string>>();
  const cell = () => frame.contentWindow?.innerWidth + '/' + theme.value;
  function inspect() {
    if (!c || choices.length !== 1) return;
    const storage = 'design.inspected.' + key(c);
    const visited =
      seen.get(key(c)) ??
      new Set<string>(cells.filter((cell) => sessionStorage.getItem(storage)?.split(',').includes(cell)));
    if (viewport.value !== 'auto' && cells.includes(cell())) visited.add(cell());
    seen.set(key(c), visited);
    sessionStorage.setItem(storage, [...visited].join(','));
  }
  function toggle(value: boolean) {
    if (!value) {
      picker.clear();
      picker.pins([]);
    }
    dock.hidden = !value;
    open.setAttribute('aria-expanded', String(value));
    localStorage.setItem('design.dock.open', String(value));
    if (value) {
      render();
      void refresh();
    } else open.focus();
  }
  open.onclick = () => toggle(dock.hidden);
  el('dock-close').onclick = () => toggle(false);
  async function request(action?: Mutation, source = data): Promise<Snapshot> {
    const res = await fetch('/viewer-reviews', {
      method: action ? 'POST' : 'GET',
      headers: {
        'x-viewer': 'review',
        'content-type': 'application/json',
        'x-review-token': source?.nonce ?? '',
      },
      ...(action ? { body: JSON.stringify({ version: source?.version, action }) } : {}),
    });
    const result = await res.json();
    if (!res.ok) throw Error(result.error);
    return result;
  }
  function update(next: Snapshot) {
    if (
      data?.version === next.version &&
      data.signature === next.signature &&
      data.nonce === next.nonce &&
      data.reviewer === next.reviewer &&
      JSON.stringify(data.impact) === JSON.stringify(next.impact) &&
      JSON.stringify(data.inventory) === JSON.stringify(next.inventory) &&
      JSON.stringify(data.technical) === JSON.stringify(next.technical)
    )
      return;
    data = next;
    notes = next.items.map((f) => ({ ...f, ...f.history.at(-1)! }));
    notice.textContent = '';
    render();
  }
  async function refresh() {
    const ticket = ++epoch;
    try {
      const next = await request();
      if (epoch === ticket) update(next);
    } catch (error) {
      notice.textContent = String(error);
    }
  }
  async function save(action: Mutation, source: Snapshot) {
    epoch++;
    const result = await request(action, source).catch(async (error: unknown) => {
      if (error instanceof Error && error.message.startsWith('Stale review')) {
        await refresh();
        throw Error(
          'Stale review. Close this form, check the latest changes and reopen before saving. Feedback text is retained in this tab.',
        );
      }
      throw error;
    });
    epoch++;
    update(result);
  }
  function modal(name: string, action: string, run: () => Promise<void>) {
    fields.replaceChildren();
    el('review-title').textContent = name;
    el('review-error').textContent = '';
    submit.disabled = false;
    submit.textContent = action;
    dialog.removeAttribute('style');
    dialog.onclose = null;
    dialog.oncancel = (e) => {
      if (submit.disabled && submit.getAttribute('aria-busy')) e.preventDefault();
    };
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true;
      submit.setAttribute('aria-busy', 'true');
      el<HTMLButtonElement>('review-cancel').disabled = true;
      try {
        await run();
        dialog.close();
      } catch (error) {
        el('review-error').textContent = String(error);
      } finally {
        submit.disabled = false;
        submit.removeAttribute('aria-busy');
        el<HTMLButtonElement>('review-cancel').disabled = false;
      }
    };
    dialog.showModal();
  }
  el('review-cancel').onclick = () => dialog.close();
  dialog.onkeydown = (e) => {
    if (e.ctrlKey && e.key === 'Enter') {
      e.preventDefault();
      form.requestSubmit();
    }
  };
  const applicable = (row: Context) => notes.filter((f) => f.affected.includes(key(row)));
  function state(row: Context) {
    return reviewStatus(row, data?.reviews ?? [], notes, data?.impact ?? {});
  }
  function screen(row: Context, snapshot: Snapshot) {
    const item = catalog.screens[row.screen]!;
    content.append(
      node(
        'small',
        row.workflow + ' · ' + (catalog.workflows[row.workflow]?.title ?? 'Independent previews'),
      ),
      node('h2', item.title),
    );
    const current = state(row);
    const dropdown = select(
      [...new Set([current, 'in-review', 'changes-requested', 'ready-for-review', 'accepted'])],
      current,
    );
    const comments = applicable(row);
    const blocked = comments.some((f) => activeNote(f) && f.blocking);
    dropdown.querySelector<HTMLOptionElement>('[value=accepted]')!.disabled = blocked;
    dropdown.querySelector<HTMLOptionElement>('[value=ready-for-review]')!.disabled = blocked;
    dropdown.onchange = () => {
      const value = dropdown.value as 'accepted' | 'in-review' | 'changes-requested' | 'ready-for-review';
      dropdown.value = current;
      const inspected = [...(seen.get(key(row)) ?? [])];
      const op = { op: 'decide' as const, ...row, status: value, inspected, cells: [] as string[] };
      if (value !== 'accepted') {
        void save(op, snapshot).catch((e) => (notice.textContent = String(e)));
        return;
      }
      const currentCell = cell(),
        currentTheme = theme.value;
      const range = select(
        ['all six combinations', 'current theme', ...(viewport.value !== 'auto' ? [currentCell] : [])],
        'all six combinations',
      );
      const selected = () =>
        cells.filter(
          (k) =>
            range.selectedIndex === 0 ||
            (range.selectedIndex === 1 ? k.endsWith(currentTheme) : k === currentCell),
        );
      modal('Accept this presentation?', 'Confirm acceptance', async () => {
        if (!snapshot.reviewer) throw Error('Configure git user.name first');
        const confirmed = selected();
        range.disabled = true;
        try {
          const fresh = await fetch('/viewer-reviews', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-viewer': 'review',
              'x-review-token': snapshot.nonce,
            },
            body: JSON.stringify({ prepare: row.screen }),
          });
          const result = await fresh.json();
          if (!fresh.ok) throw Error(result.error);
          await save(
            { ...op, cells: confirmed, confirmation: snapshot.reviewer, signature: result.signature },
            snapshot,
          );
        } finally {
          range.disabled = false;
        }
      });
      const summary = node('p');
      range.onchange = () => (summary.textContent = selected().join(' · '));
      range.onchange(new Event('change'));
      fields.append(
        node('strong', snapshot.reviewer + ' · ' + item.title),
        field('Apply to', range),
        summary,
        node('p', 'Opened this session · ' + (inspected.join(', ') || 'No fixed combinations')),
        node(
          'p',
          'Confirmation checks current presentation evidence. A fresh comparison may take several minutes.',
        ),
      );
    };
    content.append(field('Review status', dropdown));
    const coverage = node('details');
    const history = snapshot.reviews.find((r) => key(r) === key(row))?.history ?? [];
    coverage.append(node('summary', 'Display coverage and decisions'));
    for (const name of cells) {
      const accepted = history.findLast((h) => h.coverage[name]);
      const details = accepted
        ? (accepted.inspected.includes(name) ? 'inspected' : 'accepted together') + ' · ' + accepted.by
        : 'unreviewed';
      coverage.append(
        node('small', name + ' · ' + details + (seen.get(key(row))?.has(name) ? ' · opened now' : '')),
      );
    }
    for (const h of history.slice().reverse())
      coverage.append(
        node('small', h.at + ' · ' + h.by + ' · ' + title(h.status) + ' · ' + h.revision.slice(0, 9)),
      );
    content.append(coverage);
    const approved = new Set<string>();
    for (const event of snapshot.reviews.find((r) => key(r) === key(row))?.history ?? [])
      for (const k of Object.keys(event.coverage)) approved.add(k);
    const changes = snapshot.impact?.[key(row)] ?? [];
    content.append(
      node(
        'small',
        approved.size +
          ' of 6 previously approved · ' +
          (seen.get(key(row))?.size ?? 0) +
          ' opened this session',
      ),
    );
    if (changes.length) content.append(node('p', changes.join('\n')));
    if (blocked) content.append(node('p', 'Resolve blocking feedback before accepting.'));
    coverage.append(node('small', snapshot.technical?.[key(row)] ?? 'Current verification unavailable.'));
    list(row, snapshot, comments);
  }
  let retarget: Note | undefined;
  const picker = inspector(
    frame,
    (targets, index) => {
      if (!data || !c || choices.length !== 1 || dialog.open) {
        picker.clear();
        toggle(true);
        return;
      }
      editor(c, data, retarget, targets[index], targets, index);
      retarget = undefined;
    },
    () => {
      retarget = undefined;
      notice.textContent = '';
    },
  );
  function startSelection(item?: Note) {
    picker.clear();
    retarget = item;
    notice.textContent = 'Select an element in the preview. Press Escape to cancel.';
    picker.start();
  }
  let filter = 'Open';
  function editor(
    row: Context,
    snapshot: Snapshot,
    item?: Note,
    target = item?.target,
    targets?: Target[],
    index = 0,
  ) {
    const draft =
      'design.comment.' +
      (item?.id ?? JSON.stringify([key(row), target?.frames, target?.record, target?.id || target?.path]));
    const text = node('textarea');
    text.rows = 4;
    text.required = true;
    text.autofocus = true;
    text.value = sessionStorage.getItem(draft) ?? item?.text ?? '';
    text.oninput = () => sessionStorage.setItem(draft, text.value);
    const cat = select(categories, item?.category ?? 'general'),
      priority = select(priorities, item?.priority ?? 'normal');
    const scope = select(scopes, item?.scope ?? 'workflow');
    const expected = node('textarea');
    expected.value = item?.expected ?? '';
    const blocking = node('input');
    blocking.type = 'checkbox';
    blocking.checked = item?.blocking ?? true;
    const recipients = node('p');
    recipients.setAttribute('role', 'status');
    const localOnly = button('Use this workflow screen only', () => {
      scope.value = 'workflow';
      warn();
      text.focus();
    });
    const extra = node('details');
    extra.open = !!item;
    const display = (targets ? undefined : item) ?? {
      theme: theme.value,
      viewport: viewport.value,
      width: frame.contentWindow!.innerWidth,
    };
    const selected = () => scope.value as Note['scope'];
    const inventory = snapshot.inventory ?? {};
    const warn = () => {
      const broad = ['component', 'region'].includes(selected());
      const tag = selected() === 'component' ? target?.component : target?.region;
      const unknown =
        broad &&
        (!tag ||
          !inventory[row.screen]?.includes(selected() + ':' + tag) ||
          Object.keys(inventory).length !== Object.keys(catalog.screens).length);
      const affectedRows = affected(catalog, all, row, selected(), target, inventory);
      recipients.textContent = unknown
        ? !tag
          ? 'Select an element with a named ' + selected() + ' or choose Workflow to comment here.'
          : 'Coverage unavailable for ' + tag + '. Run pnpm run ui:verify in this checkout and reopen the form, or choose Workflow to comment here.'
        : selected() === 'workflow'
          ? ''
          : (broad ? tag + ' · ' : '') + 'Applies to ' +
            affectedRows.length +
            ' workflow screens · ' +
            affectedRows.slice(0, 5).join(', ') +
            (affectedRows.length > 5 ? ' …' : '');
      localOnly.hidden = !unknown;
      submit.disabled = !!unknown;
    };
    modal(item ? 'Edit feedback' : 'Feedback', item ? 'Save changes' : 'Add feedback', async () => {
      await save(
        {
          op: 'save',
          ...row,
          ...(item && { id: item.id }),
          details: {
            text: text.value,
            expected: expected.value,
            category: cat.value as Note['category'],
            priority: priority.value as Note['priority'],
            scope: selected(),
            blocking: blocking.checked,
            target,
            theme: display.theme as 'light' | 'dark',
            viewport: display.viewport as 'auto' | 'desktop' | 'tablet' | 'compact',
            width: display.width,
          },
        },
        snapshot,
      );
      sessionStorage.removeItem(draft);
      filter = 'Open';
      if (!dock.hidden) render();
    });
    extra.append(
      node('summary', 'More options'),
      field('Category', cat),
      field('Priority', priority),
      field('Scope', scope),
      field('Block acceptance ', blocking),
      field('Expected result', expected),
    );
    fields.append(
      node(
        'small',
        catalog.screens[row.screen]!.title +
          ' · ' +
          (target ? [target.role, target.name || target.id || target.region].join(' · ') : 'Whole screen'),
      ),
      ...(item && text.value !== item.text
        ? [node('p', 'Restored draft. Currently saved feedback — ' + item.text)]
        : []),
      field('Feedback', text),
      extra,
      recipients,
      localOnly,
    );
    if (targets) {
      const chain = node('select');
      targets.forEach((t, i) =>
        chain.add(new Option(t.role + ' · ' + (t.name || t.id || t.region), String(i))),
      );
      chain.value = String(index);
      chain.onchange = () => {
        target = targets[Number(chain.value)];
        if (target) picker.highlight(Number(chain.value));
        warn();
      };
      fields.prepend(field('Selected element', chain));
    }
    if (target && !picker.overlay.hidden) {
      const rect = picker.overlay.getBoundingClientRect();
      if (innerWidth > 650) {
        const x =
          rect.right + dialog.offsetWidth + 14 < innerWidth
            ? rect.right + 10
            : rect.left - dialog.offsetWidth - 10;
        dialog.style.margin = '0';
        dialog.style.left = Math.max(8, Math.min(x, innerWidth - dialog.offsetWidth - 8)) + 'px';
        dialog.style.top = Math.max(8, Math.min(rect.top, innerHeight - dialog.offsetHeight - 12)) + 'px';
        extra.ontoggle = () => {
          if (dialog.open)
            dialog.style.top = Math.max(8, Math.min(rect.top, innerHeight - dialog.offsetHeight - 12)) + 'px';
        };
      }
    }
    dialog.onclose = () => picker.clear();
    scope.onchange = warn;
    warn();
    text.focus();
  }
  function change(f: Note, next: 'resolved' | 'reopened' | 'withdrawn' | 'accepted', snapshot: Snapshot) {
    const summary = node('textarea'),
      files = node('input'),
      verification = node('input');
    modal(title(next), 'Confirm', async () => {
      const resolution =
        next === 'resolved'
          ? {
              summary: summary.value,
              files: files.value.split(',').map((v) => v.trim()),
              verification: [verification.value],
            }
          : undefined;
      await save(
        {
          op: 'change',
          id: f.id,
          status: next,
          resolution,
          reason: next === 'accepted' ? snapshot.reviewer : undefined,
        },
        snapshot,
      );
    });
    fields.append(node('p', f.text));
    if (next === 'resolved')
      fields.append(
        field('Implementation summary', summary),
        field('Changed files, comma separated', files),
        field('Verification and result', verification),
      );
    if (next === 'accepted') fields.append(node('p', 'Accept resolution as ' + snapshot.reviewer + '?'));
  }
  function list(row: Context, snapshot: Snapshot, comments: Note[]) {
    const actions = node('div', '', 'dock-row');
    actions.append(
      button('Add feedback', () => editor(row, snapshot), 'primary'),
      button('Select element', () => startSelection()),
    );
    content.append(actions);
    const group = (f: Note) => (activeNote(f) ? 'Open' : f.status === 'resolved' ? 'Resolved' : 'Archive');
    const filters = node('div', '', 'dock-row');
    for (const option of ['Open', 'Resolved', 'Archive']) {
      const b = button(option + ' (' + comments.filter((f) => group(f) === option).length + ')', () => {
        filter = option;
        render();
      });
      b.setAttribute('aria-pressed', String(option === filter));
      filters.append(b);
    }
    content.append(filters);
    const visible = comments.filter((f) => group(f) === filter);
    if (filter === 'Open')
      picker.pins(
        visible.flatMap((f, i) =>
          f.target && key(row) === key(f)
            ? [
                {
                  target: f.target,
                  index: i + 1,
                  label: f.target.name || f.target.role,
                  open: () => focusFeedback(f),
                },
              ]
            : [],
        ),
      );
    for (const [i, f] of visible.entries()) {
      const card = node('article');
      card.id = f.id;
      const meta = [
        title(f.status),
        title(f.priority),
        title(f.category),
        f.blocking ? 'Blocking' : 'Note',
        f.scope,
      ].join(' · ');
      card.append(
        node('strong', i + 1 + ' · ' + (f.target?.name || f.target?.id || 'Screen feedback')),
        node('small', meta),
        node('p', f.text),
      );
      if (f.expected) card.append(node('p', 'Expected · ' + f.expected));
      const controls = node('div', '', 'dock-row');
      const original = { workflow: f.workflow, screen: f.screen };
      if (key(original) !== key(row))
        controls.append(button('Original screen', () => go(f.screen, f.workflow)));
      else {
        const locate = () => {
          if (!f.target) return;
          if (viewport.value !== f.viewport || theme.value !== f.theme) {
            viewport.value = f.viewport;
            theme.value = f.theme;
            viewport.dispatchEvent(new Event('change'));
            theme.dispatchEvent(new Event('change'));
          }
          notice.textContent = picker.locate(f.target);
        };
        if (f.target) controls.append(button('Locate', locate));
        controls.append(
          button('Edit', () => {
            locate();
            editor(original, snapshot, f);
          }),
          button('Reassociate', () => startSelection(f)),
        );
      }
      if (activeNote(f))
        controls.append(
          button('Resolve', () => change(f, 'resolved', snapshot)),
          button('Withdraw', () => change(f, 'withdrawn', snapshot)),
        );
      else controls.append(button('Reopen', () => change(f, 'reopened', snapshot)));
      if (f.status === 'resolved')
        controls.append(button('Accept resolution', () => change(f, 'accepted', snapshot)));
      const history = node('details');
      history.append(node('summary', 'History'));
      for (const event of snapshot.items.find((i) => i.id === f.id)!.history) {
        history.append(
          node(
            'small',
            [
              event.at,
              event.by,
              title(event.status),
              event.text,
              event.reason,
              event.resolution?.summary,
              ...(event.resolution?.verification ?? []),
            ]
              .filter(Boolean)
              .join('\n'),
          ),
        );
      }
      const link = node('a', 'Permalink');
      link.href = '?feedback=' + f.id + _hash(f.screen, f.workflow);
      link.onclick = (e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        jump(f, f.id);
      };
      card.append(controls, history, link);
      content.append(card);
    }
  }
  let requested = new URLSearchParams(location.search).get('feedback');
  let lastFeedback: string | undefined;
  function focusFeedback(f: Note) {
    lastFeedback = f.id;
    const card = el(f.id);
    card.tabIndex = -1;
    card.focus();
    if (f.target) notice.textContent = picker.locate(f.target);
  }
  const queueNames = [
    'unreviewed',
    'changes-requested',
    'ready-for-review',
    're-review-required',
    'high-priority',
    'unresolved',
  ];
  let queue = queueNames[0]!;
  function jump(row: Context, id?: string) {
    requested = id ?? null;
    tab = 'Screen';
    for (const t of tabs) t.setAttribute('aria-pressed', String(t.textContent === tab));
    const u = new URL(location.href);
    u.searchParams.delete('feedback');
    if (id) u.searchParams.set('feedback', id);
    u.hash = _hash(row.screen, row.workflow);
    if (c && key(c) === key(row) && choices.length === 1) {
      history.pushState(history.state, '', u);
      addressChanged();
      render();
    } else {
      history.pushState({}, '', u);
      go(row.screen, row.workflow);
    }
  }
  function progress(row: Context) {
    const rows = tab === 'All' ? all : all.filter((r) => r.workflow === row.workflow);
    content.append(button('Back to screen feedback', () => tabs[0]?.click()));
    const completed = rows.filter((r) => state(r) === 'accepted').length;
    content.append(
      node(
        'h2',
        tab === 'All'
          ? 'All workflows'
          : row.workflow + ' · ' + (catalog.workflows[row.workflow]?.title ?? 'Independent previews'),
      ),
      node(
        'p',
        new Set(rows.map((key) => key.screen)).size +
          ' unique screens · ' +
          completed +
          ' of ' +
          rows.length +
          ' workflow screens accepted. Select a numbered screen to open its feedback.',
      ),
    );
    const controls = node('div', '', 'dock-row');
    const pick = select(queueNames, queue);
    pick.setAttribute('aria-label', 'Review queue');
    pick.onchange = () => (queue = pick.value);
    const next = button('Next in queue', () => {
      if (queue === 'unresolved' || queue === 'high-priority') {
        const members = new Set(rows.map(key));
        const candidates = notes
          .filter(
            (f) =>
              activeNote(f) &&
              (queue === 'unresolved' || f.priority === 'high') &&
              f.affected.some((k) => members.has(k)),
          )
          .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
        if (!candidates.length) {
          notice.textContent = 'No matching reviews';
          return;
        }
        const i = candidates.findIndex((f) => f.id === lastFeedback);
        const f = candidates[(i + 1) % candidates.length]!;
        jump(f, f.id);
        return;
      }
      const index = rows.findIndex((r) => key(row) === key(r));
      for (const r of [...rows.slice(index + 1), ...rows.slice(0, index + 1)]) {
        if (state(r) === queue) {
          jump(r);
          return;
        }
      }
      notice.textContent = 'No matching reviews';
    });
    controls.append(pick, next);
    content.append(controls);
    const search = node('input');
    search.type = 'search';
    search.placeholder = 'Filter screens or statuses';
    search.setAttribute('aria-label', 'Filter review progress');
    content.append(search);
    const list = node('div');
    content.append(list);
    const groups = new Map<string, HTMLDetailsElement>();
    for (const r of rows) {
      let group = groups.get(r.workflow);
      if (!group) {
        group = node('details');
        group.open = r.workflow === row.workflow;
        group.append(
          node(
            'summary',
            r.workflow + ' · ' + (catalog.workflows[r.workflow]?.title ?? 'Independent previews'),
          ),
        );
        list.append(group);
        groups.set(r.workflow, group);
      }
      const count = applicable(r).filter(activeNote).length;
      const entry = button(
        '#' + numbers.get(key(r)) + ' · ' + catalog.screens[r.screen]!.title + ' · ' + title(state(r)) + (count ? ' · ' + count + ' open' : ''),
        () => jump(r),
        'review-entry',
      );
      entry.dataset.screen = r.screen;
      if (key(r) === key(row)) entry.setAttribute('aria-current','step');
      group.append(entry);
    }
    search.oninput = () => {
      for (const [workflow, group] of groups) {
        const term = search.value.toLowerCase().trim();
        for (const entry of group.querySelectorAll('button'))
          entry.hidden = !(entry.textContent + ' ' + entry.dataset.screen + ' ' + workflow)
            .toLowerCase()
            .includes(term);
        group.hidden = !group.querySelector('button:not([hidden])');
        group.open = !!term || workflow === row.workflow;
      }
    };
  }
  function render() {
    picker.pins([]);
    content.replaceChildren();
    const count = c ? applicable(c).filter(activeNote).length : 0;
    open.textContent = count ? 'Review (' + count + ')' : 'Review';
    if (dock.hidden || !data) return;
    if(tab==='Changes'){
      changes(content,data,all,(row,feedback,description)=>{
        if(feedback) changeDraft={row,description};
        jump(row);
      });
      return;
    }
    if (c && tab !== 'Screen') {
      progress(c);
      return;
    }
    if (!c || choices.length !== 1) {
      content.append(
        node(
          'p',
          choices.length
            ? 'Multiple screens share this address. Open the intended scenario to review it.'
            : 'Open an indexed screen to review it.',
        ),
      );
      for (const id of choices)
        content.append(
          button('Review ' + catalog.screens[id]!.title + ' · ' + id, () => go(id, c?.workflow ?? ''), 'review-entry'),
        );
      return;
    }
    const focus = requested && notes.find((f) => f.id === requested && key(f) === key(c!));
    if (focus) filter = activeNote(focus) ? 'Open' : focus.status === 'resolved' ? 'Resolved' : 'Archive';
    screen(c, data);
    if(changeDraft && key(c)===key(changeDraft.row)){
      const draft=changeDraft;
      changeDraft=undefined;
      editor(c,data);
      const field=fields.querySelector('textarea');
      if(field&&!field.value) field.value=draft.description;
    }
    if (focus) {
      requested = null;
      focusFeedback(focus);
    }
  }
  const tabs = el('review-tabs').querySelectorAll('button');
  for (const b of tabs)
    b.onclick = () => {
      tab = b.textContent!;
      if(tab!=='Changes'&&reviewing())leaveChanges();
      el('review-scroll').scrollTop = 0;
      for (const t of tabs) t.setAttribute('aria-pressed', String(t === b));
      render();
    };
  window.addEventListener('popstate', () => {
    requested = new URLSearchParams(location.search).get('feedback');
    if (requested) {
      tabs[0]?.click();
      toggle(true);
    }
  });
  if (reviewing() || requested || localStorage.getItem('design.dock.open') === 'true') toggle(true);
  else void refresh();
  window.addEventListener('focus', () => {
    if (!dock.hidden && !dialog.open) void refresh();
  });
  return {
    loading() {
      picker.clear();
      retarget = undefined;
      c = undefined;
      choices = [];
      render();
    },
    show(context: Context, options: string[]) {
      picker.clear();
      picker.bind(frame.contentDocument);
      tab = reviewing()?'Changes':'Screen';
      filter = 'Open';
      for (const t of tabs) t.setAttribute('aria-pressed', String(t.textContent === tab));
      el('review-scroll').scrollTop = 0;
      c = context;
      choices = options;
      inspect();
      render();
    },
    inspect() {
      inspect();
      render();
    },
  };
}
