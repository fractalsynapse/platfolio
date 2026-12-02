import * as React from 'react';
import type { RequestBodyOf, SupportProject } from '@platfolio/api-contract/generated/types';
import { SdkContext, SdkProvider } from '../sdk/use-operation.ts';
import { sendFeedbackMessage } from './bridge.ts';
import { supportConnectPath } from '../workspace/routes.ts';
import { SupportBrowserContext } from './support-browser.ts';
import { SupportTabs } from './support-tabs.tsx';

const params = {};

export function FrameSession({ project, host }: { project: SupportProject; host: string }) {
  const browser = React.useContext(SupportBrowserContext)!;
  const sdk = React.useContext(SdkContext)!;
  const exchange = React.useCallback((code: string, body: RequestBodyOf<'exchangeSupportHandoff'>) =>
    sdk.transport.call('exchangeSupportHandoff', { params, body }, { token: async () => code }), [sdk.transport]);
  const [session, setSession] = React.useState<string>();
  const [path, setPath] = React.useState('/');
  const [canCapture, setCanCapture] = React.useState(false);
  const [preview, setPreview] = React.useState<Blob>();
  const [waiting, setWaiting] = React.useState(false);
  const [problem, setProblem] = React.useState('');
  const popup = React.useRef<Window | null>(null);
  const handoff = React.useRef<string | null>(null);
  const local = host === project.intakeOrigin;
  const authenticationOrigin = local ? project.intakeOrigin : project.hubOrigin;

  React.useEffect(() => {
    const unlisten = browser.listen((value, source, origin) => {
      const fromParent = browser.parent && source === browser.parent && origin === host;
      const fromPopup = popup.current && source === popup.current && origin === authenticationOrigin;
      if (fromPopup && value.type === 'platfolio-feedback:connect-ready') {
        sendFeedbackMessage(popup.current, authenticationOrigin, { type: 'platfolio-feedback:connect-origin', origin: host });
        return;
      }
      if (fromParent && value.type === 'platfolio-feedback:host') {
        setPath(value.path);
        setCanCapture(value.capture);
      }
      if (fromParent && value.type === 'platfolio-feedback:preview') {
        setPreview(value.preview ?? undefined);
      }
      if ((!fromParent && !fromPopup) || value.type !== 'platfolio-feedback:handoff' ||
          value.code === handoff.current) return;
      handoff.current = value.code;
      setWaiting(true);
      setProblem('');
      void exchange(value.code, { origin: host, issuer: local ? 'private' : 'hub' }).then(result => {
        setWaiting(false);
        if (!result.ok) {
          setProblem('Couldn’t open your feedback session. Reconnect and try again.');
          return;
        }
        setSession(result.value.sessionCredential);
        if (fromPopup) {
          popup.current?.close();
          popup.current = null;
        }
      });
    });
    sendFeedbackMessage(browser.parent, host, { type: 'platfolio-feedback:ready' });
    return unlisten;
  }, [authenticationOrigin, browser, exchange, host, local]);

  const scopedSdk = React.useMemo(() => ({ ...sdk, auth: { token: async () => session ?? '' } }), [sdk, session]);
  const capture = canCapture ? () => sendFeedbackMessage(browser.parent, host, { type: 'platfolio-feedback:capture' }) : undefined;
  const connect = () => {
    setProblem('');
    popup.current = browser.openPopup(new URL(supportConnectPath, authenticationOrigin));
    if (!popup.current) setProblem('Allow the sign-in window to open, then try again.');
  };

  return <main className="ui-support-frame">
    <h1>{project.title} feedback</h1>
    {!session ? <>
      <p>Connect your account to submit and track feedback.</p>
      <button type="button" onClick={connect} disabled={waiting}>Connect account</button>
      {waiting && <p role="status">Connecting feedback…</p>}
    </> : <SdkProvider value={scopedSdk}>
      <SupportTabs hubOrigin={project.hubOrigin} host={host} path={path} preview={preview} clearPreview={() => setPreview(undefined)} capture={capture} reconnect={connect} />
    </SdkProvider>}
    {problem && <p role="alert">{problem}</p>}
  </main>;
}
