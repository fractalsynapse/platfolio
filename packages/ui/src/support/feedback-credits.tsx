import * as React from 'react';
import { useCommand, useOperation } from '../sdk/use-operation.ts';
import { priorityCreditLabel } from './proposal-voting.tsx';

export function FeedbackCredits({ reportId, readOnly }: { reportId: string; readOnly: boolean }) {
  const params = React.useMemo(() => ({ reportId }), [reportId]);
  const { state, reload, acceptConfirmed } = useOperation('getFeedbackCredits', { params });
  const reserve = useCommand('putFeedbackCredits');
  const [teamId, setTeam] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [problem, setProblem] = React.useState('');
  if (state.status === 'pending') return <p role="status">Checking priority credits…</p>;
  if (state.status === 'failed') return <p>Couldn’t check priority credits. <button type="button" onClick={reload}>Try again</button></p>;
  const credit = state.data;
  if (readOnly && (credit.state === 'unavailable' || credit.state === 'available')) return null;
  if (credit.state === 'unavailable') return <p>Connect feedback with a hub account to use priority credits.</p>;
  if (credit.state !== 'available') {
    const label = priorityCreditLabel(credit.credits ?? 0);
    return <p role="status">{credit.state === 'converted' ? label + ' applied to the proposal.' :
      credit.state === 'reserved' ? label + ' reserved. They apply when this feedback is linked to a proposal.' :
      credit.state === 'released' ? 'Reserved credits returned to your ballot.' : 'The feedback credit reservation expired.'}</p>;
  }
  const accounts = credit.accounts ?? [];
  const account = accounts.find(item => (item.teamId ?? '') === teamId);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const credits = Number(new FormData(event.currentTarget).get('credits'));
    setPending(true);
    setProblem('');
    const result = await reserve({ params, body: { credits, ...(teamId ? { teamId } : {}) } });
    setPending(false);
    if (result.ok) acceptConfirmed(result.value);
    else setProblem(result.error.message);
  }
  return <form className="ui-support-form" onSubmit={submit}>
    <h4>Prioritize this feedback</h4>
    {accounts.length > 1 && <label>Use credits from
      <select value={teamId} disabled={pending} onChange={event => setTeam(event.currentTarget.value)}>
        {accounts.map(item => <option key={item.teamId ?? ''} value={item.teamId ?? ''}>{item.title}</option>)}
      </select>
    </label>}
    <p>{priorityCreditLabel(account?.available ?? 0)} available this month.</p>
    {!!account?.available && <>
      <label>Priority credits<input key={teamId} name="credits" type="number" min={1} max={account.available} required defaultValue="1" /></label>
      <button type="submit" disabled={pending}>Reserve credits</button>
    </>}
    {problem && <p role="alert">{problem}</p>}
  </form>;
}
