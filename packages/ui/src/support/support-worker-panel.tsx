import * as React from 'react';
import type { SupportWorkerLogin } from '@platfolio/api-contract/generated/types';
import { useCommand, useOperation } from '../sdk/use-operation.ts';
import { AgentConfiguration } from './agent-configuration.tsx';

export function SupportWorkerPanel({ teamId }: { teamId: string }) {
  const params = React.useMemo(() => ({ teamId }), [teamId]);
  const { state, reload } = useOperation('getTeamSupportWorker', { params });
  const connect = useCommand('connectTeamSupportWorker');
  const [device, setDevice] = React.useState<SupportWorkerLogin>();
  const [problem, setProblem] = React.useState('');
  const [pending, setPending] = React.useState(false);
  if (state.status === 'failed' && state.error.status === 404) return null;

  async function signIn() {
    setPending(true);
    setProblem('');
    const result = await connect({ params });
    setPending(false);
    if (!result.ok) return setProblem(result.error.message);
    setDevice(result.value);
    reload();
  }

  const status = state.status === 'loaded' ? state.data : undefined;
  return <section aria-label="Support worker">
    <h3>Support worker</h3>
    {state.status === 'failed' && <p role="status">Couldn’t check the worker. <button type="button" onClick={reload}>Try again</button></p>}
    {status && <p role="status">{({
      disconnected: 'Connect Codex to begin triage.', idle: 'Connected and waiting for feedback.',
      working: 'Processing the support backlog.', degraded: 'The worker needs attention.',
    })[status.state]} {status.lastRunAt && <time dateTime={status.lastRunAt}>Last checked {new Date(status.lastRunAt).toLocaleString()}</time>}</p>}
    {status?.state === 'disconnected' && <>
      <button type="button" disabled={pending} onClick={() => void signIn()}>Connect Codex</button>
      {device && <p>Open <a href={device.verificationUrl} target="_blank" rel="noopener noreferrer">OpenAI device authorization</a> and enter <code>{device.userCode}</code>.</p>}
    </>}
    {problem && <p role="alert">{problem}</p>}
    <AgentConfiguration key={teamId} teamId={teamId} />
    {status?.repositoryReviews && status.repositoryReviews.length > 0 && <details>
      <summary>GitHub issue triage</summary>
      <ul>{status.repositoryReviews.map(issue => <li key={issue.issueNumber}>
        <strong>#{issue.issueNumber} {issue.title}</strong>
        <p>{issue.open ? 'Open' : 'Closed'} · {issue.priority} priority. {issue.rationale}</p>
      </li>)}</ul>
    </details>}
    {status?.templateDrafts?.map(draft => <details key={draft.kind}>
      <summary>{draft.kind === 'issue' ? 'Issue template draft' : 'Pull request template draft'}</summary>
      <p>{draft.reason}</p>
      <pre className="ui-support-message">{draft.markdown}</pre>
    </details>)}
  </section>;
}
