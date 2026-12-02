import * as React from 'react';
import { SdkContext, SdkProvider, useCommand, useOperation } from '../sdk/use-operation.ts';
import type { FreshnessSource, Transport } from '../sdk/transport.ts';
import { sendFeedbackMessage, supportFrameSandbox, supportFrameUrl } from './bridge.ts';
import { SupportBrowserContext } from './support-browser.ts';
import { SupportHostContext } from './support-host-state.ts';
import { captureRedactedPreview } from './redacted-preview.ts';

const params = {};
export function SupportHost({ children }: { children: React.ReactNode }) {
  const browser = React.useContext(SupportBrowserContext);
  const { state } = useOperation('getSupportProject', { params, anonymous: true });
  const issue = useCommand('issueSupportHandoff');
  const project = browser && state.status === 'loaded' && state.data.allowedOrigins.includes(browser.origin) ? state.data : undefined;
  const sdk = React.useContext(SdkContext)!;
  const [open, setOpen] = React.useState(false);
  const [mounted, setMounted] = React.useState(false);
  const panelId = React.useId();
  const site = React.useRef<HTMLDivElement>(null);
  const iframe = React.useRef<HTMLIFrameElement>(null);
  const closeButton = React.useRef<HTMLButtonElement>(null);
  const frozen = React.useRef(false);
  const releaseScroll = React.useRef<(() => void) | undefined>(undefined);
  const before = React.useRef<HTMLElement | null>(null);
  const snapshot = React.useRef<Promise<Blob | null> | undefined>(undefined);
  const paused = React.useRef(new Set<() => void>());

  const viewSdk = React.useMemo(() => {
    const freshnessSources = new Map<string, FreshnessSource>();
    const transport: Transport = {
      kind: sdk.transport.kind,
      freshness: key => {
        const cached = freshnessSources.get(key);
        if (cached) return cached;
        const source = sdk.transport.freshness?.(key);
        if (!source) return;
        const wrapped = { kind: source.kind,
          subscribe: (notify: () => void) => source.subscribe(() => { if (!frozen.current) notify(); }) };
        freshnessSources.set(key, wrapped);
        return wrapped;
      },
      call: async (operation, input, auth, signal) => {
        const result = await sdk.transport.call(operation, input, auth, signal);
        if (frozen.current) await new Promise<void>(resolve => paused.current.add(resolve));
        return result;
      },
    };
    return { ...sdk, transport };
  }, [sdk]);

  function resume() {
    frozen.current = false;
    releaseScroll.current?.();
    releaseScroll.current = undefined;
    for (const release of paused.current) release();
    paused.current.clear();
  }

  function toggle() {
    if (frozen.current) {
      resume();
      setOpen(false);
      return;
    }
    if (!site.current) return;
    before.current = browser?.activeElement() ?? null;
    frozen.current = true;
    snapshot.current = captureRedactedPreview(site.current).catch(() => null);
    releaseScroll.current = browser?.lockScroll();
    setMounted(true);
    setOpen(true);
  }

  React.useEffect(() => () => { resume(); }, []);
  React.useLayoutEffect(() => {
    if (open) closeButton.current?.focus({ preventScroll: true });
    else if (before.current?.isConnected) {
      before.current.focus({ preventScroll: true });
      before.current = null;
    }
  }, [open]);

  const intakeOrigin = project?.intakeOrigin;
  const sendContext = React.useCallback(() => {
    if (!browser || !intakeOrigin) return;
    sendFeedbackMessage(iframe.current?.contentWindow, intakeOrigin, {
      type: 'platfolio-feedback:host', path: browser.path(), capture: true,
    });
  }, [browser, intakeOrigin]);

  React.useEffect(() => {
    if (!browser || !intakeOrigin || !open) return;
    sendContext();
    return browser.listen((data, source, origin) => {
      if (source !== iframe.current?.contentWindow || origin !== intakeOrigin) return;
      if (data.type === 'platfolio-feedback:ready') {
        sendContext();
        void issue({ params, body: { origin: browser.origin } }).then(result => {
          if (result.ok && frozen.current && source === iframe.current?.contentWindow) {
            sendFeedbackMessage(iframe.current?.contentWindow, intakeOrigin, { type: 'platfolio-feedback:handoff', code: result.value.code });
          }
        });
      }
      if (data.type === 'platfolio-feedback:capture') {
        void snapshot.current?.then(preview => {
          if (frozen.current) sendFeedbackMessage(iframe.current?.contentWindow, intakeOrigin, { type: 'platfolio-feedback:preview', preview });
        });
      }
    });
  }, [browser, intakeOrigin, issue, open, sendContext]);

  const support = project ? { open, frozen, toggle, panelId } : null;
  return <SupportHostContext.Provider value={support}>
    <div className="ui-page"><div className={open ? 'ui-feedback-layout ui-popout' : 'ui-feedback-layout'} data-feedback-open={open || undefined}>
      <div className="ui-feedback-site" ref={site}>
        <SdkProvider value={viewSdk}>{children}</SdkProvider>
      </div>
      {project && browser && mounted && <aside className="ui-feedback-sidebar" aria-label="Feedback" id={panelId} hidden={!open}>
        <div className="ui-feedback-sidebar-tools">
          <strong>Feedback</strong>
          <button ref={closeButton} type="button" onClick={toggle} aria-label="Close feedback">×</button>
        </div>
        <iframe title="Platfolio feedback" ref={iframe} src={supportFrameUrl(project.intakeOrigin, browser.origin)}
          referrerPolicy="no-referrer" sandbox={supportFrameSandbox} />
      </aside>}
    </div></div>
  </SupportHostContext.Provider>;
}
