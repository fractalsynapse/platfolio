import { useMemo } from 'react';
import { createShellContext, DevelopmentContributors } from '@platfolio/ui';
import { browserCapabilities } from '../lib/browser-capabilities.ts';
import { endpointsForIsland, runtimeConfigFrom, type SitePublicConfig } from '../lib/site-config.ts';

export default function DevelopmentContributorsIsland({ config }: { readonly config: SitePublicConfig }) {
  const shell = useMemo(() => createShellContext(endpointsForIsland(config, runtimeConfigFrom(globalThis)), browserCapabilities()), [config]);
  return shell.wrap(<DevelopmentContributors />);
}
