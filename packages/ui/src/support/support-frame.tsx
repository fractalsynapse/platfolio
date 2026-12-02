import * as React from 'react';
import { useOperation } from '../sdk/use-operation.ts';
import { exactOrigin } from './bridge.ts';
import { FrameSession } from './frame-session.tsx';
import { SupportBrowserContext } from './support-browser.ts';

const params = {};

export function SupportFrame() {
  const { state } = useOperation('getSupportProject', { params, anonymous: true });
  const browser = React.useContext(SupportBrowserContext)!;
  const host = exactOrigin(browser.host) ?? (browser.parent === null ? browser.origin : undefined);
  if (state.status === 'failed') return <main className="ui-support-frame"><h1>Feedback is unavailable</h1></main>;
  if (state.status !== 'loaded') return <main className="ui-support-frame"><p role="status">Opening feedback…</p></main>;
  const project = state.data;
  if (project.role !== 'private' || project.intakeOrigin !== browser.origin || !host || !project.allowedOrigins.includes(host)) {
    return <main className="ui-support-frame"><h1>Feedback is unavailable for this site</h1></main>;
  }
  return <FrameSession project={project} host={host} />;
}
