// Keep the original instant and form values intact across preference changes.
const key = 'platfolio.timeZone';
const automatic = new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const picker = document.querySelector<HTMLSelectElement>('select[data-time-zone]');
const zones = new Set(['UTC', ...Intl.supportedValuesOf('timeZone')]);
function preference() {
  try {
    const stored = localStorage.getItem(key);
    if (stored && zones.has(stored)) return stored;
  } catch { /* Storage can be disabled in embedded documents. */ }
  return '';
}

function display(selection: string, root:ParentNode=document) {
  if (picker) picker.value = selection;
  const timeZone = selection || automatic;
  const full = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  });
  const calendar = new Intl.DateTimeFormat('en-CA', {timeZone});
  const today = calendar.format(new Date());
  const clock = new Intl.DateTimeFormat('en-US', {timeZone, hour: 'numeric', minute: '2-digit'});
  const day = new Intl.DateTimeFormat('en-US', {timeZone, month: 'short', day: 'numeric'});
  for (const node of root.querySelectorAll<HTMLElement>('time[datetime], option[data-instant]')) {
    const value = node.getAttribute('datetime') ?? node.dataset.instant;
    if (!value || !/T.*(?:Z|[+-]\d\d:\d\d)$/.test(value) || !Number.isFinite(Date.parse(value))) continue;
    const date = new Date(value);
    const label = full.format(date);
    if (node.hasAttribute('data-compact')) {
      node.title = label;
      node.textContent = (calendar.format(date) === today ? clock : day).format(date);
    } else {
      node.textContent = (node.dataset.prefix ?? '') + label;
    }
  }
}

if (picker) {
  picker.options[0]!.text = 'Automatic (' + automatic + ')';
  // Keep the full list out of each document until the control is used.
  const populate = () => {
    if (picker.options.length > 2) return;
    const selected = picker.value;
    picker.options.length = 1;
    for (const zone of zones) picker.add(new Option(zone.replaceAll('_', ' '), zone));
    picker.value = selected;
  };
  picker.addEventListener('focus', populate);
  picker.addEventListener('pointerdown', populate);
  picker.addEventListener('change', () => {
    try {
      if (picker.value) localStorage.setItem(key, picker.value);
      else localStorage.removeItem(key);
    } catch { /* Still apply the selection to this page. */ }
    display(picker.value);
  });
  picker.closest<HTMLElement>('[data-zone-picker]')!.hidden = false;
}

function restore() {
  const selection = preference();
  if (picker && selection && picker.options.length <= 2) {
    picker.options.length = 1;
    picker.add(new Option(selection.replaceAll('_', ' '), selection));
  }
  display(selection);
}
window.addEventListener('storage', event => {
  if (event.key === key || event.key === null) restore();
});
window.addEventListener('pageshow', event => { if (event.persisted) restore(); });
restore();
document.addEventListener('platfolio:timestamps', event => {
  if (event.target instanceof Element) display(picker?.value ?? preference(), event.target);
});
