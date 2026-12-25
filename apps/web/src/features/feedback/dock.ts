const dock = document.querySelector<HTMLElement>('[data-feedback-dock]');
if (dock) mountDock(dock);

function mountDock(panel: HTMLElement) {
  const toggle = document.querySelector<HTMLButtonElement>('[data-feedback-toggle]')!;
  const close = panel.querySelector<HTMLButtonElement>('[data-feedback-close]')!;
  const frame = panel.querySelector<HTMLIFrameElement>('iframe')!;
  const status = panel.querySelector<HTMLElement>('[role=status]')!;
  const url = new URL(frame.dataset.src!);
  let loaded = false;
  let ready = false;
  let connected = false;
  let connecting = false;

  async function connect() {
    if (panel.hidden || !ready || connecting || connected) return;
    connecting = true;
    status.textContent = '';
    try {
      const response = await fetch('/feedback-handoff', { method: 'POST' });
      if (!response.ok) throw new Error('handoff');
      const result = await response.json() as { code?: string };
      if (!result.code || !/^[A-Za-z0-9_-]{43}$/.test(result.code)) throw new Error('code');
      frame.contentWindow?.postMessage({ type: 'platfolio-feedback-handoff', code: result.code, path: window.location.pathname }, url.origin);
    } catch {
      connecting = false;
      status.textContent = 'Feedback is unavailable. Close and reopen the panel to retry.';
    }
  }

  function setOpen(open: boolean) {
    panel.hidden = !open;
    document.body.classList.toggle('feedback-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    if (!open) return;
    if (!loaded) {
      loaded = true;
      frame.src = url.href;
    } else void connect();
  }

  toggle.addEventListener('click', () => setOpen(panel.hidden));
  close.addEventListener('click', () => {
    setOpen(false);
    toggle.focus();
  });
  window.addEventListener('message', event => {
    if (event.source !== frame.contentWindow || event.origin !== url.origin) return;
    if (event.data?.type === 'platfolio-feedback-ready') {
      ready = true;
      connected = false;
      connecting = false;
      void connect();
    } else if (event.data?.type === 'platfolio-feedback-connected') {
      connected = true;
      connecting = false;
    } else if (event.data?.type === 'platfolio-feedback-retry') {
      connected = false;
      connecting = false;
    }
  });
}
