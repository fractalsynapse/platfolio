// A site dialog on a feedback-enabled page blocks interaction inside the host.
// The sibling feedback dock retains its independent focus and controls.
export function showSiteDialog(dialog: HTMLDialogElement) {
  const host = document.body.classList.contains('has-feedback-dock')
    ? dialog.closest<HTMLElement>('[data-feedback-host]') : undefined;
  if (!host) {
    dialog.showModal();
    return;
  }
  const alreadyOpen = host.querySelector<HTMLDialogElement>('dialog[data-site-modal][open]');
  if (alreadyOpen && alreadyOpen !== dialog) return;
  if (dialog.open) return;
  const siblings: HTMLElement[] = [];
  for (let node: Element | null = dialog; node && node !== host; node = node.parentElement) {
    for (const sibling of node.parentElement?.children ?? []) {
      if (sibling !== node && sibling instanceof HTMLElement && !sibling.inert &&
          !sibling.matches('[data-feedback-toggle]') && !sibling.querySelector('[data-feedback-toggle]')) {
        sibling.inert = true;
        siblings.push(sibling);
      }
    }
  }
  dialog.setAttribute('data-site-modal', '');
  host.dataset.siteDialogOpen = '';
  const events = new AbortController();
  const remove = () => {
    events.abort();
    delete host.dataset.siteDialogOpen;
    dialog.removeAttribute('data-site-modal');
    for (const sibling of siblings) sibling.inert = false;
    observer.disconnect();
  };
  const observer = new MutationObserver(() => { if (!host.contains(dialog) || !dialog.open) remove(); });
  dialog.addEventListener('close', remove, { once: true, signal: events.signal });
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    dialog.close();
  }, { signal: events.signal });
  dialog.show();
  observer.observe(host, { childList: true, subtree: true });
  observer.observe(dialog, { attributes: true, attributeFilter: ['open'] });
}
