import { FeedbackToggle } from '../support/feedback-toggle.tsx';
import { SupportHostContext } from '../support/support-host-state.ts';
import { WorkspaceAction } from './workspace-action.tsx';
import * as React from 'react';
import type { TeamWithRole } from '@platfolio/api-contract/generated/types';
import { BrandLabel } from './brand-label.tsx';
import { teamSectionLinks, workspacePaths } from './routes.ts';
import { WorkspaceLink } from './workspace-link.tsx';
import { templatePaths } from './template-presentation.ts';
import { WorkspaceAvatar } from './workspace-avatar.tsx';
import { WorkspaceMenu } from './workspace-menu.tsx';

interface WorkspaceHeaderProps {
  readonly teams: readonly TeamWithRole[];
  readonly team?: string | undefined;
  readonly invitationCount?: number | undefined;
  readonly displayName?: string | undefined;
  readonly avatarUrl?: string | undefined;
  readonly signOut: () => void;
  readonly hub?: boolean;
}

export function WorkspaceHeader({ teams, team, invitationCount, displayName, avatarUrl, signOut, hub = false }: WorkspaceHeaderProps): React.ReactElement {
  const support = React.useContext(SupportHostContext);
  const active = teams.find(({ name }) => name === team) ?? teams[0];
  return <header className="ui-workspace-header">
    <div className="ui-workspace-header-inner">
    <div className="ui-workspace-brand">
      <WorkspaceMenu kind="navigation" label="Platfolio navigation" trigger={<span className="ui-workspace-nav-icon" aria-hidden="true" />}>
        <a className="ui-workspace-item ui-hit-primary" href="/">Home</a>
        <a className="ui-workspace-item ui-hit-primary" href={templatePaths.catalog}>Templates</a>
        {hub && <WorkspaceLink className="ui-workspace-item ui-hit-primary" href={workspacePaths.marketplace}>Marketplace</WorkspaceLink>}
        {hub && support && <a className="ui-workspace-item ui-hit-primary" href="/proposals">Feedback proposals</a>}
        {active && <div className="ui-workspace-menu-section">
          {teamSectionLinks(active, undefined, true, hub).map(({ href, label }) =>
            <WorkspaceLink key={href} className="ui-workspace-item ui-hit-primary" href={href}>{label}</WorkspaceLink>)}
        </div>}
      </WorkspaceMenu>
      <BrandLabel />
    </div>
    <nav aria-label="Workspace" className="ui-workspace-tools">
      <WorkspaceMenu kind="selector" align="end" label={active ? `Switch team, current team ${active.name}` : 'Switch team'} trigger={<><span className="ui-workspace-team-label">{active?.name ?? 'Choose team'}</span><span aria-hidden="true">▾</span></>}>
        {teams.length ? teams.map((item) => <WorkspaceLink key={item.teamId} href={workspacePaths.team(item.name)}
          className="ui-workspace-item ui-hit-primary" aria-current={active?.name === item.name ? 'true' : undefined}>{item.name}</WorkspaceLink>)
          : <span className="ui-workspace-item">No teams available</span>}
      </WorkspaceMenu>
      <WorkspaceMenu kind="avatar" align="end" hover label="Account menu" trigger={<WorkspaceAvatar name={displayName} imageUrl={avatarUrl} />}>
        <WorkspaceLink className="ui-workspace-item ui-hit-primary" href={workspacePaths.account}>Account</WorkspaceLink>
        {!hub && <WorkspaceLink className="ui-workspace-item ui-hit-primary" href={workspacePaths.notifications}>Notifications</WorkspaceLink>}
        <WorkspaceLink className="ui-workspace-item ui-hit-primary" href={workspacePaths.home}>Your teams</WorkspaceLink>
        <WorkspaceLink className="ui-workspace-item ui-hit-primary" href={workspacePaths.invitations}>
          Invitations{invitationCount ? ` (${invitationCount})` : ''}
        </WorkspaceLink>
        <WorkspaceAction variant="menu" type="button" onClick={signOut}>Log out</WorkspaceAction>
      </WorkspaceMenu>
      <FeedbackToggle />
    </nav>
    </div>
  </header>;
}
