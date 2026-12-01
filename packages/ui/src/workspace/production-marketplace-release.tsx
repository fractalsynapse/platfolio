import * as React from 'react';
import { ageLabel, useClock } from '../components/freshness.ts';
import { useCommand, useOperation } from '../sdk/use-operation.ts';
import { OperationState } from './operation-state.tsx';
import { WorkspaceAction } from './workspace-action.tsx';
import { WorkspacePanel } from './workspace-panel.tsx';

export function ProductionMarketplaceRelease({ instanceId, canManage }: { readonly instanceId: string; readonly canManage: boolean }) {
  const params = React.useMemo(() => ({ instanceId }), [instanceId]);
  const journal = useOperation('readStagingMarketplaceRelease', { params, key: 'staging-marketplace-release-' + instanceId });
  const promote = useCommand('promoteMarketplaceRelease');
  const apply = useCommand('applyProductionMarketplaceRelease');
  const cancel = useCommand('cancelMarketplacePromotion');
  const clock = useClock();
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState('');
  const data = journal.state.status === 'loaded' ? journal.state.data : undefined;
  const production = data?.production;
  const active = production?.active?.release ?? data?.installed;
  const operation = production?.operation;
  const queued = operation?.state === 'recorded' && !operation.cancelledAt;
  const staged = data?.operation;
  const candidate = staged?.state === 'verified' && staged.action === 'stage' &&
    staged.evidence && staged.release.descriptorDigest === data?.active?.release.descriptorDigest &&
    staged.release.descriptorDigest !== active?.descriptorDigest ? staged : undefined;

  async function prepare() {
    if (!active || !candidate || pending) return;
    setPending(true);
    setError('');
    try {
      const result = await promote({ params, body: { stagingOperationId: candidate.id,
        expectedRelease: active, idempotencyKey: globalThis.crypto.randomUUID() } });
      if (!result.ok) setError(result.error.message);
    } finally { journal.reload(); setPending(false); }
  }

  async function run(operationId: string, command: typeof apply | typeof cancel) {
    setPending(true);
    setError('');
    try {
      const result = await command({ params: { instanceId, operationId } });
      if (!result.ok) setError(result.error.message);
    } finally { journal.reload(); setPending(false); }
  }

  if (journal.state.status === 'failed' && journal.state.error.status === 404 || data && !production) return null;
  const observation = journal.state.status === 'loaded' ? ageLabel(journal.state.freshness, clock().toISOString()) : undefined;
  return <WorkspacePanel title="Production releases" observation={observation?.text} stale={observation?.mayBeStale}>
    <OperationState status={journal.state.status} pending="Checking the production release…" failed="Couldn’t read the production release." retry={journal.reload}>
      {active && <p>{production?.active ? 'Last verified production release' : 'Installed release'} <strong>{active.version}</strong></p>}
      {production?.active && <ul className="ui-workspace-list">
        {production.active.services.map(({ name, digest, deploymentId }) => <li key={name}>
          {name} <code>{digest}</code> · Deployment <code>{deploymentId}</code>
        </li>)}
      </ul>}
      {operation && <p role="status">Promotion to {operation.release.version} · {queued ? 'Awaiting deployment verification' :
        operation.cancelledAt ? 'Cancelled' : 'Verified'}</p>}
      {queued && operation && canManage && <>
        <WorkspaceAction variant="primary" disabled={pending} onClick={() => void run(operation.id, apply)}>
          {pending ? 'Checking production deployment…' : `Deploy ${operation.release.version} to production`}
        </WorkspaceAction>
        <WorkspaceAction disabled={pending} onClick={() => void run(operation.id, cancel)}>Cancel promotion</WorkspaceAction>
      </>}
      {!queued && candidate && <>
        <p>Staging verified release <strong>{candidate.release.version}</strong>. Promotion uses these same images.</p>
        <ul className="ui-workspace-list">
          {candidate.evidence?.services.map(({ name, digest }) => <li key={name}>{name} <code>{digest}</code></li>)}
        </ul>
        {canManage && <WorkspaceAction variant="primary" disabled={pending} onClick={() => void prepare()}>
          {pending ? 'Preparing promotion…' : `Prepare promotion to ${candidate.release.version}`}
        </WorkspaceAction>}
      </>}
      {!queued && !candidate && <p>Verify a new release in Staging Deployments to prepare a promotion.</p>}
    </OperationState>
    {error && <p role="alert">{error}</p>}
  </WorkspacePanel>;
}
