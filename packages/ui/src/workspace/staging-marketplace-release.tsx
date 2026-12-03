import * as React from 'react';
import type { RequestBodyOf } from '@platfolio/api-contract/generated/types';
import { ageLabel, useClock } from '../components/freshness.ts';
import { useCommand, useOperation } from '../sdk/use-operation.ts';
import { OperationState } from './operation-state.tsx';
import { WorkspaceAction } from './workspace-action.tsx';
import { WorkspacePanel } from './workspace-panel.tsx';

type Release = RequestBodyOf<'stageMarketplaceRelease'>['release'];

export function StagingMarketplaceRelease({ instanceId, canManage }: { readonly instanceId: string; readonly canManage: boolean }) {
  const params = React.useMemo(() => ({ instanceId }), [instanceId]);
  const journal = useOperation('readStagingMarketplaceRelease', { params, key: 'staging-marketplace-release-' + instanceId });
  const current = journal.state.status === 'loaded' ? journal.state.data : undefined;
  const platformId = current?.installed.platformId ?? '';
  const platform = React.useMemo(() => ({ platformId }), [platformId]);
  const releases = useOperation('listMarketplacePlatformReleases', { params: platform,
    key: 'marketplace-releases-' + platformId, enabled: Boolean(platformId) && canManage });
  const stage = useCommand('stageMarketplaceRelease');
  const rollback = useCommand('rollbackStagingMarketplaceRelease');
  const apply = useCommand('applyStagingMarketplaceRelease');
  const [selected, select] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState('');
  const clock = useClock();
  const active = current?.active?.release ?? current?.installed;
  const operation = current?.operation;
  const queued = operation?.state === 'recorded' && !operation.cancelledAt;
  const rollbackTarget = current?.rollback;
  const options = releases.state.status === 'loaded' ? releases.state.data.filter((release) =>
    release.version !== active?.version && release.installer === 'compose-bundle@1') : [];
  const choice = options.find(({ descriptorDigest }) => descriptorDigest === selected);

  async function record(command: typeof stage | typeof rollback, release: Release) {
    if (!active || pending || queued) return;
    setPending(true);
    setError('');
    try {
      const result = await command({ params, body: { release, expectedRelease: active, idempotencyKey: globalThis.crypto.randomUUID() } });
      if (!result.ok) setError(result.error.message);
      else select('');
    } finally { journal.reload(); setPending(false); }
  }

  async function applyRelease(operationId: string) {
    setPending(true);
    setError('');
    try {
      const result = await apply({ params: { instanceId, operationId } });
      if (!result.ok) setError(result.error.message);
    } finally { journal.reload(); setPending(false); }
  }

  if (journal.state.status === 'failed' && journal.state.error.status === 404) return null;
  const observation = journal.state.status === 'loaded' ? ageLabel(journal.state.freshness, clock().toISOString()) : undefined;
  return <WorkspacePanel title="Staging releases" observation={observation?.text} stale={observation?.mayBeStale}>
    <OperationState status={journal.state.status} pending="Checking the staging release…" failed="Couldn’t read the staging release." retry={journal.reload}>
      {active && <>
        <p>{current?.active ? 'Verified staging release' : 'Installed release'} <strong>{active.version}</strong></p>
        {current?.active && <ul className="ui-workspace-list">
          {current.active.services.map(({ name, digest, deploymentId }) => <li key={name}>
            {name} <code>{digest}</code> · Deployment <code>{deploymentId}</code>
          </li>)}
        </ul>}
        {operation && <p role="status">{operation.action === 'restore' ? 'Rollback' : 'Upgrade'} to {operation.release.version} · {queued ? 'Ready to apply' : 'Verified'}</p>}
        {canManage && queued && operation &&
          <WorkspaceAction variant="primary" disabled={pending} onClick={() => void applyRelease(operation.id)}>
            {pending ? 'Applying in staging…' : `Apply ${operation.release.version} in staging`}
          </WorkspaceAction>}
        {canManage && !queued && <>
          <OperationState status={releases.state.status} pending="Loading available releases…" failed="Couldn’t read available releases." retry={releases.reload}>
            {options.length > 0 && <form className="ui-workspace-form" onSubmit={(event) => {
              event.preventDefault();
              if (choice) void record(stage, { platformId, version: choice.version, descriptorDigest: choice.descriptorDigest });
            }}>
              <label>Available release<select required value={selected} onChange={(event) => select(event.currentTarget.value)}>
                <option value="">Choose a release</option>
                {options.map(({ version, descriptorDigest }) => <option value={descriptorDigest} key={descriptorDigest}>{version}</option>)}
              </select></label>
              <WorkspaceAction type="submit" disabled={pending || !choice} variant="primary">Stage release</WorkspaceAction>
            </form>}
          </OperationState>
          {rollbackTarget && <WorkspaceAction disabled={pending} onClick={() => void record(rollback, rollbackTarget)}>
            Prepare rollback to {rollbackTarget.version}
          </WorkspaceAction>}
        </>}
      </>}
    </OperationState>
    {error && <p role="status">{error}</p>}
  </WorkspacePanel>;
}
