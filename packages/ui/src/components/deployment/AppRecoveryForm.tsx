import { useState, type SubmitEventHandler } from 'react';
import { encryptAppRecovery } from '@platfolio/workspaces/recovery-crypto';
import type { components } from '@platfolio/api-contract/product-types';

interface Props {
  delegation: components['schemas']['AppRecoveryDelegation'];
  scope: { teamId: string; appId: string; environment: string };
  address: string;
  requestKey: string;
}

export function AppRecoveryForm({ delegation, scope, address, requestKey }: Props) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  const submit: SubmitEventHandler<HTMLFormElement> = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const client = form.querySelector<HTMLInputElement>('#recovery-client')!;
    const secret = form.querySelector<HTMLInputElement>('#recovery-secret')!;
    setWorking(true);
    setError('');
    try {
      const envelope = await encryptAppRecovery(delegation.workerPublicKey, { ...scope, deploymentId: delegation.deploymentId, requestKey },
        { clientId: client.value.trim(), clientSecret: secret.value });
      const handoff = form.elements.namedItem('encryptedHandoff') as HTMLInputElement;
      handoff.value = envelope;
      client.value = '';
      secret.value = '';
      HTMLFormElement.prototype.submit.call(form);
    } catch {
      setWorking(false);
      setError('Platfolio could not encrypt the credential. Reload App access and try again.');
    }
  };

  return <form className="workspace-form" method="post" action={address} onSubmit={submit}>
    <input type="hidden" name="intent" value="configure-recovery" />
    <input type="hidden" name="requestKey" value={requestKey} />
    <input type="hidden" name="recoveryRevision" value={delegation.revision} />
    <input type="hidden" name="encryptedHandoff" />
    <label>Recovery service account client ID <input id="recovery-client" required maxLength={100} autoComplete="off" /></label>
    <label>Recovery client secret <input id="recovery-secret" type="password" required minLength={24} maxLength={180} autoComplete="new-password" /></label>
    {error && <p className="workspace-error" role="alert">{error}</p>}
    <div className="workspace-actions">
      <button className="button primary" type="submit" disabled={working}>{working ? 'Verifying delegation' : 'Verify and save'}</button>
      <a href={address + '#account-recovery'}>Cancel</a>
    </div>
  </form>;
}
