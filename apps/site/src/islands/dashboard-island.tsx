import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PrivateSetupGate, Workspace, WorkspaceEntry, createShellContext, discoverHubSignIn, isHubSignInCallback, workspacePaths, workspaceReturnPath } from '@platfolio/ui';
import { endpointsForIsland, runtimeConfigFrom, type SitePublicConfig } from '../lib/site-config.ts';
import { browserCapabilities, relayPublicSessionResult } from '../lib/browser-capabilities.ts';
import type { ShellContext } from '@platfolio/ui';

interface DashboardIslandProps {
  readonly config: SitePublicConfig;
  readonly callback?: boolean;
}

export default function DashboardIsland({ config, callback }: DashboardIslandProps) {
  const endpoints = useMemo(() => endpointsForIsland(config, runtimeConfigFrom(globalThis)), [config]);
  const sessionExpired = useRef<() => void>(() => {});
  const shell: ShellContext = useMemo(() => createShellContext(endpoints, {
    ...browserCapabilities(), sessionExpired: () => sessionExpired.current(),
  }), [endpoints]);
  const [pathname, setPathname] = useState(() => globalThis.location.pathname);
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
  sessionExpired.current = () => { void beginSignIn(globalThis.location.pathname); };

  useEffect(() => {
    if (callback || signedIn || globalThis.parent !== globalThis.window) return;
    const params = new URLSearchParams(globalThis.location.search);
    void beginSignIn(pathname, params.get('provider') === 'hub');
  }, [beginSignIn, callback, pathname, signedIn]);

  useEffect(() => {
    const restore = () => setPathname(globalThis.location.pathname);
    globalThis.addEventListener('popstate', restore);
    return () => globalThis.removeEventListener('popstate', restore);
  }, []);

  useEffect(() => {
    if (!callback || exchanged.current) return;
    exchanged.current = true;
    if (relayPublicSessionResult()) return;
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
      setPathname(destination);
      if (status === 'interaction-required') {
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
      setPathname(workspacePaths.home);
      setProblem('Sign-in could not finish.');
    });
  }, [beginSignIn, shell, callback]);

  if (!signedIn) return <WorkspaceEntry problem={problem} />;

  const navigate = (path: string) => {
    if (path === pathname || !workspaceReturnPath(path)) return;
    globalThis.history.pushState(null, '', path);
    setPathname(path);
    globalThis.scrollTo(0, 0);
  };
  const signOut = () => globalThis.location.assign(shell.auth.signOut() ?? '/');
  const workspace = <Workspace pathname={pathname} navigate={navigate} signOut={signOut}
    {...(endpoints.installationRole ? { installationRole: endpoints.installationRole } : {})} />;
  return shell.wrap(endpoints.installationRole === 'private' ? <PrivateSetupGate>{workspace}</PrivateSetupGate> : workspace);
}
