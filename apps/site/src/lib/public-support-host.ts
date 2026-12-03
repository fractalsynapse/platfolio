import { lockSupportScroll } from './support-browser.ts';
import { captureRedactedPreview, parseFeedbackMessage, readPublicSupportProject,
  supportFrameSandbox, supportFrameUrl } from '@platfolio/ui';

/** Static pages keep their server-rendered header. Only the hosted feedback form mounts React. */
export async function mountPublicFeedback(site: HTMLElement, sidebar: HTMLElement, apiBaseUrl: string) {
  const button = site.querySelector<HTMLButtonElement>('[data-public-feedback]');
  const frame = sidebar.querySelector('iframe');
  const close = sidebar.querySelector<HTMLButtonElement>('button');
  const publicMain = site.querySelector('main');
  if (!button || !frame || !close || !publicMain) return;
  const result = await readPublicSupportProject(apiBaseUrl);
  if (!result.ok || !result.value.allowedOrigins.includes(window.location.origin)) return;
  const { intakeOrigin } = result.value;
  button.hidden = false;
  let preview: Promise<Blob | null> | undefined;
  let previous: HTMLElement | undefined;
  let mounted = false;
  let releaseScroll: (() => void) | undefined;

  const update = (open: boolean) => {
    if (open) {
      previous = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
      preview = captureRedactedPreview(site).catch(() => null);
      releaseScroll = lockSupportScroll();
      if (!mounted) {
        frame.setAttribute('sandbox', supportFrameSandbox);
        frame.src = supportFrameUrl(intakeOrigin, window.location.origin);
        mounted = true;
      }
    } else {
      releaseScroll?.();
      releaseScroll = undefined;
    }
    sidebar.hidden = !open;
    publicMain.inert = open;
    for (const link of site.querySelectorAll<HTMLElement>('header a')) link.inert = open;
    site.parentElement?.toggleAttribute('data-feedback-open', open);
    site.parentElement?.classList.toggle('ui-popout', open);
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', open ? 'Close feedback' : 'Open feedback');
    if (open) close.focus({ preventScroll: true });
    else (previous ?? button).focus({ preventScroll: true });
  };

  button.addEventListener('pointerdown', event => event.preventDefault());
  button.addEventListener('click', () => update(sidebar.hidden));
  close.addEventListener('click', () => update(false));
  window.addEventListener('message', (event: MessageEvent) => {
    if (sidebar.hidden || event.origin !== intakeOrigin || event.source !== frame.contentWindow) return;
    const content = parseFeedbackMessage(event.data);
    if (content?.type === 'platfolio-feedback:ready') frame.contentWindow?.postMessage({
      type: 'platfolio-feedback:host', path: window.location.pathname.slice(0, 512), capture: true,
    }, intakeOrigin);
    if (content?.type === 'platfolio-feedback:capture') void preview?.then(blob => {
      frame.contentWindow?.postMessage({ type: 'platfolio-feedback:preview', preview: blob }, intakeOrigin);
    });
  });
}
