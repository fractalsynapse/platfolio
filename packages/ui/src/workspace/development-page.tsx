import * as React from 'react';
import { ageLabel, useClock } from '../components/freshness.ts';
import { useOperation } from '../sdk/use-operation.ts';
import { OperationState } from './operation-state.tsx';
import { workspacePaths } from './routes.ts';
import { WorkspaceField } from './workspace-field.tsx';
import { WorkspaceHeading } from './workspace-heading.tsx';
import { WorkspaceLink } from './workspace-link.tsx';
import { useWorkspaceModel } from './workspace-model.ts';
import { WorkspacePanel } from './workspace-panel.tsx';

import { developmentDay, TeamSubscription } from './development-team-subscription.tsx';

const params = {};
export function DevelopmentPage() {
  const { route, teams } = useWorkspaceModel();
  const { state, reload } = useOperation('getDevelopmentProgram', { params });
  const clock = useClock();
  const owners = teams.data.filter(({ role }) => role === 'owner');
  const returnedTeam = route.kind === 'development' ? route.teamId : undefined;
  const [team, setTeam] = React.useState<string>();
  const selection = team ?? owners.find(({ teamId }) => teamId === returnedTeam)?.teamId ?? '';
  const teamId = selection || (owners.length === 1 ? owners[0]?.teamId : undefined);
  return <>
    <WorkspaceLink href={workspacePaths.marketplace}>Marketplace</WorkspaceLink>
    <WorkspaceHeading title="Platfolio development" />
    <OperationState status={state.status} pending="Loading development plans…" retry={reload}
      failed="Development subscriptions are unavailable.">
      {state.status === 'loaded' && <>
        <WorkspacePanel title="Your priority credits" observation={ageLabel(state.freshness, clock().toISOString()).text}>
          <p>{state.data.personalCredits} personal credit for this cycle. Credits expire on {developmentDay(state.data.cycleEnd)} at 00:00 UTC.</p>
          <p>Team subscriptions fund shared development and add credits the team can allocate to proposals.</p>
          <a href={workspacePaths.contributors}>View contributors</a>
        </WorkspacePanel>
        {owners.length > 1 && <WorkspaceField id="development-team" label="Purchasing team">
          <select id="development-team" value={selection} onChange={(event) => setTeam(event.target.value)}>
            <option value="">Choose a team you own</option>
            {owners.map((owner) => <option key={owner.teamId} value={owner.teamId}>{owner.name}</option>)}
          </select>
        </WorkspaceField>}
        {teamId && <TeamSubscription key={teamId} teamId={teamId} program={state.data} />}
        {!owners.length && <p>Ask your team owner to manage a development subscription.</p>}
      </>}
    </OperationState>
  </>;
}
