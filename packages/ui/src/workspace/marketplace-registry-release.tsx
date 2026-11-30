import * as React from 'react';
import { ageLabel, useClock } from '../components/freshness.ts';
import { useCommand, useOperation } from '../sdk/use-operation.ts';
import { OperationState } from './operation-state.tsx';
import { WorkspaceAction } from './workspace-action.tsx';
import { WorkspacePanel } from './workspace-panel.tsx';
import { MarketplaceCopy } from './marketplace-copy.tsx';
import { PrivateRegistryKeys } from './private-registry-keys.tsx';

export function MarketplaceRegistryRelease({ instanceId }: { readonly instanceId: string }) {
  const params = React.useMemo(() => ({ instanceId }), [instanceId]);
  const registry = useOperation('getPrivateRegistryRelease', { params, key: 'registry-release-' + instanceId });
  const sync = useCommand('syncPrivateRegistryRelease');
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState('');
  const clock = useClock();

  async function start() {
    setPending(true);
    setError('');
    try {
      const result = await sync({ params });
      if (result.ok) registry.acceptConfirmed(result.value);
      else setError(result.error.message);
    } finally { setPending(false); }
  }

  const { state } = registry;
  if (state.status === 'pending' || state.status === 'failed' && state.error.status === 404) return null;
  if (state.status === 'loaded' && state.data.state === 'unconfigured') return <MarketplaceCopy instanceId={instanceId} />;
  return <WorkspacePanel title="Private registry">
    <OperationState status={state.status} pending="Checking registry sync…"
      failed="Couldn’t check the registry. Check the spoke worker, then try again." retry={registry.reload}>
      {state.status === 'loaded' && <>
        {state.data.state === 'ready' ? <>
          <p role="status">Release verified in your registry.</p>
          <p>Sign in to your registry with its pull credentials, then pull the pinned images.</p>
          <p><code>docker login {new URL(state.data.registry).host}</code></p>
          <p><code>podman login {new URL(state.data.registry).host}</code></p>
          <ul className="ui-workspace-list ui-workspace-facts">
            {state.data.images.map(({ retained }) => <li key={retained}>
              <p><code>docker pull {retained}</code></p>
              <p><code>podman pull {retained}</code></p>
            </li>)}
          </ul>
          <PrivateRegistryKeys key={instanceId} instanceId={instanceId} />
        </> : state.data.state === 'syncing' ? <p role="status">Syncing and verifying the release…</p> : <>
          {state.data.state === 'failed' && <p role="status">Sync couldn’t finish. Check registry access and available storage, then retry.</p>}
          <WorkspaceAction variant="secondary" disabled={pending} onClick={() => void start()}>
            {pending ? 'Starting sync…' : 'Sync to registry'}
          </WorkspaceAction>
        </>}
        <p className="ui-workspace-meta">{ageLabel(state.freshness, clock().toISOString()).text}</p>
      </>}
    </OperationState>
    {error && <p role="status">{error}</p>}
  </WorkspacePanel>;
}
