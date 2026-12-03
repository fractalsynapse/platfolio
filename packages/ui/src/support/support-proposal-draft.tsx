import * as React from 'react';
import type { SupportDraft } from '@platfolio/api-contract/generated/types';
import { useCommand } from '../sdk/use-operation.ts';

export function SupportProposalDraft({ teamId, reportId, draft, reload }: {
  teamId: string; reportId: string; draft?: SupportDraft; reload: () => void;
}) {
  const publish = useCommand('publishSupportProposal');
  const [title, setTitle] = React.useState(draft?.title ?? '');
  const [summary, setSummary] = React.useState(draft?.summary ?? '');
  const [issueTitle, setIssueTitle] = React.useState(draft?.issueTitle ?? '');
  const [issueBody, setIssueBody] = React.useState(draft?.issueBody ?? '');
  const [issueChoice, setIssueChoice] = React.useState(draft?.issueNumber ? 'existing' : 'automatic');
  const [issueNumber, setIssueNumber] = React.useState(draft?.issueNumber?.toString() ?? '');
  const [problem, setProblem] = React.useState('');
  const [pending, setPending] = React.useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setProblem('');
    const result = await publish({ params: { teamId, reportId }, body: { title, summary,
      ...(draft ? { draftId: draft.id, draftRevision: draft.revision, issueTitle, issueBody } : {}),
      ...(issueChoice === 'existing' ? { issueNumber: Number(issueNumber) } : {}),
      ...(issueChoice === 'distinct' ? { distinct: true as const } : {}),
    } });
    setPending(false);
    if (!result.ok) return setProblem(result.error.message);
    reload();
  }

  if (draft && (draft.state === 'approved' || draft.state === 'publishing' || draft.state === 'published')) {
    return <p role="status">{draft.problem ?? (draft.state === 'published' ? 'Proposal published.' : 'Approved. The support worker will publish this proposal.')}</p>;
  }
  return <form className="ui-support-form" onSubmit={submit}>
    <h3>{draft ? 'Review support draft' : 'Publish a proposal'}</h3>
    {draft && <>
      <p>{draft.kind} · {draft.priority} priority · {draft.relatedCount} reports</p>
      <p>{draft.rationale}</p>
      {draft.problem && <p role="status">{draft.problem}</p>}
      <label>GitHub issue title<input required maxLength={160} value={issueTitle} onChange={event => setIssueTitle(event.target.value)} /></label>
      <label>GitHub issue body<textarea required maxLength={4000} value={issueBody} onChange={event => setIssueBody(event.target.value)} /></label>
    </>}
    <label>Public title<input required maxLength={160} value={title} onChange={event => setTitle(event.target.value)} /></label>
    <label>Public proposal summary<textarea required maxLength={2000} value={summary} onChange={event => setSummary(event.target.value)} /></label>
    {draft && <>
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
    <button disabled={pending} type="submit">{draft ? 'Approve issue and proposal' : 'Publish to hub'}</button>
    {problem && <p role="alert">{problem}</p>}
  </form>;
}
