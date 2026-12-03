import * as React from 'react';
import { useCommand, useOperation } from '../sdk/use-operation.ts';
import { sendFeedbackMessage } from './bridge.ts';
import { SupportBrowserContext } from './support-browser.ts';

const params = {};

export function SupportConnect() {
  const browser = React.useContext(SupportBrowserContext)!;
  const { state } = useOperation('getSupportProject', { params, anonymous: true });
  const issue = useCommand('issueSupportHandoff');
  const [origin, setOrigin] = React.useState<string>();
  const [problem, setProblem] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const project = state.status === 'loaded' ? state.data : undefined;
  React.useEffect(() => {
    if (!project || !browser.opener) return;
    const expected = project.intakeOrigin;
    const unlisten = browser.listen((data, source, origin) => {
      if (source !== browser.opener || origin !== expected) return;
      if (data.type === 'platfolio-feedback:connect-origin' && project.allowedOrigins.includes(data.origin)) setOrigin(data.origin);
    });
    sendFeedbackMessage(browser.opener, expected, { type: 'platfolio-feedback:connect-ready' });
    return unlisten;
  }, [browser, project]);

  async function connect() {
    if (!project || !origin || !browser.opener || pending) return;
    setPending(true);
    const result = await issue({ params, body: { origin } });
    setPending(false);
    if (!result.ok) return setProblem('Couldn’t connect your feedback account. Try again.');
    sendFeedbackMessage(browser.opener, project.intakeOrigin, { type: 'platfolio-feedback:handoff', code: result.value.code });
    setProblem('Feedback is connected. Return to your feedback tab.');
  }
  return <main className="ui-support-frame">
    <h1>Connect your feedback account</h1>
    {origin ? <p>Use your Platfolio account to submit and track feedback from <strong>{origin}</strong>.</p>
      : <p>Open this window from the feedback form to connect.</p>}
    <button type="button" disabled={!origin || pending} onClick={() => void connect()}>Continue to feedback</button>
    {problem && <p role="status">{problem}</p>}
  </main>;
}
