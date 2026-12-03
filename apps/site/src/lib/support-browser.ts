import { parseFeedbackMessage, type SupportBrowser } from '@platfolio/ui';

export function lockSupportScroll(): () => void {
  const root = document.documentElement;
  const { overflow, scrollbarGutter } = root.style;
  root.style.scrollbarGutter = 'stable';
  root.style.overflow = 'hidden';
  return () => {
    root.style.overflow = overflow;
    root.style.scrollbarGutter = scrollbarGutter;
  };
}

export function supportBrowser(): SupportBrowser {
  return {
    origin: location.origin,
    host: new URLSearchParams(location.search).get('host'),
    parent: window.parent === window ? null : window.parent,
    opener: window.opener as Window | null,
    path: () => location.pathname.slice(0, 512),
    lockScroll: lockSupportScroll,
    activeElement: () => document.activeElement instanceof HTMLElement ? document.activeElement : null,
    openPopup: url => window.open(url, '_blank', 'popup,width=580,height=700'),
    listen: receive => {
      const handler = (event: MessageEvent<unknown>) => {
        const message = parseFeedbackMessage(event.data);
        if (message) receive(message, event.source, event.origin);
      };
      window.addEventListener('message', handler);
      return () => window.removeEventListener('message', handler);
    },
    copy: text => navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('Clipboard unavailable')),
    download: file => {
      const bytes = Uint8Array.from(atob(file.data), value => value.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: file.type }));
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      link.click();
      URL.revokeObjectURL(url);
    },
  };
}
