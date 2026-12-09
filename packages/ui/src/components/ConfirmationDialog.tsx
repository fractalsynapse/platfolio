import { useEffect, useId, useRef, type MouseEvent } from 'react';
import './confirmation-dialog.css';

interface Props {
  title: string;
  description: string;
  triggerLabel: string;
  triggerClass: string;
  confirmLabel: string;
  reviewHref: string;
  cancelHref: string;
  fields: Readonly<Record<string, string>>;
  initiallyOpen?: boolean;
  error?: string;
}

function opensInCurrentTab(event: MouseEvent<HTMLAnchorElement>) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
}

export default function ConfirmationDialog({ title, description, triggerLabel, triggerClass, confirmLabel,
  reviewHref, cancelHref, fields, initiallyOpen = false, error }: Props) {
  const id = useId();
  const trigger = useRef<HTMLAnchorElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!initiallyOpen || !element || element.matches(':modal')) return;
    // The server renders the inline review for clients without JavaScript.
    element.removeAttribute('open');
    element.showModal();
    cancel.current?.focus();
  }, [initiallyOpen]);

  return <>
    <a ref={trigger} className={triggerClass} href={reviewHref} aria-haspopup="dialog" onClick={(event) => {
      if (!dialog.current || !opensInCurrentTab(event)) return;
      event.preventDefault();
      dialog.current.showModal();
      cancel.current?.focus();
    }}>{triggerLabel}</a>
    <dialog ref={dialog} className="confirmation-dialog panel" aria-labelledby={id} aria-describedby={id + '-description'}
      open={initiallyOpen} onClose={() => {
        if (initiallyOpen) window.history.replaceState(window.history.state, '', cancelHref);
        trigger.current?.focus();
      }}>
      <h2 id={id}>{title}</h2>
      <p id={id + '-description'}>{description}</p>
      {error && <p className="workspace-error" role="alert">{error}</p>}
      <form method="post" action={reviewHref} className="button-row">
        {Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <button className="button primary" type="submit">{confirmLabel}</button>
        <a ref={cancel} className="button secondary" href={cancelHref} onClick={(event) => {
          if (!dialog.current?.matches(':modal') || !opensInCurrentTab(event)) return;
          event.preventDefault();
          dialog.current.close();
        }}>Cancel</a>
      </form>
    </dialog>
  </>;
}
