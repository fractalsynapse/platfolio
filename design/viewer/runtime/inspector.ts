import type { Target } from '../review.ts';

// Group decorative descendants into actual controls. A focusable container,
// region or dialog must never absorb the pointer target inside it.
const control =
  'a[href],button,input,textarea,select,summary,label,[contenteditable=true],' +
  ['button', 'link', 'checkbox', 'menuitem', 'radio', 'switch', 'tab', 'option']
    .map((role) => '[role="' + role + '"]')
    .join(',');
function preferred(el: Element) {
  return el.closest(control + ',[data-review-id],[data-review-component],[data-region]')?.matches(control)
    ? el.closest(control)!
    : el;
}
const safe = (s: string | null | undefined) =>
  s && /^[\w.:-]{1,160}$/.test(s) && !/[a-f\d]{16}|\d{8}/i.test(s) ? s : '';
function path(el: Element) {
  const parts: string[] = [];
  for (let n: Element | null = el; n && n.localName !== 'html' && parts.length < 24; n = n.parentElement) {
    const siblings = n.parentElement
      ? [...n.parentElement.children].filter((s) => s.localName === n!.localName)
      : [n];
    parts.unshift(n.localName + ':nth-of-type(' + (siblings.indexOf(n) + 1) + ')');
  }
  return parts.join('>');
}
function describe(el: Element): Target {
  const privateContent = 'input,textarea,select,[contenteditable],[data-private],[data-feedback-redact]';
  const text =
    el.closest(privateContent) || el.querySelector(privateContent)
      ? ''
      : el.matches('button,summary,a,label,h1,h2,h3,h4')
        ? el.textContent
        : '';
  // Read static labels only. Never serialize a form value or a nested selected option.
  const labels = el
    .getAttribute('aria-labelledby')
    ?.split(/\s+/)
    .map((id) => el.ownerDocument.getElementById(id)) ?? [...((el as HTMLInputElement).labels ?? [])];
  const labelled = labels
    .filter((label) => label && !label.closest(privateContent) && !label.querySelector(privateContent))
    .map((label) => label!.textContent)
    .join(' ');
  const raw = (labelled || el.getAttribute('aria-label') || text || '').trim().replace(/\s+/g, ' ');
  const name =
    el.closest('[data-private],[data-feedback-redact],[contenteditable]') ||
    raw.length > 100 ||
    /@|https?:|\d{6}|[a-z0-9_-]{22}/i.test(raw)
      ? ''
      : raw;
  const ancestors: string[] = [],
    frames: string[] = [];
  for (let n = el.parentElement; n; n = n.parentElement) {
    const id = safe(n.getAttribute('data-review-id'));
    if (id) ancestors.push(id);
  }
  for (
    let n = el.ownerDocument.defaultView?.frameElement;
    n && n.id !== 'product';
    n = n.ownerDocument.defaultView?.frameElement
  )
    frames.unshift(path(n));
  const attr = (k: string) => safe(el.closest('[' + k + ']')?.getAttribute(k));
  return {
    id: safe(el.getAttribute('data-review-id')),
    component: attr('data-review-component'),
    region: attr('data-region') || 'document',
    record: attr('data-review-record'),
    role: safe(el.getAttribute('role')) || el.localName,
    name,
    path: path(el),
    frames,
    ancestors,
  };
}
export function inspector(
  frame: HTMLIFrameElement,
  choose: (targets: Target[], index: number) => void,
  cancel: () => void,
) {
  let mode = false,
    pressed = false,
    fixed = false;
  let anchor: Element | undefined;
  let selection: Element[] = [];
  const overlay = document.createElement('div');
  overlay.id = 'design-outline';
  overlay.hidden = true;
  document.body.append(overlay);
  const bound = new WeakSet<Document>();
  // Inaccessible nested frames cannot provide an inner DOM target. While
  // inspecting, intercept the hit at the frame boundary in its owner document.
  const blocked = new Map<HTMLIFrameElement, string>();
  function release() {
    for (const [child, value] of blocked) child.style.pointerEvents = value;
    blocked.clear();
  }
  function protect(doc: Document | null) {
    if (!doc) return;
    for (const child of doc.querySelectorAll('iframe')) {
      if (child.contentDocument) protect(child.contentDocument);
      else if (!blocked.has(child)) {
        blocked.set(child, child.style.pointerEvents);
        child.style.pointerEvents = 'none';
      }
    }
  }
  function boundary(e: MouseEvent) {
    const doc = (e.target as Element).ownerDocument;
    const overlapping = [];
    for (const [child, value] of blocked) {
      if (child.ownerDocument !== doc) continue;
      const r = child.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom) {
        overlapping.push(child);
        child.style.pointerEvents = value;
      }
    }
    try {
      // Browser hit testing respects stacking contexts, clipping, transforms
      // and top-layer dialogs. A frame's bounding box alone proves none of these.
      return doc.elementFromPoint(e.clientX, e.clientY) ?? (e.target as Element);
    } finally {
      for (const child of overlapping) child.style.pointerEvents = 'none';
    }
  }
  // Keep annotations outside the compared document. Clip them to each
  // nested viewport before transforming coordinates into the viewer.
  function bounds(element: Element) {
    if (!element.isConnected || !element.ownerDocument.defaultView) return;
    let { left, top, right, bottom } = element.getBoundingClientRect();
    for (
      let f = element.ownerDocument.defaultView.frameElement;
      f;
      f = f.ownerDocument.defaultView?.frameElement ?? null
    ) {
      const rect = f.getBoundingClientRect();
      const scale = rect.width / (f as HTMLElement).offsetWidth;
      left = rect.left + scale * Math.max(0, left + f.clientLeft);
      right = rect.left + scale * Math.min(f.clientWidth + f.clientLeft, right + f.clientLeft);
      top = rect.top + scale * Math.max(0, top + f.clientTop);
      bottom = rect.top + scale * Math.min(f.clientHeight + f.clientTop, bottom + f.clientTop);
      if (!(right > left && bottom > top)) return;
    }
    return { left, top, right, bottom };
  }
  const markers = new Map<HTMLButtonElement, { target: Target; el?: Element | undefined }>();
  function draw() {
    const placed: Array<{ x: number; y: number }> = [];
    for (const [pin, entry] of markers) {
      const rect = entry.el && bounds(entry.el);
      pin.hidden = !rect || mode;
      if (!rect) continue;
      const limit = frame.getBoundingClientRect();
      let x = Math.min(limit.right - 24, rect.right + 2);
      const y = Math.min(limit.bottom - 24, Math.max(limit.top, rect.top - 12));
      while (placed.some((p) => Math.abs(y - p.y) < 23 && Math.abs(x - p.x) < 23)) x -= 24;
      if (x < limit.left) {
        pin.hidden = true;
        continue;
      }
      placed.push({ x, y });
      pin.style.left = x + 'px';
      pin.style.top = y + 'px';
    }
    const rect = anchor && bounds(anchor);
    overlay.hidden = !rect;
    if (rect)
      Object.assign(overlay.style, {
        left: rect.left + 'px',
        top: rect.top + 'px',
        width: rect.right - rect.left + 'px',
        height: rect.bottom - rect.top + 'px',
      });
  }
  function mapTarget(target: Target) {
    const resolved = resolve(target);
    return typeof resolved === 'string' ? undefined : resolved.el;
  }
  function pins(entries: { target: Target; label: string; index: number; open: () => void }[]) {
    for (const pin of markers.keys()) pin.remove();
    markers.clear();
    for (const { target, index, label, open } of entries) {
      const pin = document.createElement('button');
      pin.type = 'button';
      pin.className = 'review-pin';
      pin.setAttribute('aria-label', 'Feedback ' + index + ' · ' + label);
      pin.textContent = String(index);
      pin.onclick = open;
      pin.hidden = true;
      document.body.append(pin);
      markers.set(pin, { target, el: mapTarget(target) });
    }
    draw();
  }
  function mark(el: Element) {
    anchor = el;
    const info = describe(el);
    overlay.dataset.label = info.role + ' · ' + (info.name || info.id || info.region);
    draw();
  }
  function clear() {
    if (mode) cancel();
    release();
    mode = pressed = fixed = false;
    anchor = undefined;
    selection = [];
    draw();
  }
  function select(el: Element) {
    const chain: Element[] = [];
    for (let n: Element | null = el; n && n.localName !== 'body' && chain.length < 12; n = n.parentElement)
      chain.push(n);
    if (!chain.length) return;
    release();
    mode = pressed = false;
    fixed = true;
    selection = chain;
    const i = Math.max(0, chain.indexOf(preferred(el)));
    mark(chain[i]!);
    choose(chain.map(describe), i);
  }
  function bind(doc: Document | null) {
    if (!doc || bound.has(doc) || !doc.defaultView) return;
    bound.add(doc);
    const win = doc.defaultView;
    function attach() {
      for (const f of doc!.querySelectorAll('iframe')) {
        if (f.contentDocument) bind(f.contentDocument);
      }
    }
    let pending = 0;
    const observe = new MutationObserver(() => {
      attach();
      if (!pending && (markers.size || anchor))
        pending = requestAnimationFrame(() => {
          pending = 0;
          for (const entry of markers.values()) entry.el = mapTarget(entry.target);
          draw();
        });
    });
    observe.observe(doc, { subtree: true, childList: true });
    win.addEventListener('pagehide', () => observe.disconnect(), { once: true });
    win.addEventListener(
      'load',
      (e) => {
        if ((e.target as Element)?.localName === 'iframe') attach();
      },
      true,
    );
    attach();
    win.addEventListener('scroll', draw, true);
    win.addEventListener('pointercancel', clear, true);
    win.addEventListener('blur', () => {
      if (!mode && !fixed) clear();
    });
    win.addEventListener('resize', draw);
    const selecting = (e: MouseEvent | KeyboardEvent) => mode || e.ctrlKey || e.metaKey;
    const stop = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    win.addEventListener(
      'pointermove',
      (e) => {
        if (fixed && !selecting(e)) return;
        if (!selecting(e)) {
          if (!pressed) clear();
          return;
        }
        const el = boundary(e);
        mark(preferred(el));
      },
      true,
    );
    for (const type of [
      'pointerdown',
      'mousedown',
      'pointerup',
      'mouseup',
      'click',
      'auxclick',
      'contextmenu',
      'dblclick',
      'dragstart',
    ] as const) {
      win.addEventListener(
        type,
        (e) => {
          const mouse = e as MouseEvent;
          if (!selecting(mouse) && !pressed) return;
          stop(e);
          if (type === 'pointerdown' || type === 'mousedown') pressed = true;
          if (type === 'pointerup' && boundary(mouse).closest(':disabled')) {
            select(boundary(mouse));
            return;
          }
          if (type === 'click' || type === 'auxclick' || type === 'contextmenu') select(boundary(mouse));
        },
        true,
      );
    }
    win.addEventListener(
      'submit',
      (e) => {
        if (mode || pressed) stop(e);
      },
      true,
    );
    win.addEventListener(
      'focusin',
      (e) => {
        if (mode) mark(e.target as Element);
      },
      true,
    );
    win.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Control' || e.key === 'Meta') protect(frame.contentDocument);
        if (e.key === 'Escape' && (mode || fixed)) {
          stop(e);
          clear();
          return;
        }
        if (selecting(e) && ['Enter', ' '].includes(e.key)) {
          stop(e);
          if (!e.repeat) select(e.target as Element);
        }
      },
      true,
    );
    win.addEventListener(
      'keyup',
      (e) => {
        if (!fixed && !mode && !e.ctrlKey && !e.metaKey) clear();
      },
      true,
    );
  }
  function resolve(t: Target) {
    let doc = frame.contentDocument;
    for (const p of t.frames)
      doc = doc
        ? ([...doc.querySelectorAll('iframe')].find((f) => path(f) === p)?.contentDocument ?? null)
        : null;
    if (!doc) return 'Frame unavailable';
    const candidates = [...doc.querySelectorAll('body *')].filter(
      (el) => (el.getAttribute('role') || el.localName) === t.role,
    );
    const records = candidates.map((el) => ({ el, d: describe(el) })).filter((x) => x.d.record === t.record);
    let hits = records.filter((x) =>
      t.id
        ? x.d.id === t.id
        : x.d.region === t.region &&
          x.d.component === t.component &&
          x.d.name === t.name &&
          x.d.ancestors.join('/') === t.ancestors.join('/'),
    );
    if (!t.id && !t.name) hits = hits.filter((x) => x.d.path === t.path);
    if (hits.length !== 1)
      return hits.length
        ? 'Ambiguous element. Reassociate to choose the intended target.'
        : 'Element unavailable. Restore its state or reassociate.';
    return hits[0]!;
  }
  function locate(t: Target, scroll = true) {
    clear();
    const result = resolve(t);
    if (typeof result === 'string') return result;
    const { el, d } = result;
    if (scroll) {
      for (let n = el.parentElement; n; n = n.parentElement)
        if (n.localName === 'details') (n as HTMLDetailsElement).open = true;
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    }
    if (!el.getClientRects().length)
      return 'Element hidden. Restore its display or open the containing menu.';
    fixed = true;
    mark(el);
    return d.name !== t.name || d.region !== t.region
      ? 'Located · label or region changed'
      : 'Located ' + (t.name || t.role);
  }
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Control' || e.key === 'Meta') protect(frame.contentDocument);
  });
  window.addEventListener('keyup', (e) => {
    if (!mode && !e.ctrlKey && !e.metaKey) release();
  });
  window.addEventListener('resize', draw);
  new ResizeObserver(draw).observe(frame);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') clear();
  });
  return {
    bind,
    pins,
    clear,
    locate,
    highlight(index: number) {
      const target = selection[index];
      if (target?.isConnected) mark(target);
      else clear();
    },
    overlay,
    start() {
      clear();
      protect(frame.contentDocument);
      mode = true;
      draw();
      frame.focus();
      frame.contentWindow?.focus();
    },
  };
}
