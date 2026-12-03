import * as React from 'react';
import type { SuccessOf } from '@platfolio/api-contract/generated/types';
import { ageLabel, useClock } from '../components/freshness.ts';
import { useCommand, useOperation } from '../sdk/use-operation.ts';
import { OperationState } from './operation-state.tsx';
import { WorkspaceAction } from './workspace-action.tsx';
import { WorkspaceField } from './workspace-field.tsx';

export function PrivateRegistryKeys({ instanceId }: { readonly instanceId: string }) {
  const params = React.useMemo(() => ({ instanceId }), [instanceId]);
  const keys = useOperation('listPrivateRegistryKeys', { params, key: 'registry-keys-' + instanceId });
  const create = useCommand('createPrivateRegistryKey');
  const revoke = useCommand('revokePrivateRegistryKey');
  const [issued, setIssued] = React.useState<SuccessOf<'createPrivateRegistryKey'>>();
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState('');
  const labelId = React.useId();
  const clock = useClock();

  async function add(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const label = String(new FormData(form).get('label') ?? '').trim();
    if (!label) return;
    setPending(true);
    setError('');
    try {
      const result = await create({ params, body: { label } });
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
      const result = await revoke({ params: { instanceId, keyId } });
      if (!result.ok) { setError(result.error.message); return; }
      if (issued?.id === keyId) setIssued(undefined);
      keys.reload();
    } finally { setPending(false); }
  }

  if (keys.state.status === 'failed' && keys.state.error.status === 409) return null;
  return <section aria-label="Registry pull keys">
    <h3>Registry pull keys</h3>
    <OperationState status={keys.state.status} pending="Checking registry keys…"
      failed="Couldn’t read pull keys. Check the spoke worker, then try again." retry={keys.reload}>
      {keys.state.status === 'loaded' && <>
        <form className="ui-workspace-form" onSubmit={(event) => void add(event)}>
          <WorkspaceField id={labelId} label="Key name">
            <input id={labelId} name="label" maxLength={80} required />
          </WorkspaceField>
          <WorkspaceAction type="submit" variant="secondary" disabled={pending || Boolean(issued)}>Create pull key</WorkspaceAction>
        </form>
        {issued && <div className="ui-workspace-facts" aria-label="New pull key">
          <p>Save this password now. Use the username and password when the registry prompts you to sign in.</p>
          <p>Username <code>{issued.id}</code></p>
          <p>Password <code>{issued.password}</code></p>
          <WorkspaceAction variant="secondary" onClick={() => setIssued(undefined)}>Hide password</WorkspaceAction>
        </div>}
        {keys.state.data.length > 0 && <ul className="ui-workspace-list">
          {keys.state.data.map(({ id, label }) => <li key={id}>
            <strong>{label}</strong>{' '}
            <WorkspaceAction variant="secondary" disabled={pending} onClick={() => void remove(id)} aria-label={`Revoke pull key ${label}`}>Revoke</WorkspaceAction>
          </li>)}
        </ul>}
        <p className="ui-workspace-meta">{ageLabel(keys.state.freshness, clock().toISOString()).text}</p>
      </>}
    </OperationState>
    {error && <p role="status">{error}</p>}
  </section>;
}
