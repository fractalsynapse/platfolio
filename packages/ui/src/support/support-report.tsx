import * as React from 'react';
import type { SupportMaintainerReport } from '@platfolio/api-contract/generated/types';
import { useCommand } from '../sdk/use-operation.ts';
import { feedbackStatuses, feedbackTypes } from './support-labels.ts';
import { SupportProposalDraft } from './support-proposal-draft.tsx';
import { FeedbackCredits } from './feedback-credits.tsx';
import { ProposalMilestone } from './proposal-milestone.tsx';
import { SupportBrowserContext } from './support-browser.ts';

export function Report({ report, teamId, hubOrigin, reload }: { report: SupportMaintainerReport; teamId?: string; hubOrigin?: string; reload: () => void }) {
  const browser = React.useContext(SupportBrowserContext)!;
  const reply = useCommand('replyToSupportReport');
  const review = useCommand('reviewSupportReport');
  const getMine = useCommand('getMySupportAttachment');
  const getTeam = useCommand('getTeamSupportAttachment');
  const [open, setOpen] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [status, setStatus] = React.useState<'under-review' | 'needs-clarification' | 'closed' | 'received'>('under-review');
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

  async function attachment(at: number) {
    const index = String(at);
    const result = teamId ? await getTeam({ params: { teamId, reportId, index } }) :
      await getMine({ params: { reportId, index } });
    if (result.ok) browser.download(result.value);
    else setProblem('Couldn’t open the attachment. Try again.');
  }

  return <details className="ui-support-report" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{feedbackTypes[report.type]} · {feedbackStatuses[report.status]} · {new Date(report.submittedAt).toLocaleDateString()}</summary>
    <p className="ui-support-message">{report.message}</p>
    <p className="ui-support-message"><small>{report.site}{report.path}</small></p>
    <ul>{report.attachments.map((file, index) =>
      <li key={index}><button type="button" onClick={() => void attachment(index)}>{file.name}</button></li>)}</ul>
    <h3>Conversation and status</h3>
    <ol className="ui-support-history">{report.history.map(entry => <li key={entry.id}>
      <strong>{entry.automated ? 'Support agent' : entry.by === 'submitter' ? teamId ? 'Submitter' : 'You' : 'Maintainer'}</strong>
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
      (report.agentEnabled && !report.draft ? <p>Waiting for the support worker to draft a proposal.</p> :
        <SupportProposalDraft key={report.draft ? report.draft.id + ':' + report.draft.revision : 'manual'}
          teamId={teamId} reportId={reportId} {...(report.draft ? { draft: report.draft } : {})} reload={reload} />)}
    {open && !teamId && report.type !== 'general-feedback' && <FeedbackCredits reportId={reportId} readOnly={report.status === 'closed' || report.milestone?.state === 'delivered'} />}
    {report.milestone && <ProposalMilestone milestone={report.milestone} />}
    {teamId && report.issueNumber && <p>GitHub issue #{report.issueNumber}</p>}
    {report.proposalId && <p>{hubOrigin
      ? <a href={new URL('/proposals#proposal-' + report.proposalId, hubOrigin).href} target="_blank" rel="noopener noreferrer">View proposal</a>
      : 'Proposal published.'}</p>}
    {problem && <p role="alert">{problem}</p>}
  </details>;
}
