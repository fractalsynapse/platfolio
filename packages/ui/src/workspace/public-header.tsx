import * as React from 'react';
import { BrandLabel } from './brand-label.tsx';

export function PublicHeader({ signIn = false }: { readonly signIn?: boolean }): React.ReactElement {
  return <header className="ui-workspace-header">
    <div className="ui-workspace-header-inner">
      <a className="ui-workspace-wordmark ui-hit-primary" href="/"><BrandLabel /></a>
      {signIn && <>
        <span data-anonymous-session hidden><a className="ui-workspace-secondary ui-hit-primary" href="/sign-in">Sign in</a></span>
        <span data-workspace-session hidden><a className="ui-workspace-secondary ui-hit-primary" href="/dashboard">Workspace</a></span>
        <span data-hub-session hidden><a className="ui-workspace-secondary ui-hit-primary" href="/dashboard?provider=hub">Use a hub account</a></span>
      </>}
    </div>
  </header>;
}
