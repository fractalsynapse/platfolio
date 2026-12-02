import * as React from 'react';
import { WorkspaceAction } from '../workspace/workspace-action.tsx';
import { SupportHostContext } from './support-host-state.ts';

export function FeedbackToggle({ className }: { className?: string } = {}) {
  const support = React.useContext(SupportHostContext);
  if (!support) return null;
  return <WorkspaceAction type="button" className={className} aria-label={support.open ? 'Close feedback' : 'Open feedback'}
    aria-expanded={support.open} aria-controls={support.panelId} data-feedback-toggle
    onPointerDown={event => event.preventDefault()} onClick={support.toggle}>
    <span className="ui-feedback-icon" aria-hidden="true" />
  </WorkspaceAction>;
}
