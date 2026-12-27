import { useState, type SubmitEvent } from 'react';
import { encryptRegistryHandoff } from '@platfolio/workspaces/recovery-crypto';

export function UpstreamRegistryForm({ workerKey, requestKey, cancel }: { workerKey: string; requestKey: string; cancel: string }) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [repository, setRepository] = useState('');
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Array.from(form.querySelectorAll('input[data-private]')) as HTMLInputElement[];
    const field = (name: string) => (form.elements.namedItem(name) as HTMLInputElement).value.trim();
    setWorking(true);
    setError('');
    try {
      const origin = new URL(field('origin'));
      if (origin.protocol !== 'https:' || origin.origin !== field('origin').replace(/\/$/, '')) {
        setError('Enter only the HTTPS registry origin, without a repository path.');
        setWorking(false);
        return;
      }
      const encrypted = await encryptRegistryHandoff(workerKey, {
        origin: origin.origin, repository: field('repository'), digest: field('digest'),
        username: fields[0]!.value, password: fields[1]!.value,
      });
      (form.elements.namedItem('origin') as HTMLInputElement).value = origin.origin;
      (form.elements.namedItem('encryptedHandoff') as HTMLInputElement).value = encrypted;
      for (const secret of fields) secret.value = '';
      form.submit();
    } catch {
      setError('The credential could not be encrypted. Refresh to get the current workspace worker key.');
      setWorking(false);
    }
  }
  const mark = <span className="required-mark" aria-hidden="true"> *</span>;
  return <div className="registry-attach-grid">
    <section>
      <h2>Connection details</h2>
      <form method="post" id="upstream-registry" className="workspace-form panel registry-upstream-form" onSubmit={submit}>
        <input type="hidden" name="action" value="attach" />
        <input type="hidden" name="requestKey" value={requestKey} />
        <input type="hidden" name="encryptedHandoff" />
        {error && <p className="workspace-error" role="alert">{error}</p>}
        <label><span>HTTPS registry endpoint{mark}</span><input name="origin" type="url" maxLength={300} required placeholder="https://registry.example" /></label>
        <label><span>Repository path{mark}</span><input name="repository" maxLength={255} required placeholder="team/app"
          value={repository} onChange={(event) => setRepository(event.target.value)} /></label>
        <label><span>Username{mark}</span><input data-private type="text" maxLength={128} required autoComplete="off" /></label>
        <label><span>Pull credential{mark}</span><input data-private type="password" maxLength={1024} required autoComplete="new-password" /></label>
        <p className="muted">The workspace Vault stores the credential. Use access limited to pulling from this image repository.</p>
        <div className="workspace-actions"><button type="submit" className="button primary" disabled={working}>
          {working ? 'Preparing verification…' : 'Verify registry connection'}</button><a href={cancel}>Cancel</a></div>
      </form>
    </section>
    <aside className="registry-target">
      <section className="panel registry-attach-help">
        <h2>What Platfolio verifies</h2>
        <p>The workspace worker verifies HTTPS access, the manifest, and the image layers. Railway confirms its pull during deployment.</p>
      </section>
      <section>
        <h2>Verification target</h2>
        <div className="workspace-form panel registry-upstream-form">
          <p><strong>Repository</strong><br /><code className="workspace-wrap-code">{repository.trim() || 'Choose a repository'}</code></p>
          <label><span>Expected digest{mark}</span><input form="upstream-registry" name="digest" maxLength={71} minLength={71} required placeholder="sha256:…" /></label>
        </div>
      </section>
    </aside>
  </div>;
}
