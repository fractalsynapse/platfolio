import * as React from 'react';
import type { SuccessOf } from '@platfolio/api-contract/generated/types';
import { ageLabel, useClock } from '../components/freshness.ts';
import { useCommand, useOperation } from '../sdk/use-operation.ts';
import { OperationState } from './operation-state.tsx';
import { WorkspaceAction } from './workspace-action.tsx';
import { WorkspacePanel } from './workspace-panel.tsx';

const time = (iso: string) => new Date(iso).toLocaleString();

export function StagingRecoveryCheckpoints({ instanceId }: { readonly instanceId: string }) {
  const params = React.useMemo(() => ({ instanceId }), [instanceId]);
  const [open, setOpen] = React.useState(false);
  const [backupId, select] = React.useState('');
  const [writeCutoff, setCutoff] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [feedback, setFeedback] = React.useState('');
  const inventory = useOperation('readStagingRecoveryCheckpoints', { params, key: 'staging-recovery-' + instanceId, enabled: open && !pending });
  const journal = useOperation('readStagingMarketplaceRelease', { params, key: 'staging-recovery-journal-' + instanceId, enabled: open && !pending });
  const record = useCommand('recordStagingRecoveryCheckpoint');
  const prepare = useCommand('restoreMarketplaceRelease');
  const restore = useCommand('applyMarketplaceRecoveryRestore');
  const clock = useClock();
  const state = inventory.state;
  const current = state.status === 'loaded' ? state.data : undefined;
  const observation = state.status === 'loaded' ? ageLabel(state.freshness, clock().toISOString()) : undefined;
  const cutoff = Date.parse(writeCutoff);
  const backups = current?.backups.filter(({ createdAt, expiresAt, id }) =>
    Date.parse(createdAt) >= Math.max(Date.parse(current.pin.verifiedAt), cutoff || 0) &&
    (!expiresAt || Date.parse(expiresAt) > clock().getTime()) && !current.checkpoints.some(({ backup }) => backup.id === id));
  const backup = backups?.find(({ id }) => id === backupId);
  const recovery = journal.state.status === 'loaded' ? journal.state.data.recovery : undefined;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!current || !backup || !Number.isFinite(cutoff) || pending) return;
    setPending(true);
    setFeedback('');
    try {
      const result = await record({ params, body: { backupId: backup.id, expectedPin: current.pin, writeCutoff: new Date(cutoff).toISOString() } });
      if (result.ok) {
        setFeedback('Checkpoint recorded. A restore rehearsal is required.');
        select('');
      } else setFeedback(result.error.message);
    } finally { setPending(false); }
  }

  async function prepareRestore(checkpoint: SuccessOf<'recordStagingRecoveryCheckpoint'>) {
    if (!current || pending) return;
    setPending(true);
    setFeedback('');
    try {
      const result = await prepare({ params, body: {
        environment: 'staging', checkpointId: checkpoint.id, expectedRelease: current.pin.release,
        release: checkpoint.pin.release, idempotencyKey: globalThis.crypto.randomUUID(),
      } });
      if (!result.ok) setFeedback(result.error.message);
    } finally { setPending(false); }
  }

  async function finishRestore(operationId: string) {
    if (pending) return;
    setPending(true);
    setFeedback('');
    try {
      const result = await restore({ params: { instanceId, operationId } });
      setFeedback(result.ok ? 'The restored application data and image were verified.' : result.error.message);
    } finally { setPending(false); }
  }

  if (state.status === 'failed' && state.error.status === 404) return null;
  return <WorkspacePanel title="Recovery checkpoints" observation={observation?.text} stale={observation?.mayBeStale}>
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Staging backups</summary>
      {open && recovery?.state === 'recorded' && <>
        <p>Restore release {recovery.release.version} from checkpoint <code>{recovery.checkpointId}</code>.</p>
        <p>In Railway, stop the staging app deployments. Restore the checkpoint’s backup to the staging database and apply the staged volume change.</p>
        <WorkspaceAction variant="primary" disabled={pending} onClick={() => void finishRestore(recovery.id)}>
          {pending ? 'Verifying recovery…' : 'Verify volume and deploy saved image'}
        </WorkspaceAction>
      </>}
      {open && recovery?.state === 'verified' && <p>Recovery of release {recovery.release.version} verified.</p>}
      {open && <OperationState status={state.status} pending="Checking the staging volume and registry…"
        failed={state.status === 'failed' ? state.error.message : 'Couldn’t check staging backups.'} retry={inventory.reload}>
        {current && <>
          <p>Release <strong>{current.pin.release.version}</strong> · Postgres <strong>{current.target.database}</strong> · <code>{current.target.mountPath}</code></p>
          <p>Pause writes and take a backup of this database in Railway. Record when writes stopped and select that backup.</p>
          <form className="ui-workspace-form" onSubmit={(event) => void save(event)}>
            <label>When writes stopped (local time)
              <input type="datetime-local" required step={1} value={writeCutoff} onChange={(event) => setCutoff(event.currentTarget.value)} />
            </label>
            <label>Railway backup
              <select required value={backupId} onChange={(event) => select(event.currentTarget.value)}>
                <option value="">Choose a backup</option>
                {backups?.map(({ id, createdAt }) => <option key={id} value={id}>{time(createdAt)} · {id}</option>)}
              </select>
            </label>
            {!backups?.length && <p>No available backups for this release and cutoff.</p>}
            <WorkspaceAction type="submit" variant="primary" disabled={pending || !backup || !Number.isFinite(cutoff)}>
              {pending ? 'Verifying the retained image…' : 'Record checkpoint'}
            </WorkspaceAction>
          </form>
          {current.checkpoints.length > 0 && <ul className="ui-workspace-list">
            {current.checkpoints.map((checkpoint) => <li key={checkpoint.id}>
              <strong>Release {checkpoint.pin.release.version}</strong> · Backup {time(checkpoint.backup.createdAt)}
              <p>Writes stopped {time(checkpoint.writeCutoff)}.</p>
              <small>Checkpoint <code>{checkpoint.id}</code></small>
              <p>Railway backup <code>{checkpoint.backup.id}</code></p>
              {checkpoint.data && recovery?.state !== 'recorded' && <WorkspaceAction disabled={pending}
                onClick={() => void prepareRestore(checkpoint)}>Prepare restore of {checkpoint.pin.release.version}</WorkspaceAction>}
            </li>)}
          </ul>}
        </>}
      </OperationState>}
    </details>
    {feedback && <p role="status">{feedback}</p>}
  </WorkspacePanel>;
}
