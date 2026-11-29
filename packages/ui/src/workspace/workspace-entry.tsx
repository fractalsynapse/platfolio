import * as React from 'react';
import { PublicHeader } from './public-header.tsx';
interface WorkspaceEntryProps {
  readonly problem: string;
}

export function WorkspaceEntry({ problem }: WorkspaceEntryProps): React.ReactElement {
  return <>
    <PublicHeader />
    <main className="ui-workspace-panel ui-auth-card">
      <h1>Opening your workspace</h1>
      {problem ? <p role="alert">{problem} <a href="/dashboard">Try again</a></p>
        : <p role="status">Checking your session…</p>}
    </main>
  </>;
}
