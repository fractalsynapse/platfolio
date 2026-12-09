import { useRef, useState, type SubmitEvent } from 'react';
import { encryptAppSecret } from '@platfolio/workspaces/recovery-crypto';

type Props = {
  workerKey: string; teamId: string; appId: string; environment: string; name: string;
  requestKey: string; cancel: string; replace: boolean;
};

export function AppSecretForm({ workerKey, teamId, appId, environment, name, requestKey, cancel, replace }: Props) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const encrypted = useRef<HTMLInputElement>(null);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (working || !input.current || !encrypted.current) return;
    setWorking(true);
    setError('');
    try {
      const value = await encryptAppSecret(workerKey, { teamId, appId, environment, name, requestKey }, input.current.value);
      if (value.length > 65536) {
        setError('This secret is too large. Use a value under 48 KB.');
        setWorking(false);
        return;
      }
      encrypted.current.value = value;
      input.current.value = '';
      form.submit();
    } catch {
      setError('Refresh Configuration to get the current worker key, then try again.');
      setWorking(false);
    }
  }

  return <form method="post" onSubmit={submit} className="workspace-form" aria-label={(replace ? 'Replace ' : 'Set ') + name}>
    <h3>{replace ? 'Replace ' : 'Set '}{name}</h3>
    <input type="hidden" name="intent" value="place-secret" />
    <input type="hidden" name="secretName" value={name} />
    <input type="hidden" name="requestKey" value={requestKey} />
    <input type="hidden" name="encryptedSecret" ref={encrypted} />
    {error && <p className="workspace-error" role="alert">{error}</p>}
    <label>
      <span>New secret value <span className="required-mark" aria-hidden="true">*</span></span>
      <textarea ref={input} rows={2} className="secret-entry" required wrap="off" autoComplete="new-password" spellCheck={false} />
    </label>
    <p className="muted">Your browser encrypts the value for the workspace worker. Apply a reviewed deployment to use it.</p>
    <div className="workspace-actions">
      <button type="submit" className="button primary" disabled={working}>{working ? 'Encrypting…' : replace ? 'Replace secret' : 'Save secret'}</button>
      <a href={cancel}>Cancel</a>
    </div>
  </form>;
}
