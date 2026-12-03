import * as React from 'react';
import { ageLabel, useClock } from '../components/freshness.ts';
import { useOperation } from '../sdk/use-operation.ts';
import { MarketplaceOffers } from './marketplace-offers.tsx';
import { OperationState } from './operation-state.tsx';
import { workspacePaths } from './routes.ts';
import { WorkspaceHeading } from './workspace-heading.tsx';
import { WorkspaceLink } from './workspace-link.tsx';
import { useWorkspaceModel } from './workspace-model.ts';
import { WorkspacePanel } from './workspace-panel.tsx';

const params = {};
const labels = { 'starter-template': 'Starter template', 'shared-service': 'Shared service', 'hosted-application': 'Hosted application' } as const;

export function MarketplacePage() {
  const { route } = useWorkspaceModel();
  const catalog = useOperation('listMarketplacePlatforms', { params });
  const development = useOperation('getDevelopmentProgram', { params });
  const clock = useClock();
  const { state } = catalog;
  const platformId = route.kind === 'marketplace' ? route.platformId : undefined;
  const listing = state.status === 'loaded' && platformId ? state.data.find(({ id }) => id === platformId) : undefined;
  return <React.Fragment>
    {platformId && <WorkspaceLink href={workspacePaths.marketplace}>Marketplace</WorkspaceLink>}
    <WorkspaceHeading title={listing?.title ?? 'Marketplace'} />
    {!platformId && development.state.status === 'loaded' &&
      <WorkspaceLink href={workspacePaths.development}>Platfolio development and priority credits</WorkspaceLink>}
    <OperationState status={state.status} pending="Loading platforms…" retry={catalog.reload}
      failed="Couldn’t load the marketplace. Try again.">
      {state.status === 'loaded' && <>
        {platformId ? listing ? <MarketplaceOffers key={listing.id} platform={listing} /> : <p>This platform is unavailable.</p>
          : <WorkspacePanel title="Platforms" observation={ageLabel(state.freshness, clock().toISOString()).text}>
            <ul className="ui-workspace-list">
              {state.data.map((platform) => <li key={platform.id}>
                <WorkspaceLink href={workspacePaths.marketplacePlatform(platform.id)}>{platform.title}</WorkspaceLink>
                <p>{labels[platform.variant]} · {platform.latestRelease.version}</p>
              </li>)}
            </ul>
          </WorkspacePanel>}
      </>}
    </OperationState>
  </React.Fragment>;
}
