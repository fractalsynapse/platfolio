import * as React from 'react';
import { useOperation } from '../sdk/use-operation.ts';
import { ProposalReviewQueue } from './proposal-review-queue.tsx';
import { ReportList } from './report-list.tsx';
import { SupportWorkerPanel } from './support-worker-panel.tsx';

export function TeamFeedback({ teamId }: { teamId: string }) {
  const params = React.useMemo(() => ({ teamId }), [teamId]);
  const { state, reload } = useOperation('listTeamSupportReports', { params });
  if (state.status === 'failed' && state.error.status === 404) return null;
  return <section className="ui-workspace-panel" aria-label="Support inbox">
    <h2>Support inbox</h2>
    <SupportWorkerPanel teamId={teamId} />
    <ProposalReviewQueue key={teamId} teamId={teamId} />
    <ReportList state={state} reload={reload} teamId={teamId} />
  </section>;
}
