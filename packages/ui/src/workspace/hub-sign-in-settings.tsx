import * as React from 'react';
import { ageLabel, useClock } from '../components/freshness.ts';
import { useCommand, useOperation } from '../sdk/use-operation.ts';
import { WorkspaceAction } from './workspace-action.tsx';

export function HubSignInSettings({ teamId }: { readonly teamId: string }) {
  const params = React.useMemo(() => ({ teamId }), [teamId]);
  const settings = useOperation('getTeamHubSignIn', { params, key: `hub-sign-in-${teamId}` });
  const update = useCommand('updateHubSignIn');
  const clock = useClock();
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState('');

  async function save(enabled: boolean) {
    setBusy(true);
    setProblem('');
    try {
      const result = await update({ params, body: { enabled } });
      if (result.ok) settings.reload();
      else setProblem(result.error.message);
    } catch {
      setProblem('Could not save hub sign-in. Check the connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  const current = settings.state;
  if (current.status === 'failed' && [403, 404].includes(current.error.status ?? 0)) return null;
  if (current.status === 'loaded' && !current.data.available) return null;
  return <section className="ui-setup-panel" aria-label="Hub sign-in">
    <h3>Hub sign-in</h3>
    {current.status === 'pending' && <p role="status">Checking hub sign-in…</p>}
    {current.status === 'failed' && <p>Could not check hub sign-in.{' '}
      <WorkspaceAction type="button" onClick={settings.reload}>Try again</WorkspaceAction>
    </p>}
    {current.status === 'loaded' && <>
      <p>Members can use a linked hub account to sign in. Local accounts continue to work independently.</p>
      <p role="status">{current.data.enabled ? 'Hub sign-in enabled' : 'Hub sign-in off'}</p>
      <p className="ui-workspace-meta">{ageLabel(current.freshness, clock().toISOString()).text}</p>
      <WorkspaceAction variant="secondary" type="button" disabled={busy} onClick={() => void save(!current.data.enabled)}>
        {busy ? 'Saving…' : current.data.enabled ? 'Disable hub sign-in' : 'Enable hub sign-in'}
      </WorkspaceAction>
    </>}
    {problem && <p role="alert">{problem}</p>}
  </section>;
}
