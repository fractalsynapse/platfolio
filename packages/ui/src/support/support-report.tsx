import * as React from 'react';
import type { SupportMaintainerReport } from '@platfolio/api-contract/generated/types';
import { useCommand } from '../sdk/use-operation.ts';
import { feedbackStatuses, feedbackTypes } from './support-labels.ts';
import { SupportBrowserContext } from './support-browser.ts';

export function Report({ report, teamId, hubOrigin, reload }: { report: SupportMaintainerReport; teamId?: string; hubOrigin?: string; reload: () => void }) {
  const browser = React.useContext(SupportBrowserContext)!;
  const reply = useCommand('replyToSupportReport');
  const review = useCommand('reviewSupportReport');
  const publish = useCommand('publishSupportProposal');
  const getMine = useCommand('getMySupportAttachment');
  const getTeam = useCommand('getTeamSupportAttachment');
  const [message, setMessage] = React.useState('');
  const [status, setStatus] = React.useState<'under-review' | 'needs-clarification' | 'closed' | 'received'>('under-review');
  const [title, setTitle] = React.useState('');
  const [summary, setSummary] = React.useState('');
  const [issueChoice, setIssueChoice] = React.useState('automatic');
  const [issueNumber, setIssueNumber] = React.useState('');
  const [problem, setProblem] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const actionId = React.useRef<string | undefined>(undefined);
  const reportId = report.id;

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setProblem('');
    const id = actionId.current ??= crypto.randomUUID();
    const result = teamId
      ? await review({ params: { teamId, reportId }, body: { id, status, ...(message.trim() ? { message } : {}) } })
      : await reply({ params: { reportId }, body: { id, message } });
    setPending(false);
    if (!result.ok) return setProblem(result.error.message);
    actionId.current = undefined;
    setMessage('');
    reload();
  }

  async function publishProposal(event: React.FormEvent) {
    event.preventDefault();
    if (!teamId || pending) return;
    setPending(true);
    setProblem('');
    const result = await publish({ params: { teamId, reportId }, body: { title, summary,
      ...(issueChoice === 'existing' ? { issueNumber: Number(issueNumber) } : {}),
      ...(issueChoice === 'distinct' ? { distinct: true as const } : {}),
    } });
    setPending(false);
    if (!result.ok) return setProblem(result.error.message);
    reload();
  }

  async function attachment(at: number) {
    const index = String(at);
    const result = teamId ? await getTeam({ params: { teamId, reportId, index } }) :
      await getMine({ params: { reportId, index } });
    if (result.ok) browser.download(result.value);
    else setProblem('Couldn’t open the attachment. Try again.');
  }

  return <details className="ui-support-report">
    <summary>{feedbackTypes[report.type]} · {feedbackStatuses[report.status]} · {new Date(report.submittedAt).toLocaleDateString()}</summary>
    <p className="ui-support-message">{report.message}</p>
    <p className="ui-support-message"><small>{report.site}{report.path}</small></p>
    <ul>{report.attachments.map((file, index) =>
      <li key={index}><button type="button" onClick={() => void attachment(index)}>{file.name}</button></li>)}</ul>
    <h3>Conversation and status</h3>
    <ol className="ui-support-history">{report.history.map(entry => <li key={entry.id}>
      <strong>{entry.by === 'submitter' ? teamId ? 'Submitter' : 'You' : 'Maintainer'}</strong>
      {' · '}<time dateTime={entry.at}>{new Date(entry.at).toLocaleString()}</time>
      {entry.status && <span>{' · '}{feedbackStatuses[entry.status]}</span>}
      {entry.message && <p className="ui-support-message">{entry.message}</p>}
    </li>)}</ol>
    {(teamId || report.status !== 'closed') && <form className="ui-support-form" onSubmit={send}>
      {teamId && <label>Status
        <select value={status} onChange={event => {
          setStatus(event.target.value as typeof status);
          actionId.current = undefined;
        }}>
          <option value="under-review">Under review</option>
          <option value="needs-clarification">Ask for clarification</option>
          <option value="received">Acknowledge receipt</option>
          <option value="closed">{report.type === 'general-feedback' ? 'Acknowledge and close' : 'Close feedback'}</option>
        </select>
      </label>}
      <label>{teamId && status === 'needs-clarification' ? 'Clarification question' : 'Reply'}
        <textarea value={message} maxLength={4000} required={!teamId || status === 'needs-clarification'} onChange={event => {
          setMessage(event.target.value);
          actionId.current = undefined;
        }} />
      </label>
      <button disabled={pending} type="submit">{teamId ? 'Save review' : 'Send reply'}</button>
    </form>}
    {teamId && !report.proposalId && report.type !== 'general-feedback' && report.status !== 'closed' &&
      <form className="ui-support-form" onSubmit={publishProposal}>
        <h3>Publish a proposal</h3>
        <p>{report.agentEnabled
          ? 'Approve a title and summary for GitHub and the hub. Related feedback uses the existing issue and proposal.'
          : 'Share only the title and summary you enter here.'}</p>
        <label>Public title<input required maxLength={160} value={title} onChange={event => setTitle(event.target.value)} /></label>
        <label>Public summary<textarea required maxLength={2000} value={summary} onChange={event => setSummary(event.target.value)} /></label>
        {report.agentEnabled && <>
          <label>GitHub issue
            <select value={issueChoice} onChange={event => setIssueChoice(event.target.value)}>
              <option value="automatic">Match automatically</option>
              <option value="existing">Use an existing issue</option>
              <option value="distinct">Confirm distinct work</option>
            </select>
          </label>
          {issueChoice === 'existing' && <label>Existing issue number
            <input required type="number" step={1} min={1} max={Number.MAX_SAFE_INTEGER}
              value={issueNumber} onChange={event => setIssueNumber(event.target.value)} />
          </label>}
        </>}
        <button disabled={pending} type="submit">{report.agentEnabled ? 'Approve issue and proposal' : 'Publish to hub'}</button>
      </form>}
    {teamId && report.issueNumber && <p>GitHub issue #{report.issueNumber}</p>}
    {report.proposalId && <p>{hubOrigin
      ? <a href={new URL('/proposals#proposal-' + report.proposalId, hubOrigin).href} target="_blank" rel="noopener noreferrer">View proposal</a>
      : 'Proposal published.'}</p>}
    {problem && <p role="alert">{problem}</p>}
  </details>;
}
