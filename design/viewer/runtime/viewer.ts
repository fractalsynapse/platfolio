import { contexts, key as contextKey, type Context } from '../review.ts';
import {mountReview} from './dock.ts';
import type { Catalog } from '../catalog/index.ts';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const {catalog, labels, order}: {catalog:Catalog; labels:Record<string,{title:string;path:string}>; order:string[]} =
  JSON.parse(el('catalog').textContent!);
const { workflows, screens, aliases, landings } = catalog;
const frame = el<HTMLIFrameElement>('product');
const area = el('preview-area');
const toggle = el('review-toggle');
const controls = el('review-controls');
const filter = el<HTMLInputElement>('screen-filter');
const workflow = el<HTMLSelectElement>('journey');
const picker = el<HTMLSelectElement>('screen');
const viewport = el<HTMLSelectElement>('viewport');
const theme = el<HTMLSelectElement>('theme');
const prev = el<HTMLButtonElement>('previous-screen');
const next = el<HTMLButtonElement>('next-screen');
const preference = (control: HTMLSelectElement) => 'platfolio.mockup-viewer.' + control.id;
const all = Object.keys(screens);
const members = new Set(order.flatMap(k => workflows[k]!.screens));
const extra = all.filter(id => !members.has(id));
const ids = (key: string) => workflows[key]?.screens ?? extra;
const owner = (id: string, key = '') => [key, ...order].find(k => workflows[k]?.screens.includes(id)) ?? 'other';
const sizes: Record<string,number> = {desktop:1440,tablet:768,compact:360};
const sequence = contexts(catalog);
const numbers = new Map(sequence.map((row,i) => [contextKey(row),i+1]));
const number = el<HTMLInputElement>('review-number');
const back = el<HTMLButtonElement>('review-return');
let position = 0;
let origin: Context;
function step(index:number) {
  const row = sequence[index - 1];
  if (row) go(row.screen,row.workflow);
  else number.value = String(position);
}
number.title = 'Enter a review number from 1 to ' + sequence.length + ' and press Enter';
number.onfocus = () => number.select();
number.onkeydown = event => {
  if (event.key === 'Escape') number.blur();
  if (event.key !== 'Enter') return;
  const value = Number(number.value);
  if (!Number.isInteger(value) || value < 1 || value > sequence.length) {
    number.setCustomValidity(number.title);
    number.reportValidity();
    return;
  }
  number.blur();
  step(value);
};
number.oninput = () => number.setCustomValidity('');
number.onblur = () => {
  number.setCustomValidity('');
  number.value = String(position);
};
let active = '';
let journey = '';
let base = '';
let currentUrl = '';
let lastScroll = 0;
const params = new URLSearchParams(location.search);
let pendingSelection = '';
if (params.has('capture')) document.documentElement.dataset.capture = '';
for (const key of order) workflow.add(new Option(key + ' ' + workflows[key]!.title,key));
if (extra.length) workflow.add(new Option('Additional references', 'other'));
for (const control of [theme,viewport]) {
  const key = preference(control);
  const cookie = document.cookie.split(/;\s*/).find(pair => pair.startsWith(key + '='));
  // Import the previous viewer setting once. The product theme still uses its own storage.
  const saved = cookie?.slice(key.length + 1) ?? localStorage.getItem(key);
  if (saved && [...control.options].some(o => o.value === saved)) control.value = saved;
  if (!cookie) remember(control);
}
function remember(control: HTMLSelectElement) {
  document.cookie = preference(control) + '=' + control.value + '; Path=/viewer; Max-Age=31536000; SameSite=Lax'
    + (location.protocol === 'https:' ? '; Secure' : '');
}
function choices() {
  const terms = filter.value.trim().toLowerCase().split(/\s+/);
  const groups = new Map<string,HTMLOptGroupElement>();
  const custom = workflows[workflow.value]?.groups;
  picker.replaceChildren();
  for (const id of ids(workflow.value)) {
    const item = screens[id]!;
    const group = Object.entries(custom ?? {}).find(([,entries]) => Object.hasOwn(entries,id));
    const label = group?.[0] ?? labels[item.page]!.title;
    const title = group?.[1][id] ?? item.title;
    if (!terms.every(term => (label+' '+title+' '+id+' '+item.implementation+' '+(item.scenario ?? '')).toLowerCase().includes(term))) continue;
    if (!groups.has(label)) {
      const section = document.createElement('optgroup');
      section.label = label;
      groups.set(label,section);
      picker.append(section);
    }
    groups.get(label)!.append(new Option(title,id));
  }
  if (workflow.value !== journey || ![...picker.options].some(o=>o.value===active)) {
    const prompt = new Option(groups.size ? 'Choose a screen' : 'No matching screens','');
    prompt.disabled = true;
    picker.prepend(prompt);
    picker.value = '';
  } else picker.value = active;
}
function expanded(value:boolean) {
  controls.hidden = !value;
  toggle.textContent = value ? 'Collapse' : 'Expand';
  toggle.setAttribute('aria-expanded',String(value));
  el('review-steps').hidden = value;
  if (value) lastScroll = frame.contentWindow?.scrollY ?? 0;
  else if (lastScroll) frame.contentWindow?.scrollTo(0,lastScroll);
}
function details(id:string,key:string) {
  active = id;
  journey = owner(id,key);
  workflow.value = journey;
  filter.value = '';
  choices();
  position = numbers.get(contextKey({workflow:journey,screen:id}))!;
  number.value = String(position);
  prev.disabled = position === 1;
  next.disabled = position === sequence.length;
  const item = screens[id]!;
  const route = labels[item.page]!.path;
  document.title = item.title + ' · Platfolio mockup viewer';
  el('reference-state').hidden = false;
  el('reference-details').hidden = !route;
  el('reference-details').textContent = route;
  el('reference-state').textContent = item.title
    + (item.proposed || item.state === 'proposed' ? ' · Proposed' : '')
    + (item.review === 'draft' ? ' · Draft' : '');
}
function hash(id:string,key:string) {
  const flow = workflows[key];
  return '#' + (flow ? 'reviewed-workflow/' + flow.anchor + '/' : 'reviewed/') + id;
}
function go(id:string,key:string) {
  const target = hash(id,key);
  if (target === location.hash) { history.replaceState(null,'',location.href); navigate(); }
  else location.hash = target;
}
// Scale the painted frame only. Its document must still lay out at the chosen CSS width.
function fitPreview() {
  const width = sizes[viewport.value];
  const scale = width && area.clientWidth ? Math.min(1, area.clientWidth / width) : 1;
  frame.style.width = width ? width + 'px' : '100%';
  frame.style.setProperty('--fit', String(scale));
}
new ResizeObserver(fitPreview).observe(area);

function appearance() {
  document.documentElement.dataset.theme = theme.value;
  localStorage.setItem('platfolio.theme',theme.value);
  localStorage.setItem('starlight-theme',theme.value);
  frame.toggleAttribute('data-fixed',viewport.value !== 'auto');
  fitPreview();
  review?.inspect();
  const root=frame.contentDocument?.documentElement;
  if (root) root.dataset.theme=theme.value;
}
let selectedHash = location.hash;
function navigate(initial = false) {
  selectedHash = location.hash;
  let fragment = location.hash.slice(1) || 'public-home';
  let [kind, a, b, c] = fragment.split('/');
  let key = order.find(k=>workflows[k]!.anchor===a) ?? '';
  let id = aliases[fragment] ?? fragment;
  let variant: string | undefined;
  if (kind === 'workspace-home' || kind === 'public-home') {
    const landing = kind === 'workspace-home' ? landings.workspace : landings.public;
    id = landing.screen;
    key = landing.workflow;
  } else if (kind === 'reviewed-workflow') {
    id = b || workflows[key]?.entry || '';
    variant = c;
  } else if (kind === 'reviewed') {
    id = a ?? '';
    variant = b;
  } else if (kind === 'reviewed-route') id = catalog.pages[a!]?.handoff ?? all.find(k=>screens[k]!.page===a) ?? '';
  else if (kind === 'capture') {
    try {
      const path = decodeURIComponent(fragment.slice(8));
      id = all.find(k=>Object.values(screens[k]!.references).includes(path)) ?? '';
      variant = Object.keys(screens[id]?.references ?? {}).find(v=>screens[id]!.references[v]===path);
    } catch { id = ''; }
  }
  id = aliases[id] ?? id;
  if (!Object.hasOwn(screens,id)) id = landings.public.screen;
  variant = variant?.replace(/^mobile-/, 'compact-');
  if (variant && /^(desktop|tablet|compact)-(light|dark)$/.test(variant)) {
    viewport.value = variant.split('-')[0]!;
    theme.value = variant.split('-')[1]!;
  }
  details(id,key);
  const saved = history.state?.origin;
  origin = saved && numbers.has(contextKey(saved)) ? saved : {workflow:journey,screen:id};
  back.hidden = true;
  lastScroll = 0;
  expanded(initial && !location.hash && !params.has('capture'));
  appearance();
  const item = screens[id]!;
  const storage = 'design.run.' + id;
  const run = sessionStorage.getItem(storage) ?? crypto.randomUUID();
  sessionStorage.setItem(storage,run);
  base = '/preview/' + run + '/' + id;
  currentUrl = history.state?.screen === id && history.state?.url?.startsWith('/preview/') ? history.state.url : base + item.url;
  if (currentUrl !== base + item.url) base = currentUrl.split('/').slice(0,4).join('/');
  pendingSelection = currentUrl;
  review?.loading();
  frame.src = currentUrl;
}
// Record the product location before its images, fonts and islands finish loading.
// A refresh as soon as the next heading appears must restore the new destination.
window.addEventListener('preview-location',event=>{
  if ((event as CustomEvent).detail===frame.contentDocument) syncLocation();
});
window.addEventListener('message', event=>{
  if (event.source!==frame.contentWindow || event.origin!==location.origin) return;
  if (event.data==='preview-ready') syncLocation();
});
frame.addEventListener('load',syncLocation);
// Let only a real click in the active preview open these local documents.
// The preview sandbox continues to block arbitrary popups. Inspectors cancel
// clicks during capture, so listen during bubbling after link rewriting.
function reviewWindows(product:Document,session:string) {
  const seen=new WeakSet<Document>();
  function watch(doc:Document|null) {
    if (!doc || seen.has(doc)) return;
    seen.add(doc);
    doc.addEventListener('click',event=>{
      if (!event.isTrusted || event.defaultPrevented || event.ctrlKey || base!==session ||
          product!==frame.contentDocument || !doc.defaultView || event.target===null) return;
      const link=(event.target as Element).closest?.('a');
      if (!link || link.target!=='_blank' || link.origin!==location.origin || link.search || link.hash) return;
      const dock=product.querySelector<HTMLIFrameElement>('iframe[data-dock-app="feedback"]');
      const support=doc===product && link.pathname===session+'/support-authorization';
      const funding=doc===dock?.contentDocument && link.pathname.startsWith(session+'/priority-credits/feedback/') &&
        /^[a-z0-9-]+$/.test(link.pathname.slice((session+'/priority-credits/feedback/').length));
      if (!support && !funding) return;
      event.preventDefault();
      window.open(link.href,'_blank','noopener,noreferrer');
    });
  }
  watch(product);
  const selector='iframe[data-dock-app="feedback"]';
  product.addEventListener('load',event=>{
    const node=event.target as HTMLIFrameElement|null;
    if (node?.matches?.(selector)) watch(node.contentDocument);
  },true);
  watch(product.querySelector<HTMLIFrameElement>(selector)?.contentDocument??null);
}
let synced:Document|undefined;
function syncLocation() {
  // A late iframe load must never replace a newer selection before hashchange runs.
  if (selectedHash !== location.hash) return;
  const win = frame.contentWindow!;
  if (!base) return;
  if (win.location.pathname === '/viewer') {
    location.hash = win.location.hash;
    return;
  }
  if (!win.location.pathname.startsWith(base + '/')) return;
  if (!win.document.documentElement || synced===win.document) return;
  // Dynamic plan IDs don't have a catalog title. Save their exact URL now,
  // and let preview-ready fill in the title once the document is parsed.
  if (win.document.readyState==='loading' && !all.some(k=>screens[k]!.url===win.location.pathname.slice(base.length)+win.location.search)) {
    const url=win.location.pathname+win.location.search;
    if (url!==currentUrl) {
      history.replaceState({screen:active,url,origin},'',hash(active,journey));
      currentUrl=url;
      selectedHash=location.hash;
    }
    return;
  }
  synced=win.document;
  reviewWindows(synced,base);
  win.document.documentElement.dataset.theme = theme.value;
  const url = win.location.pathname + win.location.search;
  // Selecting a screen already set the controls. Respect manual expansion while it loaded.
  if (url !== pendingSelection) {
    lastScroll = 0;
    expanded(false);
  }
  const selected = url === pendingSelection && url===base+screens[active]?.url && base.endsWith('/'+active);
  pendingSelection = '';
  const product = url.slice(base.length);
  const candidates = all.filter(k=>screens[k]!.url===product);
  // The same URL may represent a pending approval or a verified operation.
  // Returning from a detail page keeps the world that initiated the review.
  const scenario = screens[base.split('/')[3]!]?.scenario;
  const found = candidates.find(k=>k===origin.screen) ?? candidates.find(k=>k===active) ?? candidates.find(k=>screens[k]!.scenario===scenario)
    ?? candidates.find(k=>['hub','public','spoke','identity'].includes(screens[k]!.scenario!)) ?? candidates[0];
  if (found && found !== active) {
    details(found,found===origin.screen ? origin.workflow : journey);
  } else if (!found) {
    el('reference-details').hidden = false;
    el('reference-details').textContent = win.location.pathname.slice(base.length);
    el('reference-state').textContent = win.document.title;
  }
  const here = {screen:active,workflow:journey};
  const landing = [landings.workspace,landings.public].find(l => l.screen === active);
  const destination = !selected || contextKey(here)!==contextKey(origin) ? origin : landing;
  back.hidden = !destination || (selected && contextKey(destination)===contextKey(here));
  if (destination && !back.hidden) {
    back.textContent = 'Back to #' + numbers.get(contextKey(destination)) + ' · ' + screens[destination.screen]!.title;
    back.onclick = () => {
      history.replaceState(null,'',location.href);
      go(destination.screen,destination.workflow);
    };
  }
  review?.show(here,selected?[active]:candidates);
  if (url !== currentUrl) {
    currentUrl = url;
    history.replaceState({ screen: active, url, origin },'',hash(active,journey));
    selectedHash = location.hash;
  }
}
workflow.onchange = () => { filter.value = ''; choices(); };
filter.oninput = choices;
picker.onchange = () => go(picker.value,workflow.value);
prev.onclick = () => step(position - 1);
next.onclick = () => step(position + 1);
toggle.onclick = () => expanded(controls.hidden);
function changePreference(control: HTMLSelectElement) {
  remember(control);
  // Once a reviewer changes an explicit capture variant, reload their new selection.
  if (/\/(desktop|tablet|compact|mobile)-(light|dark)$/.test(location.hash) || location.hash.startsWith('#capture/')) {
    remember(theme);
    remember(viewport);
    history.replaceState(history.state,'',hash(active,journey));
    selectedHash = location.hash;
  }
  appearance();
}
for (const control of [theme,viewport]) control.onchange = () => changePreference(control);
window.addEventListener('storage', event=>{
  if (event.key!=='platfolio.theme' || !['dark','light'].includes(event.newValue ?? '')) return;
  theme.value=event.newValue!;
  changePreference(theme);
});
window.addEventListener('hashchange',()=>navigate());
window.addEventListener('resize', () => { if (viewport.value==='auto') appearance(); });
const review=params.has('capture') ? undefined : mountReview(catalog,frame,theme,viewport,go,hash,()=>{selectedHash=location.hash});
navigate(true);
