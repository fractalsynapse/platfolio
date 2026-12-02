import { supportBrowser } from '../lib/support-browser.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SupportConnect, supportConnectPath, PrivateSetupGate, Workspace, WorkspaceEntry, createShellContext, discoverHubSignIn, isHubSignInCallback, railwayReturnResult, workspacePaths, workspaceReturnPath } from '@platfolio/ui';
import { SupportBrowserContext } from '@platfolio/ui';
import { endpointsForIsland, runtimeConfigFrom, type SitePublicConfig } from '../lib/site-config.ts';
import { browserCapabilities, relayPublicSessionResult } from '../lib/browser-capabilities.ts';
import { startHubAccountLink, relayHubAccountLink } from '../lib/hub-account-link.ts';
import type { ShellContext } from '@platfolio/ui';

interface DashboardIslandProps {
  readonly config: SitePublicConfig;
  readonly callback?: boolean;
}

function workspaceLocation() {
  const { pathname, search } = globalThis.location;
  return { pathname, search };
}

export default function DashboardIsland({ config, callback }: DashboardIslandProps) {
  const feedback = useMemo(supportBrowser, []);
  const endpoints = useMemo(() => endpointsForIsland(config, runtimeConfigFrom(globalThis)), [config]);
  const sessionExpired = useRef<() => void>(() => {});
  const shell: ShellContext = useMemo(() => createShellContext(endpoints, {
    ...browserCapabilities(), sessionExpired: () => sessionExpired.current(),
  }), [endpoints]);
  const [{ pathname, search }, setLocation] = useState(workspaceLocation);
  const [signedIn, setSignedIn] = useState(() => shell.auth.signedIn());
  const [problem, setProblem] = useState('');
  const exchanged = useRef(false);
  const beginning = useRef(false);

  const beginSignIn = useCallback(async (path: string, withHub = false) => {
    if (beginning.current) return;
    beginning.current = true;
    setSignedIn(false);
    try {
      const hub = withHub ? await discoverHubSignIn(shell.transport) : undefined;
      const target = workspaceReturnPath(path) ?? workspacePaths.home;
      globalThis.location.replace(await shell.auth.begin(target, undefined, hub));
    } catch {
      setProblem('Couldn’t reach sign-in. Check the connection to your identity provider.');
    }
  }, [shell]);
  const railwayResult = endpoints.installationRole === 'private' && workspaceReturnPath(pathname + search)
    ? railwayReturnResult(search) : undefined;
  const returnPath = railwayResult ? pathname + search : pathname;
  sessionExpired.current = () => { void beginSignIn(returnPath); };

  useEffect(() => {
    if (callback || signedIn || globalThis.parent !== globalThis.window) return;
    const params = new URLSearchParams(globalThis.location.search);
    void beginSignIn(returnPath, params.get('provider') === 'hub');
  }, [beginSignIn, callback, returnPath, signedIn]);

  useEffect(() => {
    const restore = () => setLocation(workspaceLocation());
    globalThis.addEventListener('popstate', restore);
    return () => globalThis.removeEventListener('popstate', restore);
  }, []);

  useEffect(() => {
    if (!callback || exchanged.current) return;
    exchanged.current = true;
    if (relayHubAccountLink() || relayPublicSessionResult()) return;
    const params = new URLSearchParams(globalThis.location.search);
    if (params.size === 0) {
      globalThis.location.replace('/');
      return;
    }
    void (async () => {
      const hubCallback = isHubSignInCallback(params);
      const option = hubCallback ? await discoverHubSignIn(shell.transport) : undefined;
      let destination: string = workspacePaths.home;
      const status = await shell.auth.complete(params, path => { destination = path; }, option);
      globalThis.history.replaceState(null, '', destination);
      setLocation(workspaceLocation());
      if (status === 'interaction-required') {
        await beginSignIn(destination);
        return;
      }
      if (status === 'no-handoff' && !hubCallback && params.get('code') &&
          params.get('iss') === endpoints.issuerBaseUrl && !params.has('error')) {
        // An email action can open this callback in a different tab. Discard its code and
        // start a new, tab-local PKCE exchange using the issuer session if it is available.
        await beginSignIn(destination);
        return;
      }
      if (status !== 'signed-in') {
        setProblem('Sign-in could not finish.');
        return;
      }
      if (hubCallback && !(await shell.transport.call('getCurrentPerson', { params: {} }, shell.auth)).ok) {
        shell.auth.signOut();
        await beginSignIn(destination);
        return;
      }
      setSignedIn(true);
    })().catch(() => {
      globalThis.history.replaceState(null, '', workspacePaths.home);
      setLocation(workspaceLocation());
      setProblem('Sign-in could not finish.');
    });
  }, [beginSignIn, shell, callback, endpoints.issuerBaseUrl]);

  if (!signedIn) return <WorkspaceEntry problem={problem} />;
  if (pathname === supportConnectPath) return shell.wrap(<SupportBrowserContext.Provider value={feedback}><SupportConnect /></SupportBrowserContext.Provider>);

  const navigate = (path: string) => {
    if (path === returnPath || !workspaceReturnPath(path)) return;
    globalThis.history.pushState(null, '', path);
    setLocation(workspaceLocation());
    globalThis.scrollTo(0, 0);
  };
  const signOut = () => globalThis.location.assign(shell.auth.signOut() ?? '/');
  const signInLocally = () => {
    shell.auth.signOut();
    void beginSignIn(pathname);
  };
  const workspace = <Workspace pathname={pathname} navigate={navigate} signOut={signOut}
    {...(endpoints.installationRole === 'private' ? { hubAccount: {
      localSession: shell.auth.hasLocalSession(),
      link: () => startHubAccountLink(shell), signInLocally,
    } } : {})}
    {...(railwayResult ? { railwayResult } : {})}
    {...(endpoints.installationRole ? { installationRole: endpoints.installationRole } : {})} />;
  return shell.wrap(<SupportBrowserContext.Provider value={feedback}>
    {endpoints.installationRole === 'private' ? <PrivateSetupGate>{workspace}</PrivateSetupGate> : workspace}
  </SupportBrowserContext.Provider>);
}
