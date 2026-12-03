import * as React from 'react';
import type { SuccessOf } from '@platfolio/api-contract/generated/types';
import { ageLabel, useClock } from '../components/freshness.ts';
import { useCommand, useOperation } from '../sdk/use-operation.ts';
import { OperationState } from './operation-state.tsx';
import { WorkspaceAction } from './workspace-action.tsx';
import { WorkspacePanel } from './workspace-panel.tsx';

export function SpokeCiRegistryKeys({ teamId }: { readonly teamId: string }) {
  const params = React.useMemo(() => ({ teamId }), [teamId]);
  const keys = useOperation('listSpokeCiRegistryKeys', { params, key: 'registry-ci-keys-' + teamId });
  const create = useCommand('createSpokeCiRegistryKey');
  const revoke = useCommand('revokeSpokeCiRegistryKey');
  const [issued, setIssued] = React.useState<SuccessOf<'createSpokeCiRegistryKey'>>();
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState('');
  const clock = useClock();

  async function add(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setPending(true);
    setError('');
    try {
      const result = await create({ params, body: {
        label: String(fields.get('label') ?? '').trim(), repository: String(fields.get('repository') ?? '').trim(),
      } });
      if (!result.ok) { setError(result.error.message); return; }
      setIssued(result.value);
      form.reset();
      keys.reload();
    } finally { setPending(false); }
  }

  async function remove(keyId: string) {
    setPending(true);
    setError('');
    try {
      const result = await revoke({ params: { teamId, keyId } });
      if (!result.ok) { setError(result.error.message); return; }
      if (issued?.id === keyId) setIssued(undefined);
      keys.reload();
    } finally { setPending(false); }
  }

  const registryNeedsSetup = keys.state.status === 'failed' && keys.state.error.status === 409;
  return <WorkspacePanel title="Private CI registry">
    <p>Give your CI a key to push and pull images in one repository on this spoke. Images stay here until you explicitly publish a release.</p>
    <OperationState status={keys.state.status} pending="Checking CI registry keys…"
      failed={registryNeedsSetup ? 'Configure the spoke OCI registry and update the private worker before creating a CI key.'
        : 'Couldn’t read CI keys. Check the private worker and try again.'} retry={keys.reload}>
      {keys.state.status === 'loaded' && <>
        <form className="ui-workspace-form" onSubmit={(event) => void add(event)}>
          <label>Key name<input name="label" maxLength={80} required /></label>
          <label>Image repository name<input name="repository" maxLength={80}
            pattern="[a-z0-9]+(?:(?:-|_)[a-z0-9]+)*" placeholder="my-app" required /></label>
          <WorkspaceAction type="submit" variant="secondary" disabled={pending || Boolean(issued)}>Create CI key</WorkspaceAction>
        </form>
        {issued && <div className="ui-workspace-facts" aria-label="New CI key">
          <p>Save the password in your CI secrets. Platfolio shows it once.</p>
          <p>Image repository <code>{issued.image}</code></p>
          <p>Username <code>{issued.id}</code></p>
          <p>Password <code>{issued.password}</code></p>
          <p><code>{`docker login ${issued.image.split('/')[0]} --username ${issued.id}`}</code></p>
          <p><code>{`docker push ${issued.image}:your-tag`}</code></p>
          <WorkspaceAction variant="secondary" onClick={() => setIssued(undefined)}>Hide password</WorkspaceAction>
        </div>}
        {keys.state.data.length > 0 && <ul className="ui-workspace-list">
          {keys.state.data.map(({ id, label, image }) => <li key={id}>
            <strong>{label}</strong> <code>{image}</code>{' '}
            <WorkspaceAction variant="secondary" disabled={pending} onClick={() => void remove(id)} aria-label={`Revoke CI key ${label}`}>Revoke</WorkspaceAction>
          </li>)}
        </ul>}
        <p className="ui-workspace-meta">{ageLabel(keys.state.freshness, clock().toISOString()).text}</p>
      </>}
    </OperationState>
    {error && <p role="status">{error}</p>}
  </WorkspacePanel>;
}
