import type { Target } from '../review.ts';

const interactive = 'a[href],button,input,textarea,select,summary,label,[role],[tabindex],[contenteditable]';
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
  const raw = (el.getAttribute('aria-label') || text || '').trim().replace(/\s+/g, ' ');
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
    for (const child of blocked.keys()) {
      if (child.ownerDocument !== e.view?.document) continue;
      const b = child.getBoundingClientRect();
      if (e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom)
        return child;
    }
    return e.target as Element;
  }
  function draw() {
    if (!anchor || !anchor.isConnected || !anchor.ownerDocument.defaultView) {
      overlay.hidden = true;
      return;
    }
    let { x, y, width, height } = anchor.getBoundingClientRect();
    for (
      let f = anchor.ownerDocument.defaultView.frameElement;
      f;
      f = f.ownerDocument.defaultView?.frameElement ?? null
    ) {
      const rect = f.getBoundingClientRect(),
        scale = rect.width / (f as HTMLElement).offsetWidth;
      x = rect.left + x * scale;
      y = rect.top + y * scale;
      width *= scale;
      height *= scale;
    }
    overlay.hidden = !width || !height;
    Object.assign(overlay.style, {
      left: x + 'px',
      top: y + 'px',
      width: width + 'px',
      height: height + 'px',
    });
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
    overlay.hidden = true;
  }
  function select(el: Element) {
    const chain: Element[] = [];
    for (let n: Element | null = el; n && n.localName !== 'body' && chain.length < 12; n = n.parentElement)
      chain.push(n);
    if (!chain.length) return;
    release();
    mode = pressed = false;
    fixed = true;
    const i = Math.max(
      0,
      chain.findIndex((n) => n.matches(interactive)),
    );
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
    const observe = new MutationObserver(() => {
      attach();
      if (anchor) draw();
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
        if (el?.closest) mark(el.closest(interactive) ?? el);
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
  function locate(t: Target, scroll = true) {
    clear();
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
    const { el, d } = hits[0]!;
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
    clear,
    locate,
    overlay,
    start() {
      clear();
      protect(frame.contentDocument);
      mode = true;
      frame.focus();
      frame.contentWindow?.focus();
    },
  };
}
