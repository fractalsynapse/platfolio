import * as React from 'react';
import { ageLabel, useClock } from '../components/freshness.ts';
import { useCommand, useOperation } from '../sdk/use-operation.ts';
import { OperationState } from './operation-state.tsx';
import { WorkspaceAction } from './workspace-action.tsx';
import { WorkspacePanel } from './workspace-panel.tsx';

export function MarketplaceCopy({ instanceId }: { readonly instanceId: string }) {
  const params = React.useMemo(() => ({ instanceId }), [instanceId]);
  const copy = useOperation('getPrivateMarketplaceCopy', { params, key: 'marketplace-copy-' + instanceId });
  const save = useCommand('keepPrivateMarketplaceCopy');
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState('');
  const clock = useClock();

  async function start() {
    setPending(true);
    setError('');
    try {
      const result = await save({ params });
      if (result.ok) copy.acceptConfirmed(result.value);
      else setError(result.error.message);
    } finally { setPending(false); }
  }

  if (copy.state.status === 'failed' && copy.state.error.status === 404) return null;
  if (copy.state.status === 'pending') return null;
  return <WorkspacePanel title="Private release copy">
    <OperationState status={copy.state.status} pending="Checking the private copy…"
      failed="Couldn’t check the copy. Try again when this workspace’s worker is ready." retry={copy.reload}>
      {copy.state.status === 'loaded' && <>
        <p>Save this release’s container images, installation recipe, and receipt in your workspace’s storage. App data is backed up separately.</p>
        {copy.state.data.state === 'saved'
          ? <p role="status">Release copy verified and saved.</p>
          : copy.state.data.state === 'copying'
            ? <p role="status">Saving and verifying the release files…</p>
            : <>
              {copy.state.data.state === 'failed' && <p role="status">The copy couldn’t finish. Check available storage and the marketplace connection, then retry.</p>}
              <WorkspaceAction variant="secondary" disabled={pending} onClick={() => void start()}>
                {pending ? 'Starting copy…' : 'Keep a private copy'}
              </WorkspaceAction>
            </>}
        <p className="ui-workspace-meta">{ageLabel(copy.state.freshness, clock().toISOString()).text}</p>
      </>}
    </OperationState>
    {error && <p role="status">{error}</p>}
  </WorkspacePanel>;
}
