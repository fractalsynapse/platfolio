import { useState, type SubmitEvent } from 'react';
import { openProgress, decryptVaultRecovery, encryptVaultHandoff, makeVaultOwnerKey, verifyVaultOwnerKeyPair } from './vault-client.ts';

type Credentials = Awaited<ReturnType<typeof makeVaultOwnerKey>>;
interface OwnerKey extends Credentials { installationId: string }
type Action = 'initialize' | 'unlock' | 'migrate_seal';
type Props = { installationId: string; workerPublicKey: string; download?: string; requestKey: string; migration?: boolean; repair?: boolean; recover?: boolean };

class VaultInputError extends Error {}

function downloadKey(key: OwnerKey) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(key)], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'platfolio-vault-owner-key.json';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function readFile(file: File | undefined, problem: string): Promise<unknown> {
  if (!file || file.size > 16_384) throw new VaultInputError(problem);
  try { return JSON.parse(await file.text()); }
  catch { throw new VaultInputError(problem); }
}

async function importOwnerKey(file: File): Promise<Credentials> {
  const invalid = 'Choose an intact owner key file downloaded from Platfolio.';
  const value = await readFile(file, invalid) as Partial<Credentials> | null;
  if (typeof value?.publicKey !== 'string' || typeof value.privateKey !== 'string') {
    throw new VaultInputError(invalid);
  }
  // The original workspace in a downloaded owner key is provenance. Only the recovery file is workspace-specific.
  try { await verifyVaultOwnerKeyPair(value.publicKey, value.privateKey); }
  catch { throw new VaultInputError(invalid); }
  return { publicKey: value.publicKey, privateKey: value.privateKey };
}

async function readRecovery(file: File | undefined, ownerKey: Credentials) {
  const invalid = 'Choose the encrypted recovery file downloaded from this workspace.';
  const recovery = await readFile(file, invalid) as { encryptedRecovery?: unknown } | null;
  if (typeof recovery?.encryptedRecovery !== 'string') throw new VaultInputError(invalid);
  try { return await decryptVaultRecovery(ownerKey.privateKey, recovery.encryptedRecovery); }
  catch { throw new VaultInputError('This key could not open the recovery file. Use this workspace’s recovery file and the owner key that encrypted it.'); }
}

export function VaultRecovery({ installationId, workerPublicKey, download, requestKey, migration = false, repair = false, recover = false }: Props) {
  const [ownerKey, setOwnerKey] = useState<OwnerKey>();
  const [ownerFile, setOwnerFile] = useState<File>();
  const [recoveryFile, setRecoveryFile] = useState<File>();
  const [saved, setSaved] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string>();
  const [interrupted, setInterrupted] = useState(false);
  const recovering = Boolean(download) || repair || recover;
  const action: Action = recovering ? migration ? 'migrate_seal' : 'unlock' : 'initialize';

  async function createKey() {
    setWorking(true);
    setError(undefined);
    try {
      const key = ownerKey ?? { installationId, ...await makeVaultOwnerKey() };
      downloadKey(key);
      setOwnerKey(key);
    } catch {
      setError('Platfolio could not create an owner key in this browser. Open the site over HTTPS and try again.');
    } finally { setWorking(false); }
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setWorking(true);
    setError(undefined);
    let submitted = false;
    try {
      const key = ownerFile ? await importOwnerKey(ownerFile) : ownerKey;
      if (!key) throw new VaultInputError('Download an owner key or choose one you already saved.');
      const value = recovering ? await readRecovery(recoveryFile, key) : key.publicKey;
      const envelope = await encryptVaultHandoff(workerPublicKey, action, value);
      submitted = true;
      const response = await fetch(window.location.pathname + window.location.search, {
        method: 'POST', mode: 'same-origin', redirect: 'error',
        headers: { Accept: 'application/json' },
        body: new URLSearchParams({ setupAction: action, requestKey, encryptedHandoff: envelope }),
      });
      const reply = await response.json() as { progress?: string; error?: string };
      if (response.status === 202 && reply.progress?.startsWith('/dashboard/operations/')) {
        openProgress(reply.progress);
        return;
      }
      if (reply.error) {
        setError(reply.error);
        setWorking(false);
        return;
      }
      throw new Error('Missing Vault response');
    } catch (problem) {
      if (problem instanceof VaultInputError) setError(problem.message);
      else if (submitted) {
        setInterrupted(true);
        setError('Platfolio could not confirm the Vault request. Check setup status before trying again.');
      } else setError('Platfolio could not prepare the Vault request. Refresh this page and try again.');
      setWorking(false);
    }
  }

  return <form className="workspace-form" method="post" onSubmit={submit}>
    {error && <p className="workspace-error" role="alert">{error}</p>}
    {interrupted && <p><a href="/dashboard/setup">Check setup status</a></p>}
    <p className="workspace-notice">You need both files to verify and recover this vault. Save its encrypted recovery file separately from your owner key.</p>
    <p>Fields marked with an asterisk (*) are required.</p>
    {download && <>
      <div><a className="button secondary" href={download} download="platfolio-vault-recovery.json">Download recovery file</a></div>
    </>}
    {!recovering && <>
      <p>Download a new owner key or reuse one from another workspace. Initializing the vault creates a recovery file for this workspace.</p>
      <div><button className="button secondary" type="button" onClick={() => void createKey()} disabled={working}>
        {ownerKey ? 'Download owner key again' : 'Download owner key'}
      </button></div>
    </>}
    <label><span>{recovering ? 'Saved owner key' : 'Use an existing owner key'} {recovering && <span className="required-mark" aria-hidden="true">*</span>}</span>
      <input type="file" accept="application/json,.json" required={recovering} onChange={(event) => setOwnerFile(event.currentTarget.files?.[0])} />
    </label>
    {recovering && <label><span>Recovery file <span className="required-mark" aria-hidden="true">*</span></span><input type="file" accept="application/json,.json" required
      onChange={(event) => setRecoveryFile(event.currentTarget.files?.[0])} /></label>}
    <label className="workspace-checkbox"><input type="checkbox" required checked={saved} onChange={(event) => setSaved(event.currentTarget.checked)} />
      <span>{recovering ? 'I saved both the owner key and recovery file' : 'I saved the owner key'} <span className="required-mark" aria-hidden="true">*</span></span>
    </label>
    <div><button className="button primary" type="submit" disabled={working || interrupted || !saved || (!ownerKey && !ownerFile) || (recovering && !recoveryFile)}>
      {working ? 'Submitting…' : repair ? 'Verify Vault access' : action === 'initialize' ? 'Initialize vault' : migration ? 'Migrate and verify secret storage' : 'Verify secret storage'}
    </button></div>
  </form>;
}
