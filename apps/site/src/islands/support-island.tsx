import { supportBrowser } from '../lib/support-browser.ts';
import { useMemo } from 'react';
import { createShellContext, SupportFrame, SupportHubPanel } from '@platfolio/ui';
import { SupportBrowserContext } from '@platfolio/ui';
import { browserCapabilities } from '../lib/browser-capabilities.ts';
import { endpointsForIsland, runtimeConfigFrom, type SitePublicConfig } from '../lib/site-config.ts';

export default function SupportIsland({ config, proposals = false }: { readonly config: SitePublicConfig; readonly proposals?: boolean }) {
  const feedback = useMemo(supportBrowser, []);
  const shell = useMemo(() => createShellContext(endpointsForIsland(config, runtimeConfigFrom(globalThis)), browserCapabilities()), [config]);
  return shell.wrap(<SupportBrowserContext.Provider value={feedback}>
    {proposals ? <SupportHubPanel publicPage /> : <SupportFrame />}
  </SupportBrowserContext.Provider>);
}
