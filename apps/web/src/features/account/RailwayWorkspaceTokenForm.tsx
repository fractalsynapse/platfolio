import { useRef, useState, type SubmitEvent } from 'react';
import { encryptRailwayWorkspaceToken } from '@platfolio/workspaces/recovery-crypto';

type Props = {
  workerKey: string; teamId: string; workspaceId: string | undefined; requestKey: string;
  replace: boolean; returnTo?: string | undefined;
};

export function RailwayWorkspaceTokenForm({ workerKey, teamId, workspaceId, requestKey, replace, returnTo }: Props) {
  const token = useRef<HTMLInputElement>(null);
  const envelope = useRef<HTMLInputElement>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (working || !token.current || !envelope.current) return;
    const form = event.currentTarget;
    setWorking(true);
    setError('');
    try {
      const input = form.elements.namedItem('workspaceId');
      if (!(input instanceof HTMLInputElement)) throw new Error('The Railway workspace field is unavailable.');
      input.value = input.value.trim();
      if (!/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/.test(input.value)) {
        setError('Enter the Railway workspace ID from your workspace settings.');
        setWorking(false);
        return;
      }
      envelope.current.value = await encryptRailwayWorkspaceToken(workerKey, {
        teamId, workspaceId: input.value, requestKey,
      }, token.current.value.trim());
      token.current.value = '';
      form.submit();
    } catch {
      setError('Refresh the Railway connection to get the current workspace key, then try again.');
      setWorking(false);
    }
  }

  return <form method="post" className="workspace-form" aria-label="Railway workspace token" onSubmit={submit}>
    <input type="hidden" name="action" value="save-workspace-token" />
    {workspaceId ? <input type="hidden" name="workspaceId" value={workspaceId} /> : <label>
      <span>Railway workspace ID <span className="required-mark" aria-hidden="true">*</span></span>
      <input name="workspaceId" maxLength={160} required />
    </label>}
    <input type="hidden" name="requestKey" value={requestKey} />
    {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}
    <input type="hidden" name="encryptedHandoff" ref={envelope} />
    {error && <p className="workspace-error" role="alert">{error}</p>}
    <label>
      <span>Workspace token <span className="required-mark" aria-hidden="true">*</span></span>
      <input type="password" ref={token} autoComplete="new-password" minLength={16} maxLength={2048} required />
    </label>
    <div className="workspace-actions">
      <button type="submit" className="button primary" disabled={working}>
        {working ? 'Verifying…' : replace ? 'Verify and replace token' : 'Verify and connect'}
      </button>
    </div>
  </form>;
}
