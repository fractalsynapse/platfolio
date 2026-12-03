import * as React from 'react';
import type { ProposalBallotInput, ProposalRanking } from '@platfolio/api-contract/generated/types';
import { ProposalMilestone } from './proposal-milestone.tsx';
import { ageLabel, useClock } from '../components/freshness.ts';
import { useCommand, useOperation } from '../sdk/use-operation.ts';

const noParams = {};
type Decision = NonNullable<ProposalRanking['proposals'][number]['reviewStatus']>['decision'];

export const proposalDecisionLabels: Record<Decision, string> = {
  'clarification-requested': 'Clarification requested',
  accepted: 'Accepted',
  deferred: 'Deferred',
  declined: 'Declined',
  'changes-requested': 'Changes requested',
};

export const priorityCreditLabel = (total: number) => `${total} ${total === 1 ? 'credit' : 'credits'}`;
export const proposalSupporterLabel = (total: number) => `${total} ${total === 1 ? 'supporter' : 'supporters'}`;

export function ProposalVoting({ canVote }: { canVote: boolean }) {
  const ranking = useOperation('listProposalRanking', { params: noParams, anonymous: true });
  const personal = useOperation('getPersonalProposalBallot', { params: noParams, enabled: canVote });
  const teams = useOperation('listTeams', { params: noParams, enabled: canVote });
  const [actingTeam, setActingTeam] = React.useState('');
  const teamParams = React.useMemo(() => ({ teamId: actingTeam }), [actingTeam]);
  const team = useOperation('getTeamProposalBallot', { params: teamParams, enabled: !!actingTeam });
  const savePersonal = useCommand('putPersonalProposalBallot');
  const saveTeam = useCommand('putTeamProposalBallot');
  const [draft, setDraft] = React.useState<ProposalBallotInput>();
  const [pending, setPending] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const clock = useClock();
  const ballot = actingTeam ? team : personal;
  const current = ballot.state.status === 'loaded' && (!actingTeam || ballot.state.params.teamId === actingTeam)
    ? ballot.state.data : undefined;
  const available = current?.available ?? 0;
  const stored = current?.allocations ?? [];
  const teamCycleDiffers = !!actingTeam && current && ranking.state.status === 'loaded' &&
    current.cycleStart !== ranking.state.data.cycleStart;
  const editing = draft?.allocations ?? stored;
  const selected = (id: string) => editing.find(item => item.proposalId === id)?.credits ?? 0;
  const balance = available + stored.reduce((sum, item) => sum + item.credits, 0) - editing.reduce((sum, item) => sum + item.credits, 0);

  function edit(id: string, credits: number) {
    if (!current || !Number.isSafeInteger(credits) || credits < 0 || credits > current.capacity) return;
    setMessage('');
    setDraft({
      cycleStart: draft?.cycleStart ?? current.cycleStart,
      revision: draft?.revision ?? current.revision,
      allocations: [...editing.filter(item => item.proposalId !== id), ...(credits > 0 ? [{ proposalId: id, credits }] : [])],
    });
  }

  async function save() {
    if (!draft || balance < 0 || pending) return;
    setPending(true);
    setMessage('');
    const result = await (actingTeam ? saveTeam({ params: teamParams, body: draft }) : savePersonal({ params: noParams, body: draft }));
    setPending(false);
    if (!result.ok) return setMessage(result.error.message);
    ballot.acceptConfirmed(result.value);
    ranking.reload();
    setDraft(undefined);
    setMessage('Votes saved.');
  }

  return <section className="ui-support-form" aria-label="Proposal voting">
    {ranking.state.status === 'pending' && <p role="status">Loading proposals…</p>}
    {ranking.state.status === 'failed' && <p>Couldn’t load the ranking. <button type="button" onClick={ranking.reload}>Try again</button></p>}
    {ranking.state.status === 'loaded' && <>
      <small>{ageLabel(ranking.state.freshness, clock().toISOString()).text}</small>
      {canVote && !actingTeam && personal.state.status === 'failed' && <p>Couldn’t load your ballot. <button type="button" onClick={personal.reload}>Try again</button></p>}
      {teams.state.status === 'loaded' && teams.state.data.some(item => item.role === 'owner') &&
        <label>Voting as
          <select value={actingTeam} disabled={pending} onChange={event => { setActingTeam(event.currentTarget.value); setDraft(undefined); setMessage(''); }}>
            <option value="">My account</option>
            {teams.state.data.filter(item => item.role === 'owner').map(item => <option key={item.teamId} value={item.teamId}>{item.name}</option>)}
          </select>
        </label>}
      {current && <p>{current.capacity === 0 ? 'This team has no paid credits this month.' :
        <>Credits remaining <strong>{balance}</strong> · Month ends <time dateTime={current.cycleEnd}>{current.cycleEnd.slice(0, 10)} UTC</time></>}</p>}
      {teamCycleDiffers && <p>This ballot starts on {current.cycleStart.slice(0, 10)} UTC. The totals below show only this team's saved votes for that month.</p>}
      {actingTeam && ballot.state.status === 'failed' && <p>Couldn’t load the team ballot. <button type="button" onClick={ballot.reload}>Try again</button></p>}
      {ranking.state.data.proposals.length === 0 && <p>No proposals have been published yet.</p>}
      <form className="ui-support-form" onSubmit={event => { event.preventDefault(); void save(); }}>
        {ranking.state.data.proposals.map((proposal, index) => {
          const decision = proposal.reviewStatus?.decision;
          const closed = decision === 'accepted' || decision === 'declined';
          return <article key={proposal.id} id={'proposal-' + proposal.id} className="ui-support-report">
            <h4>{proposal.title}</h4>
            <p className="ui-support-message">{proposal.summary}</p>
            {teamCycleDiffers
              ? <p>Team vote · {priorityCreditLabel(stored.find(row => row.proposalId === proposal.id)?.credits ?? 0)} · {decision ? proposalDecisionLabels[decision] : 'Proposed'}</p>
              : <p>{closed ? '' : `Rank ${index + 1} · `}{priorityCreditLabel(proposal.credits)} · {proposalSupporterLabel(proposal.supporters)} · {decision ? proposalDecisionLabels[decision] : 'Proposed'}</p>}
            {!teamCycleDiffers && !!proposal.feedbackCredits && <p>{priorityCreditLabel(proposal.feedbackCredits)} from feedback</p>}
            {proposal.milestone && <ProposalMilestone milestone={proposal.milestone} />}
            {proposal.reviewStatus?.explanation && <p className="ui-support-message">{proposal.reviewStatus.explanation}</p>}
            {!!current?.capacity && (!closed || selected(proposal.id) > 0) && <label>Credits for {proposal.title}
              <input type="number" min={0} max={closed ? stored.find(row => row.proposalId === proposal.id)?.credits ?? 0 : current.capacity}
                disabled={pending} value={selected(proposal.id)}
                onChange={event => edit(proposal.id, Number(event.currentTarget.value))} />
            </label>}
          </article>;
        })}
        {!!current?.capacity && ranking.state.data.proposals.length > 0 && <>
          <button type="submit" disabled={!draft || pending || balance < 0}>Save votes</button>
          {draft && <button type="button" disabled={pending} onClick={() => { setDraft(undefined); setMessage(''); ballot.reload(); }}>Reset edits</button>}
          {balance < 0 && <p role="status">Move or remove credits to fit your budget.</p>}
        </>}
        {message && <p role="status">{message}</p>}
      </form>
    </>}
  </section>;
}
