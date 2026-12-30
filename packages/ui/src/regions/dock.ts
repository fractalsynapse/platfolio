import { captureHost, captureSupported, previewCapture } from '@platfolio/ui/regions/capture.ts';

const dock = document.querySelector<HTMLElement>('[data-feedback-dock]');
if (dock) mountDock(dock);

function mountDock(panel: HTMLElement) {
  const toggle = document.querySelector<HTMLButtonElement>('[data-feedback-toggle]')!;
  const close = panel.querySelector<HTMLButtonElement>('[data-feedback-close]')!;
  const frame = panel.querySelector<HTMLIFrameElement>('iframe')!;
  const status = panel.querySelector<HTMLElement>('[role=status]')!;
  const url = new URL(frame.dataset.src!);
  const host = document.querySelector<HTMLElement>('[data-feedback-host]')!;
  const capture = panel.querySelector<HTMLButtonElement>('[data-capture-host]')!;
  const preview = panel.querySelector<HTMLElement>('[data-capture-preview]')!;
  const tabs = panel.querySelectorAll<HTMLButtonElement>('[data-dock-tab]');
  const apps = panel.querySelectorAll<HTMLIFrameElement>('[data-dock-app]');
  for (const tab of tabs) tab.addEventListener('click', () => {
    for (const other of tabs) other.setAttribute('aria-pressed', String(other === tab));
    for (const app of apps) {
      app.hidden = app.dataset.dockApp !== tab.dataset.dockTab;
      if (!app.hidden && !app.src && app.dataset.src) app.src = app.dataset.src;
    }
    capture.hidden = frame.hidden;
    preview.hidden = frame.hidden || !preview.querySelector('canvas')?.width || !discard;
  });
  const supported = !panel.dataset.captureIssue && captureSupported();
  let capturing = false;
  let screenshot: Blob | undefined;
  let discard: (() => void) | undefined;
  capture.disabled = !supported;
  const notify = (message: string) => { status.textContent = message; };

  function sendScreenshot() {
    if (!screenshot || !connected || panel.hidden) return;
    frame.contentWindow?.postMessage({ type: 'platfolio-feedback-screenshot', image: screenshot }, url.origin);
    screenshot = undefined;
  }
  let loaded = false;
  let frameNonce: string | undefined;
  let connected = false;
  let connecting = false;

  async function connect() {
    if (panel.hidden || !frameNonce || connecting || connected) return;
    connecting = true;
    status.textContent = '';
    try {
      const response = await fetch('/feedback-handoff', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ frameNonce }) });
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
    if (open && panel.hidden) {
      // Preserve the site's layout width while giving the dock its own space.
      host.style.setProperty('--site-frame-inline-size', host.clientWidth + 'px');
    }
    panel.hidden = !open;
    document.body.classList.toggle('feedback-open', open);
    if (!open) host.style.removeProperty('--site-frame-inline-size');
    toggle.setAttribute('aria-expanded', String(open));
    if (!open) return;
    if (!loaded) {
      loaded = true;
      frame.src = url.href;
    } else void connect();
    sendScreenshot();
  }

  async function takeScreenshot() {
    if (capturing || frame.hidden) return;
    if (!supported) {
      setOpen(true);
      notify('Page capture is unavailable in this browser. You can still attach a file or send text.');
      return;
    }
    capturing = true;
    discard?.();
    setOpen(false);
    try {
      const image = await captureHost(host);
      setOpen(true);
      discard = previewCapture(preview, image, blob => {
        screenshot = blob;
        sendScreenshot();
        notify('Redacted screenshot ready for your report.');
      }, notify);
    } catch {
      setOpen(true);
      notify('Platfolio could not verify the unchanged page capture. You can attach a file or send text.');
    } finally {
      capturing = false;
    }
  }

  capture.addEventListener('pointerdown', event => event.preventDefault());
  capture.addEventListener('click', () => void takeScreenshot());
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.repeat || !event.altKey || !event.shiftKey) return;
    if (event.code === 'KeyF') {
      event.preventDefault();
      setOpen(panel.hidden);
    } else if (event.code === 'KeyS') {
      event.preventDefault();
      void takeScreenshot();
    }
  });
  toggle.setAttribute('aria-keyshortcuts', 'Alt+Shift+F');
  capture.setAttribute('aria-keyshortcuts', 'Alt+Shift+S');
  toggle.addEventListener('click', () => setOpen(panel.hidden));
  close.addEventListener('click', () => {
    setOpen(false);
    toggle.focus();
  });
  window.addEventListener('message', event => {
    if (event.source !== frame.contentWindow || event.origin !== url.origin) return;
    if (event.data?.type === 'platfolio-feedback-ready' && /^[a-f0-9-]{36}$/.test(event.data.nonce)) {
      frameNonce = event.data.nonce;
      connected = false;
      connecting = false;
      void connect();
    } else if (event.data?.type === 'platfolio-feedback-connected') {
      connected = true;
      connecting = false;
      const issue = panel.dataset.captureIssue ?? (supported ? undefined : navigator.mediaDevices ? 'unsupported' : 'unavailable');
      if (issue === 'unsupported')
        notify('This browser cannot capture the page. Attach a file or continue with text.');
      if (issue === 'unavailable')
        notify('Capture is unavailable. Attach a file or continue with text.');
      sendScreenshot();
    } else if (event.data?.type === 'platfolio-feedback-retry') {
      connected = false;
      connecting = false;
    }
  });
}
