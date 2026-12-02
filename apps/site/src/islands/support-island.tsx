import { supportBrowser } from '../lib/support-browser.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createShellContext, SupportFrame, SupportHubPanel } from '@platfolio/ui';
import { SupportBrowserContext } from '@platfolio/ui';
import { browserCapabilities } from '../lib/browser-capabilities.ts';
import { updatePublicHeader } from '../lib/public-session.ts';
import { endpointsForIsland, runtimeConfigFrom, type SitePublicConfig } from '../lib/site-config.ts';

export default function SupportIsland({ config, proposals = false }: { readonly config: SitePublicConfig; readonly proposals?: boolean }) {
  const feedback = useMemo(supportBrowser, []);
  const shell = useMemo(() => createShellContext(endpointsForIsland(config, runtimeConfigFrom(globalThis)), browserCapabilities()), [config]);
  const session = useRef<Promise<boolean> | undefined>(undefined);
  const [canVote, setCanVote] = useState(false);
  useEffect(() => {
    if (!proposals) return;
    const header = document.querySelector<HTMLElement>('[data-session-island]');
    if (!header) return;
    let mounted = true;
    session.current ??= updatePublicHeader(header, config, shell.auth);
    void session.current.then(signedIn => { if (mounted) setCanVote(signedIn); });
    return () => { mounted = false; };
  }, [proposals, config, shell]);
  return shell.wrap(<SupportBrowserContext.Provider value={feedback}>
    {proposals ? <SupportHubPanel publicPage canVote={canVote} /> : <SupportFrame />}
  </SupportBrowserContext.Provider>);
}
