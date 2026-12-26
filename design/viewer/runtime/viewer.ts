import type { Catalog } from '../catalog/index.ts';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const {catalog, labels, order}: {catalog:Catalog; labels:Record<string,{title:string;path:string}>; order:string[]} =
  JSON.parse(el('catalog').textContent!);
const { workflows, screens, aliases, landings } = catalog;
const frame = el<HTMLIFrameElement>('product');
const area = el('preview-area');
const toggle = el('review-toggle');
const controls = el('review-controls');
const notice = el('notice');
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
  const list = ids(journey);
  prev.disabled = list.indexOf(id) <= 0;
  next.disabled = list.indexOf(id) >= list.length-1;
  const item = screens[id]!;
  const route = labels[item.page]!.path;
  document.title = item.title + ' · Platfolio mockup viewer';
  el('reference-state').hidden = false;
  el('reference-details').hidden = !route;
  el('reference-details').textContent = route;
  el('reference-state').textContent = item.title + (item.scenario ? '' : ' · Historical reference')
    + (item.proposed || item.state === 'proposed' ? ' · Proposed' : '')
    + (item.review === 'draft' ? ' · Draft' : '');
}
function hash(id:string,key:string) {
  const flow = workflows[key];
  return '#' + (flow ? 'reviewed-workflow/' + flow.anchor + '/' : 'reviewed/') + id;
}
function go(id:string,key:string) {
  const target = hash(id,key);
  if (target === location.hash) navigate();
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
  const item = screens[active]!;
  document.documentElement.dataset.theme = theme.value;
  localStorage.setItem('platfolio.theme',theme.value);
  localStorage.setItem('starlight-theme',theme.value);
  notice.hidden = true;
  frame.toggleAttribute('data-fixed',viewport.value !== 'auto');
  fitPreview();
  if (item.scenario) {
    if (frame.contentDocument) frame.contentDocument.documentElement.dataset.theme = theme.value;
  } else {
    const size = viewport.value === 'auto' ? (innerWidth <= 800 ? 'compact':'desktop') : viewport.value;
    let variant = size + '-' + theme.value;
    if (!item.references[variant]) {
      variant = ['desktop-'+theme.value,'compact-'+theme.value,...Object.keys(item.references)].find(v=>item.references[v])!;
      notice.textContent = 'No ' + size + ' reference. Showing ' + variant.replace('-', ' ') + ' artwork.';
      notice.hidden = false;
    }
    const query = new URLSearchParams({capture:'1'});
    if (params.has('region')) query.set('region',params.get('region')!);
    const src = '/history/viewer.html?' + query + '#reviewed/' + active + '/' + variant;
    if (frame.getAttribute('src') !== src) frame.src = src;
  }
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
  lastScroll = 0;
  expanded(initial && !location.hash && !params.has('capture'));
  appearance();
  const item = screens[id]!;
  base = '';
  if (!item.scenario) return;
  const storage = 'design.run.' + id;
  const run = sessionStorage.getItem(storage) ?? crypto.randomUUID();
  sessionStorage.setItem(storage,run);
  base = '/preview/' + run + '/' + id;
  currentUrl = history.state?.screen === id && history.state?.url?.startsWith('/preview/') ? history.state.url : base + item.url;
  if (currentUrl !== base + item.url) base = currentUrl.split('/').slice(0,4).join('/');
  pendingSelection = currentUrl;
  frame.src = currentUrl;
}
frame.addEventListener('load', () => {
  // A late iframe load must never replace a newer selection before hashchange runs.
  if (selectedHash !== location.hash) return;
  const win = frame.contentWindow!;
  if (!base) {
    if (win.location.pathname==='/history/viewer.html') {
      win.addEventListener('hashchange',()=>{
        const [kind,id]=win.location.hash.slice(1).split('/');
        if (kind==='reviewed' && id && screens[id] && id!==active) go(id,owner(id,journey));
      });
    }
    return;
  }
  if (win.location.pathname === '/viewer') {
    location.hash = win.location.hash;
    return;
  }
  if (!win.location.pathname.startsWith(base + '/')) return;
  const archived=win.document.querySelector<HTMLElement>('main[data-archive]')?.dataset.archive;
  if (archived && screens[archived]?.implementation==='reference') {
    go(archived,owner(archived,journey));
    return;
  }
  win.document.documentElement.dataset.theme = theme.value;
  const url = win.location.pathname + win.location.search;
  // Selecting a screen already set the controls. Respect manual expansion while it loaded.
  if (url !== pendingSelection) {
    lastScroll = 0;
    expanded(false);
  }
  pendingSelection = '';
  const product = url.slice(base.length);
  const candidates = all.filter(k=>screens[k]!.url===product);
  // The same URL may represent a pending approval or a verified operation.
  // Returning from a detail page keeps the world that initiated the review.
  const scenario = screens[base.split('/')[3]!]?.scenario;
  const found = candidates.find(k=>k===active) ?? candidates.find(k=>screens[k]!.scenario===scenario)
    ?? candidates.find(k=>['hub','public','spoke','identity'].includes(screens[k]!.scenario!)) ?? candidates[0];
  if (found && found !== active) {
    details(found,journey);
  } else if (!found) {
    el('reference-details').hidden = false;
    el('reference-details').textContent = win.location.pathname.slice(base.length);
    el('reference-state').textContent = win.document.title;
  }
  if (url !== currentUrl) {
    currentUrl = url;
    history.replaceState({ screen: active, url },'',hash(active,journey));
    selectedHash = location.hash;
  }
});
workflow.onchange = () => { filter.value = ''; choices(); };
filter.oninput = choices;
picker.onchange = () => go(picker.value,workflow.value);
prev.onclick = () => go(ids(journey)[ids(journey).indexOf(active)-1]!,journey);
next.onclick = () => go(ids(journey)[ids(journey).indexOf(active)+1]!,journey);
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
navigate(true);
