import * as React from 'react';
import type { State } from '../sdk/transport.ts';
import { ageLabel, useClock } from '../components/freshness.ts';
import { Report } from './support-report.tsx';

type ReportListState = State<'listMySupportReports'> | State<'listTeamSupportReports'>;
export function ReportList({ state, reload, teamId, hubOrigin }: { state: ReportListState; reload: () => void; teamId?: string; hubOrigin?: string }) {
  const clock = useClock();
  const [closed, setClosed] = React.useState(false);
  if (state.status === 'failed') return <p role="status">Couldn’t load feedback. <button type="button" onClick={reload}>Try again</button></p>;
  if (state.status !== 'loaded') return <p role="status">Checking feedback…</p>;
  const reports = teamId ? state.data.filter(report => (report.status === 'closed') === closed) : state.data;
  return <>
    <small>{ageLabel(state.freshness, clock().toISOString()).text}</small>
    {teamId && <div className="ui-support-tabs" aria-label="Inbox sections">
      <button type="button" aria-pressed={!closed} onClick={() => setClosed(false)}>Open</button>
      <button type="button" aria-pressed={closed} onClick={() => setClosed(true)}>Closed</button>
    </div>}
    {reports.length === 0 && <p>{teamId ? 'There is no feedback in this view.' : 'You haven’t submitted feedback yet.'}</p>}
    {reports.map(report => <Report key={report.id} report={report} reload={reload} {...(teamId ? { teamId } : {})}
      {...(hubOrigin ? { hubOrigin } : {})} />)}
  </>;
}
