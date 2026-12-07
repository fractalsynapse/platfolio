import { useState, type SubmitEvent } from 'react';
import { encryptRealmManager } from '@platfolio/workspaces/recovery-crypto';

type Props = {
  workerKey: string;
  requestKey: string;
  teamId: string;
  appId: string;
  environment: string;
  deploymentId: string;
  back: string;
  savedRealm?: string;
};

export function IdentityProviderForm({ workerKey, requestKey, teamId, appId, environment, deploymentId, back, savedRealm }: Props) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const clientId = form.querySelector<HTMLInputElement>('#realm-client-id')!;
    const clientSecret = form.querySelector<HTMLInputElement>('#realm-client-secret')!;
    const realm = (form.elements.namedItem('realm') as HTMLInputElement).value.trim();
    setWorking(true);
    setError('');
    try {
      const envelope = await encryptRealmManager(workerKey, { teamId, appId, environment, deploymentId, realm, requestKey },
        { clientId: clientId.value.trim(), clientSecret: clientSecret.value });
      (form.elements.namedItem('encryptedHandoff') as HTMLInputElement).value = envelope;
      clientId.value = '';
      clientSecret.value = '';
      HTMLFormElement.prototype.submit.call(form);
    } catch {
      setWorking(false);
      setError('Platfolio could not encrypt the credential. Reload this page and try again.');
    }
  }
  return <form method="post" onSubmit={submit} className="workspace-form panel">
    <input type="hidden" name="action" value="configure-identity-provider" />
    <input type="hidden" name="key" value={requestKey} />
    <input type="hidden" name="deploymentId" value={deploymentId} />
    <input type="hidden" name="encryptedHandoff" />
    <label>Application realm (required)
      <input id="application-realm" name="realm" required minLength={1} maxLength={100} pattern="[A-Za-z0-9_\-]+" autoComplete="off" defaultValue={savedRealm} readOnly={!!savedRealm} />
    </label>
    <label>Service account client ID (required)
      <input id="realm-client-id" required maxLength={100} pattern="[A-Za-z0-9_\-]+" autoComplete="off" data-lpignore="true" />
    </label>
    <label>Client secret (required)
      <input id="realm-client-secret" type="password" required minLength={24} maxLength={180} autoComplete="new-password" data-lpignore="true" />
    </label>
    {error && <p role="alert" className="workspace-error">{error}</p>}
    <div className="workspace-actions">
      <button className="button primary" type="submit" disabled={working}>{working ? 'Verifying realm' : 'Verify and save'}</button>
      <a href={back}>Back to provided services</a>
    </div>
  </form>;
}
