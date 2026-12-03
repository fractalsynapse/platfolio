import * as React from 'react';
import { SupportHostContext } from '../support/support-host-state.ts';
import { ageLabel, useClock } from '../components/freshness.ts';
import { renderScreen } from '../screens/screen.ts';
import { useOperation } from '../sdk/use-operation.ts';
import { WorkspaceNavigationContext } from './navigation.ts';
import { OperationState } from './operation-state.tsx';
import { isPrivateWorkspaceRoute, matchWorkspaceRoute, workspacePaths } from './routes.ts';
import { WorkspaceHeader } from './workspace-header.tsx';
import { WorkspaceModelContext } from './workspace-model.ts';
import { workspacePageId, workspacePages } from './workspace-pages.ts';

const params = {};
const empty = [] as const;

export function WorkspaceContent() {
  const feedback = React.useContext(SupportHostContext);
  const navigation = React.useContext(WorkspaceNavigationContext);
  const hub = navigation?.installationRole === 'hub';
  const route = matchWorkspaceRoute(navigation?.pathname ?? workspacePaths.home);
  const { state, reload } = useOperation('listTeams', { params });
  const invitations = useOperation('listMyInvitations', { params });
  const profile = useOperation('getAccountProfile', { params });
  const clock = useClock();
  const teams = state.status === 'loaded' ? state.data : empty;
  const team = route.kind === 'order' ? teams.find((item) => item.teamId === route.teamId)
    : 'team' in route ? teams.find((item) => item.name === route.team) : undefined;
  const page = workspacePages[workspacePageId(route)];
  const allowed = route.kind === 'launch'
    ? teams.some(({ role }) => role === 'owner')
    : route.kind === 'order' ? hub && team?.role === 'owner'
    : route.kind === 'marketplace' || route.kind === 'development' ? hub
    : (!('team' in route) || team !== undefined) && (!page.owner || team?.role === 'owner');
  const document = allowed && !(hub && isPrivateWorkspaceRoute(route)) ? page.screen : workspacePages['workspace.unavailable'].screen;

  return <>
    <WorkspaceHeader hub={hub} teams={teams} team={team?.name} invitationCount={invitations.state.status === 'loaded' ? invitations.state.data.length : undefined}
      displayName={profile.state.status === 'loaded' ? profile.state.data.displayName : undefined}
      avatarUrl={profile.state.status === 'loaded' ? profile.state.data.avatarUrl : undefined} signOut={() => navigation?.signOut()} />
    <main id="workspace-content" className="ui-workspace-main" inert={feedback?.open} tabIndex={-1}>
      <OperationState status={state.status} pending="Loading your workspace…" retry={reload}
        failed={<><h1>Couldn’t open your workspace</h1>{state.status === 'failed' && <p>{ageLabel(state.freshness, clock().toISOString()).text}</p>}</>} />
      {state.status === 'loaded' && <WorkspaceModelContext.Provider value={{ route, teams: state, team, reloadTeams: reload, invitations, profile, hub }}>
        {renderScreen(document, () => ({}))}
      </WorkspaceModelContext.Provider>}
    </main>
  </>;
}
