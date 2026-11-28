import * as React from 'react';
import { useCommand, useOperation } from '../sdk/use-operation.ts';
import { ageAt, useClock } from '../components/freshness.ts';
import { Stack } from '../layout/index.ts';
import type { WorkspaceNavigation } from './navigation.ts';
import { WorkspacePanel } from './workspace-panel.tsx';

const params = {};
const button = 'ui-workspace-secondary ui-hit-primary';

export function AccountHub({ account }: { readonly account: NonNullable<WorkspaceNavigation['hubAccount']> }): React.ReactElement {
  const status = useOperation('getMyHubIdentity', { params, enabled: account.localSession });
  const unlink = useCommand('unlinkMyHubIdentity');
  const now = useClock()().toISOString();
  const pending = React.useRef<(() => void) | undefined>(undefined);
  const [working, setWorking] = React.useState<'link' | 'unlink'>();
  const [error, setError] = React.useState('');
  React.useEffect(() => () => { pending.current?.(); }, []);

  async function link() {
    if (pending.current) return;
    const attempt = account.link();
    let cancelled = false;
    pending.current = () => { cancelled = true; attempt.cancel(); };
    setWorking('link');
    setError('');
    try {
      await attempt.result;
    } catch (cause) {
      if (!cancelled) setError(cause instanceof Error ? cause.message : 'Couldn’t link the hub account. Try again.');
    } finally {
      pending.current = undefined;
      setWorking(undefined);
      status.reload();
    }
  }

  async function remove(issuer: string, subject: string) {
    setWorking('unlink');
    setError('');
    try {
      if (!(await unlink({ params: { issuer, subject } })).ok) setError('Couldn’t unlink the hub account. Try again from your private account.');
    } finally {
      setWorking(undefined);
      status.reload();
    }
  }

  const state = status.state;
  return <WorkspacePanel title="Hub account" form><Stack>
    {!account.localSession ? <>
      <p>Sign in with your private account to manage your hub account link.</p>
      <button type="button" className={button} onClick={account.signInLocally}>Sign in with private account</button>
    </> : state.status === 'pending' ? <p role="status">Checking your hub account link…</p>
      : state.status === 'failed' ? <>
        <p role="status">Couldn’t load your hub account link. {ageAt(state.freshness, now)}</p>
        <button type="button" className={button} onClick={status.reload}>Try again</button>
      </> : <>
        <p role="status">{state.data.links.length ? 'Hub account linked' : 'No hub account linked'} · {ageAt(state.freshness, now)}</p>
        {state.data.links.length ? <>
          <p>Unlinking stops hub sign-in for the linked account. You can still sign in with your private account.</p>
          {state.data.links.map(({ issuer, subject }, index, links) =>
            <button key={`${issuer} ${subject}`} type="button" className={button} disabled={Boolean(working)} onClick={() => void remove(issuer, subject)}>
              {links.length === 1 ? 'Unlink hub account' : `Unlink hub account ${index + 1}`}
            </button>)}
        </> : state.data.canLink ? <>
          <p>Link the account you use in the hub sign-in window so you can use it to sign in to this spoke.</p>
          <button type="button" className={button} disabled={Boolean(working)} onClick={() => void link()}>Link hub account</button>
        </> : <p>A workspace owner can enable hub sign-in in Connections.</p>}
      </>}
    {working === 'link' && <>
      <p role="status">Finish signing in to the hub to continue.</p>
      <button type="button" className={button} onClick={() => pending.current?.()}>Cancel linking</button>
    </>}
    {working === 'unlink' && <p role="status">Unlinking hub account…</p>}
    {error && <p role="alert">{error}</p>}
  </Stack></WorkspacePanel>;
}
