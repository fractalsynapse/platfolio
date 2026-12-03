import * as React from 'react';
import type { ProposalReviewInput, ProposalReviewQueue as Queue } from '@platfolio/api-contract/generated/types';
import { ProposalDeliveryPanel } from './proposal-delivery-panel.tsx';
import { ageLabel, useClock } from '../components/freshness.ts';
import { useCommand, useOperation } from '../sdk/use-operation.ts';
import { priorityCreditLabel, proposalDecisionLabels, proposalSupporterLabel } from './proposal-voting.tsx';

type Row = Queue['proposals'][number];
const reviewFields = { feasibility: 'Feasibility', cost: 'Cost', risk: 'Risk', scope: 'Scope' } as const;

export function ProposalReviewQueue({ teamId }: { teamId: string }) {
  const params = React.useMemo(() => ({ teamId }), [teamId]);
  const { state, reload, acceptConfirmed } = useOperation('listProposalReviewQueue', { params });
  const save = useCommand('putProposalReview');
  const sync = useCommand('syncProposalReview');
  const [open, setOpen] = React.useState<Set<string>>(() => new Set());
  const [pending, setPending] = React.useState('');
  const [notice, setNotice] = React.useState<{ id: string; message: string }>();
  const clock = useClock();
  if (state.status === 'failed' && state.error.status === 404) return null;

  async function submit(event: React.FormEvent<HTMLFormElement>, proposal: Row, cycleStart: string, rank: number) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const decision = String(fields.get('decision')) as ProposalReviewInput['decision'];
    const explanation = String(fields.get('explanation')).trim();
    const body = { revision: proposal.localReview?.revision ?? 0, decision,
      feasibility: String(fields.get('feasibility')), cost: String(fields.get('cost')),
      risk: String(fields.get('risk')), scope: String(fields.get('scope')),
      snapshot: { cycleStart, credits: proposal.credits, supporters: proposal.supporters, rank },
      ...(explanation ? { explanation } : {}) };
    setPending(proposal.id);
    const result = await save({ params: { teamId, proposalId: proposal.id }, body });
    setPending('');
    if (result.ok) acceptConfirmed(result.value);
    const updated = result.ok ? result.value.proposals.find(row => row.id === proposal.id) : undefined;
    setNotice({ id: proposal.id, message: !result.ok ? result.error.message :
      updated?.reviewStatus?.revision === updated?.localReview?.revision ? 'Review saved and status published.' : 'Review saved on this spoke. The public status is pending.' });
  }

  async function retry(proposal: Row) {
    setPending(proposal.id);
    const result = await sync({ params: { teamId, proposalId: proposal.id } });
    setPending('');
    if (result.ok) acceptConfirmed(result.value);
    const updated = result.ok ? result.value.proposals.find(row => row.id === proposal.id) : undefined;
    setNotice({ id: proposal.id, message: !result.ok ? result.error.message :
      updated?.reviewStatus?.revision === updated?.localReview?.revision ? 'Public status published.' : 'Public status is still pending. Try again shortly.' });
  }

  const cycleStart = state.status === 'loaded' ? state.data.cycleStart : '';
  return <section className="ui-support-form" aria-label="Technical review queue">
    <h3>Technical review queue</h3>
    {state.status === 'pending' && <p role="status">Loading the hub ranking…</p>}
    {state.status === 'failed' && <p>Couldn’t load the hub ranking. <button type="button" onClick={reload}>Try again</button></p>}
    {state.status === 'loaded' && <>
      <small>{ageLabel(state.freshness, clock().toISOString()).text}</small>
      {state.data.proposals.length === 0 && <p>No proposals to review yet.</p>}
      {state.data.proposals.map((proposal, index) => {
        const prior = proposal.localReview;
        const waiting = !!prior && prior.revision > (proposal.reviewStatus?.revision ?? 0);
        const decision = prior?.decision ?? proposal.reviewStatus?.decision;
        return <details className="ui-support-report" key={proposal.id} onToggle={event => {
          const expanded = event.currentTarget.open;
          setOpen(current => {
            const next = new Set(current);
            if (expanded) next.add(proposal.id);
            else next.delete(proposal.id);
            return next;
          });
        }}>
          <summary>{index + 1}. {proposal.title} · {priorityCreditLabel(proposal.credits)} · {proposalSupporterLabel(proposal.supporters)} · {decision ? proposalDecisionLabels[decision] : 'Awaiting review'}</summary>
          <p className="ui-support-message">{proposal.summary}</p>
          {prior && <p>Last review considered rank {prior.snapshot.rank}, {priorityCreditLabel(prior.snapshot.credits)} and {proposalSupporterLabel(prior.snapshot.supporters)}
            {' '}in the month starting {prior.snapshot.cycleStart.slice(0, 10)} UTC.</p>}
          {waiting && <p>Public status pending. <button type="button" disabled={!!pending} onClick={() => void retry(proposal)}>Retry publishing status</button></p>}
          <form key={prior?.revision ?? 0} className="ui-support-form" onSubmit={event => void submit(event, proposal, cycleStart, index + 1)}>
            <label>Decision
              <select name="decision" defaultValue={prior?.decision ?? 'deferred'}>
                {Object.entries(proposalDecisionLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            {Object.entries(reviewFields).map(([key, label]) => <label key={key}>{label} (private)
              <textarea name={key} required rows={2} maxLength={2000} defaultValue={prior?.[key as keyof typeof reviewFields]} />
            </label>)}
            <label>Public explanation (optional)<textarea name="explanation" rows={2} maxLength={500} defaultValue={prior?.explanation} /></label>
            <button type="submit" disabled={!!pending || waiting}>Save technical review</button>
          </form>
          {open.has(proposal.id) && (prior?.decision === 'accepted' || proposal.milestone) &&
            <ProposalDeliveryPanel teamId={teamId} proposalId={proposal.id} />}
          {notice?.id === proposal.id && <p role="status">{notice.message}</p>}
        </details>;
      })}
    </>}
  </section>;
}
