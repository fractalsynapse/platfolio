import * as React from 'react';
import { FeedbackToggle } from '../support/feedback-toggle.tsx';
import { SupportHostContext } from '../support/support-host-state.ts';

export function WorkspaceDialog({ title, onCancel, children }: {
  readonly title: string;
  readonly onCancel: () => void;
  readonly children: React.ReactNode;
}): React.ReactElement {
  const dialog = React.useRef<HTMLDialogElement>(null);
  const heading = React.useId();
  const support = React.useContext(SupportHostContext);
  const paused = support?.open === true;
  const previous = React.useRef<Element | null>(null);

  React.useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    previous.current = element.ownerDocument.activeElement;
    return () => {
      element.close();
      if (previous.current instanceof HTMLElement && previous.current.isConnected) previous.current.focus();
    };
  }, []);
  React.useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (element.open) element.close();
    if (paused) element.show();
    else element.showModal();
  }, [paused]);

  return <>
    {paused && <div className="ui-feedback-dialog-backdrop" aria-hidden="true" />}
    <dialog className="ui-workspace-panel ui-workspace-dialog" ref={dialog} aria-labelledby={heading}
      data-feedback-paused={paused || undefined} onCancel={(event) => { event.preventDefault(); onCancel(); }}>
      <div className="ui-feedback-dialog-title"><h2 id={heading}>{title}</h2><FeedbackToggle /></div>
      {children}
    </dialog>
  </>;
}
