import { useState, type SubmitEvent } from 'react';
import { encryptRealmMail, encryptRealmManager } from '@platfolio/workspaces/recovery-crypto';

type Props = {
  workerKey: string;
  requestKey: string;
  teamId: string;
  appId: string;
  environment: string;
  deploymentId: string;
  back: string;
  savedRealm?: string;
  provision?: boolean;
};

export function IdentityProviderForm({ workerKey, requestKey, teamId, appId, environment, deploymentId, back, savedRealm, provision }: Props) {
  const [working, setWorking] = useState(false);
  const [mail, setMail] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const field = (name: string) => form.querySelector<HTMLInputElement>(`#${name}`)!;
    const realm = field('application-realm').value.trim();
    const address = { teamId, appId, environment, deploymentId, realm, requestKey };
    setWorking(true);
    setError('');
    try {
      if (provision && mail) {
        field('smtp-handoff').value = await encryptRealmMail(workerKey, address, {
          host: field('relay-host').value.trim(), port: Number(field('relay-port').value), from: field('relay-from').value.trim(),
          user: field('relay-user').value.trim(), password: field('relay-password').value,
          transport: field('relay-transport').value === 'tls' ? 'tls' : 'starttls',
        });
        field('relay-password').value = '';
      } else if (!provision) {
        field('realm-handoff').value = await encryptRealmManager(workerKey, address,
          { clientId: field('realm-client-id').value.trim(), clientSecret: field('realm-client-secret').value });
        field('realm-client-id').value = '';
        field('realm-client-secret').value = '';
      }
      HTMLFormElement.prototype.submit.call(form);
    } catch {
      setWorking(false);
      setError('Platfolio could not encrypt the credential. Reload this page and try again.');
    }
  }
  return <form method="post" onSubmit={submit} className="workspace-form panel">
    <input type="hidden" name="action" value={provision ? 'provision-identity-provider' : 'configure-identity-provider'} />
    <input type="hidden" name="key" value={requestKey} />
    <input type="hidden" name="deploymentId" value={deploymentId} />
    {provision ? <input type="hidden" id="smtp-handoff" name="smtpHandoff" /> : <input type="hidden" id="realm-handoff" name="encryptedHandoff" />}
    <label>Application realm (required)
      <input id="application-realm" name="realm" required minLength={1} maxLength={100} pattern="[A-Za-z0-9_\-]+" autoComplete="off" defaultValue={savedRealm ?? (provision ? 'applications' : undefined)} readOnly={!!savedRealm} />
    </label>
    {provision ? <>
      <label><input type="checkbox" checked={mail} onChange={event => setMail(event.currentTarget.checked)} /> Set the realm’s mail relay</label>
      <p>Account verification and recovery use the mail relay configured for this realm.</p>
      {mail && <>
        <label>SMTP host<input id="relay-host" required maxLength={253} /></label>
        <label>Port<input id="relay-port" type="number" required min={1} max={65535} defaultValue={587} /></label>
        <label>Encryption<select id="relay-transport" defaultValue="starttls"><option value="starttls">STARTTLS</option><option value="tls">TLS</option></select></label>
        <label>Sender email<input id="relay-from" type="email" required maxLength={320} /></label>
        <label>SMTP username<input id="relay-user" required maxLength={320} /></label>
        <label>SMTP password<input id="relay-password" type="password" required maxLength={1024} autoComplete="new-password" /></label>
      </>}
    </> : <><label>Service account client ID (required)
      <input id="realm-client-id" required maxLength={100} pattern="[A-Za-z0-9_\-]+" autoComplete="off" data-lpignore="true" />
    </label>
    <label>Client secret (required)
      <input id="realm-client-secret" type="password" required minLength={24} maxLength={180} autoComplete="new-password" data-lpignore="true" />
    </label></>}
    {error && <p role="alert" className="workspace-error">{error}</p>}
    <div className="workspace-actions">
      <button className="button primary" type="submit" disabled={working}>{working ? 'Verifying realm' : provision ? 'Provision application realm' : 'Verify and save'}</button>
      <a href={back}>Back to provided services</a>
    </div>
  </form>;
}
