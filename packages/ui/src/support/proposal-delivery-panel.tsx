import * as React from 'react';
import type { ProposalDeliveryInput } from '@platfolio/api-contract/generated/types';
import { ageLabel, useClock } from '../components/freshness.ts';
import { useCommand, useOperation } from '../sdk/use-operation.ts';

const labels: Record<ProposalDeliveryInput['action'], string> = {
  start: 'Start implementation',
  stage: 'Record staging candidate',
  'request-changes': 'Request candidate changes',
  approve: 'Approve staging candidate',
  publish: 'Record published release',
};

export function ProposalDeliveryPanel({ teamId, proposalId }: { teamId: string; proposalId: string }) {
  const params = React.useMemo(() => ({ teamId, proposalId }), [teamId, proposalId]);
  const { state, reload, acceptConfirmed } = useOperation('getProposalDelivery', { params });
  const command = useCommand('putProposalDelivery');
  const savedRequest = React.useRef<{ key: string; id: string } | undefined>(undefined);
  const [pending, setPending] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const clock = useClock();
  if (state.status === 'pending') return <p role="status">Loading implementation and release history…</p>;
  if (state.status === 'failed') return <p>Couldn’t load delivery history. <button type="button" onClick={reload}>Try again</button></p>;
  const delivery = state.data;
  const last = delivery.history.at(-1)?.action;
  const candidate = delivery.history.findLast(step => step.action === 'stage')?.candidate;
  const actions: ProposalDeliveryInput['action'][] = !last ? ['start'] :
    last === 'start' || last === 'request-changes' ? ['stage'] :
    last === 'stage' ? ['approve', 'request-changes'] :
    last === 'approve' ? ['publish', 'request-changes'] : [];

  async function save(event: React.FormEvent<HTMLFormElement>, action: ProposalDeliveryInput['action']) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const value = (key: string) => String(form.get(key) ?? '').trim();
    const body: ProposalDeliveryInput = { action, revision: delivery.revision, id: '' };
    if (action === 'start') body.pullRequest = Number(value('pullRequest'));
    if (action === 'stage') body.candidate = { commit: value('commit'), digest: value('digest'), checks: value('checks'), summary: value('summary') };
    if (action === 'request-changes') body.reason = value('reason');
    if (action === 'publish' && candidate) body.release = { kind: value('kind') === 'rehearsal' ? 'rehearsal' : 'published',
      version: value('version'), commit: value('commit'), digest: value('digest'), notesUrl: value('notesUrl'), evidenceUrl: value('evidenceUrl') };
    const key = JSON.stringify(body);
    if (savedRequest.current?.key !== key) savedRequest.current = { key, id: crypto.randomUUID() };
    body.id = savedRequest.current.id;
    setPending(true);
    setMessage('');
    const result = await command({ params, body });
    setPending(false);
    if (result.ok) {
      savedRequest.current = undefined;
      acceptConfirmed(result.value);
      setMessage('Delivery history saved.');
    } else setMessage(result.error.message);
  }

  return <section className="ui-support-form" aria-label="Implementation and release">
    <h4>Implementation and release</h4>
    <small>{ageLabel(state.freshness, clock().toISOString()).text}</small>
    {delivery.issue && <p>GitHub issue #{delivery.issue}</p>}
    {delivery.syncedRevision < delivery.revision && <p role="status">The hub update is pending. Platfolio will retry.</p>}
    {delivery.history.length > 0 && <ol className="ui-support-history">{delivery.history.map(event => <li key={event.id}>
      <strong>{labels[event.action]}</strong> · <time dateTime={event.at}>{new Date(event.at).toLocaleString()}</time>
      {event.pullRequest && <p>GitHub PR #{event.pullRequest}</p>}
      {event.candidate && <p>{event.candidate.summary} · Commit {event.candidate.commit} · Image {event.candidate.digest}{' '}
        <a href={event.candidate.checks} target="_blank" rel="noopener noreferrer">Verification evidence</a></p>}
      {event.reason && <p>{event.reason}</p>}
      {event.release && <p>{event.release.kind === 'rehearsal' ? 'Staging rehearsal' : 'Published release'} {event.release.version}{' '}
        <a href={event.release.evidenceUrl} target="_blank" rel="noopener noreferrer">Publication evidence</a></p>}
    </li>)}</ol>}
    {actions.map(action => <form className="ui-support-form" key={action} onSubmit={event => void save(event, action)}>
      {action === 'start' && <label>Implementation PR number<input type="number" name="pullRequest" min={1} required /></label>}
      {action === 'stage' && <>
    <label>Staging commit<input name="commit" required pattern="[a-f0-9]{40}" /></label>
    <label>Staging image digest<input name="digest" required pattern="sha256:[a-f0-9]{64}" /></label>
    <label>Verification link<input name="checks" required type="url" /></label>
    <label>Verification summary<textarea name="summary" required maxLength={1000} /></label>
  </>}
      {action === 'request-changes' && <label>Changes needed<textarea name="reason" required maxLength={1000} /></label>}
      {action === 'publish' && <>
        {delivery.rehearsalAllowed && <label>Publication type
          <select name="kind"><option value="published">Published release</option><option value="rehearsal">Staging rehearsal</option></select>
        </label>}
        <label>Release version<input name="version" required placeholder="1.2.3" /></label>
        <label>Published commit<input name="commit" required defaultValue={candidate?.commit} pattern="[a-f0-9]{40}" /></label>
        <label>Published image digest<input name="digest" required defaultValue={candidate?.digest} pattern="sha256:[a-f0-9]{64}" /></label>
        <label>Public release notes URL<input name="notesUrl" required type="url" /></label>
        <label>Publication evidence URL<input name="evidenceUrl" required type="url" /></label>
      </>}
      <button type="submit" disabled={pending}>{labels[action]}</button>
    </form>)}
    {message && <p role="status">{message}</p>}
  </section>;
}
