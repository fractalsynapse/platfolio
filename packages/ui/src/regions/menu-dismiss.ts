const openMenus = 'details[data-dismiss-menu][open]';

document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const target = event.target;
  if (target.closest('[data-feedback-toggle], [data-feedback-dock]')) return;
  const link = target.closest('a[href]');
  for (const menu of document.querySelectorAll<HTMLDetailsElement>(openMenus)) {
    if (!menu.contains(target) || (link && menu.contains(link))) menu.open = false;
  }
});

document.addEventListener('submit', (event) => {
  if (event.target instanceof Element) {
    const menu = event.target.closest<HTMLDetailsElement>(openMenus);
    if (menu) menu.open = false;
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || event.defaultPrevented || !(event.target instanceof Element)) return;
  const menu = event.target.closest<HTMLDetailsElement>(openMenus);
  if (!menu) return;
  event.preventDefault();
  menu.open = false;
  menu.querySelector('summary')?.focus();
});
