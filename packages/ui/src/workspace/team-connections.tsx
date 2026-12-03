import { SupportHubPanel } from '../support/support-hub-panel.tsx';
import { SupportSpokePanel } from '../support/support-spoke-panel.tsx';
import { WorkspaceAction } from './workspace-action.tsx';
import { Stack } from '../layout/index.ts';
import * as React from 'react';
import { ageLabel, useClock } from '../components/freshness.ts';
import { StarterLaunchSetup } from '../components/starter-launch-setup.tsx';
import { useOperation } from '../sdk/use-operation.ts';
import { GitHubMarketplace } from './github-marketplace.tsx';
import { HubMarketplaceInstallations } from './hub-marketplace-installations.tsx';
import { HubInstallationLaunch } from './hub-installation-launch.tsx';
import { MarketplaceConnection } from './marketplace-connection.tsx';
import { MarketplaceSellerPanel } from './marketplace-seller-panel.tsx';
import { HubSignInSettings } from './hub-sign-in-settings.tsx';
import { SpokeCiRegistryKeys } from './spoke-ci-registry-keys.tsx';
import { WorkspaceLink } from './workspace-link.tsx';
import { workspacePaths } from './routes.ts';

export function TeamConnections({ teamId, teamName, owner, hub }: {
  readonly teamId: string; readonly teamName: string; readonly owner: boolean; readonly hub: boolean;
}) {
  const params = React.useMemo(() => ({ teamId }), [teamId]);
  const setup = useOperation('getStarterLaunchSetup', { params, key: `starter-setup-${teamId}`, enabled: !hub });
  const clock = useClock();
  if (hub || (setup.state.status === 'failed' && setup.state.error.status === 404)) return <section aria-label="Private installations and marketplace connections">
    <Stack>
      {hub ? <SupportHubPanel /> : owner && <SupportSpokePanel teamId={teamId} />}
      {hub && owner && <MarketplaceSellerPanel teamId={teamId} />}
      <HubInstallationLaunch key={`offer-${teamId}`} teamId={teamId} />
      <HubMarketplaceInstallations key={teamId} teamId={teamId} />
      {owner && <GitHubMarketplace key={`github-${teamId}`} teamId={teamId} />}
    </Stack>
  </section>;
  return <section aria-label="Private installation connections"><Stack>
    {owner && <SupportSpokePanel teamId={teamId} />}
    {setup.state.status === 'pending' && <p role="status">Checking installation connections…</p>}
    {setup.state.status === 'failed' && <p role="status">Couldn’t check the installation connection.{' '}
        <WorkspaceAction type="button" onClick={setup.reload}>Try again</WorkspaceAction>
      </p>}
    {setup.state.status === 'loaded' && <>
      <h2>Set up Platfolio</h2>
      <p>Set up secret storage, connect Railway, then connect to the marketplace to install templates.</p>
      <p className="ui-workspace-meta">{ageLabel(setup.state.freshness, clock().toISOString()).text}</p>
      <div className="ui-setup-steps" aria-label="Installation setup">
        <StarterLaunchSetup teamId={teamId} setup={setup.state.data} refresh={setup.reload} />
        <MarketplaceConnection key={teamId} teamId={teamId} />
        {owner && <HubSignInSettings teamId={teamId} />}
      </div>
      {owner && <SpokeCiRegistryKeys teamId={teamId} />}
      <p><WorkspaceLink href={workspacePaths.launchForTeam(teamName)}>Set up Starter Web</WorkspaceLink></p>
    </>}
  </Stack></section>;
}
