import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { encryptRailwayWorkspaceTokenReview } from '@platfolio/workspaces/recovery-crypto';

type Props = {
  workerKey: string; installationId: string; teamId: string; requestKey: string;
  replace: boolean; cancelTo: string; returnTo?: string | undefined;
};

export function RailwayWorkspaceTokenForm({ workerKey, installationId, teamId, requestKey, replace, returnTo, cancelTo }: Props) {
  const token = useRef<HTMLInputElement>(null);
  const envelope = useRef<HTMLInputElement>(null);
  const [ready, setReady] = useState(false);
  // A native POST before hydration would have an empty sealed handoff.
  useEffect(() => setReady(true), []);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (working || !token.current || !envelope.current) return;
    const form = event.currentTarget;
    setWorking(true);
    setError('');
    try {
      envelope.current.value = await encryptRailwayWorkspaceTokenReview(workerKey, {
        installationId, teamId, action: replace ? 'replace' : 'connect', requestKey,
      }, token.current.value.trim());
      token.current.value = '';
      form.submit();
    } catch {
      setError('Refresh the Railway connection to get the current workspace key, then try again.');
      setWorking(false);
    }
  }

  return <form method="post" className="workspace-form" aria-label="Railway workspace token" onSubmit={submit}>
    <input type="hidden" name="action" value="check-workspace-token" />
    <input type="hidden" name="intent" value={replace ? 'replace' : 'connect'} />
    <input type="hidden" name="requestKey" value={requestKey} />
    {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}
    <input type="hidden" name="encryptedHandoff" ref={envelope} />
    {error && <p className="workspace-error" role="alert">{error}</p>}
    <label>
      <span>Workspace token <span className="required-mark" aria-hidden="true">*</span></span>
      <input type="password" ref={token} autoComplete="new-password" minLength={16} maxLength={2048} required />
    </label>
    <div className="workspace-actions">
      <button type="submit" className="button primary" disabled={!ready || working}>
        {working ? 'Checking token…' : 'Check token'}
      </button>
      <a className="button secondary" href={cancelTo}>Cancel</a>
    </div>
  </form>;
}
