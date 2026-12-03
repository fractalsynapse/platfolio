import * as React from 'react';
import { useCommand, useOperation } from '../sdk/use-operation.ts';

export function AgentConfiguration({ teamId }: { teamId: string }) {
  const params = React.useMemo(() => ({ teamId }), [teamId]);
  const { state, reload } = useOperation('getTeamAgentConfiguration', { params });
  const save = useCommand('saveTeamAgentConfiguration');
  const [edit, setEdit] = React.useState<{ yaml: string; revision: number }>();
  const [message, setMessage] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const config = state.status === 'loaded' ? state.data : undefined;
  if (state.status === 'failed' && state.error.status === 404) return null;

  async function submit() {
    if (!edit) return;
    setPending(true);
    setMessage('');
    const result = await save({ params, body: edit });
    setPending(false);
    if (!result.ok) return setMessage(result.error.message);
    setEdit(undefined);
    setMessage('Agent configuration saved.');
    reload();
  }

  return <details>
    <summary>Agent configuration</summary>
    {state.status === 'failed' && <p>Couldn’t open the agent configuration. <button type="button" onClick={reload}>Retry</button></p>}
    {config && <>
      <p>{config.runs.filter(run => run.status === 'running').length} running · {config.concurrency} concurrent runs allowed</p>
      <form onSubmit={event => { event.preventDefault(); void submit(); }}>
        <label>Agent YAML
          <textarea spellCheck={false} maxLength={24000} rows={18} value={edit?.yaml ?? config.yaml}
            onChange={event => setEdit({ yaml: event.target.value, revision: edit?.revision ?? config.revision })} />
        </label>
        <p>Choose only the capabilities listed below. Keep credentials and private report details out of the YAML.</p>
        <button type="submit" disabled={!edit || pending}>Save agents</button>{' '}
        <button type="button" disabled={pending} onClick={() => { setEdit(undefined); setMessage(''); reload(); }}>Reload saved settings</button>
        {message && <p role="status">{message}</p>}
      </form>
      <details>
        <summary>Available sources and tools</summary>
        <ul>{config.sources.map(source => <li key={source.name}><code>{source.name}</code>
          {source.filters.length > 0 && <> · Filters {source.filters.join(', ')}</>}</li>)}</ul>
        <ul>{config.tools.map(tool => <li key={tool.name}><code>{tool.name}</code> · {tool.description}</li>)}</ul>
      </details>
      <details>
        <summary>Recent agent runs</summary>
        {config.runs.length === 0 ? <p>There are no recorded runs yet.</p> : <ul>{config.runs.map(run =>
          <li key={run.id}>{run.agent} · {run.source} · {({
            running: 'Running', saved: 'Saved', 'no-decision': 'No decision saved', retry: 'Waiting to retry',
            failed: 'Failed', interrupted: 'Interrupted',
          })[run.status]} · {run.calls} tool calls · {run.decisions} decisions ·{' '}
            Started <time dateTime={run.startedAt}>{new Date(run.startedAt).toLocaleString()}</time>
            {run.finishedAt && <> · Finished <time dateTime={run.finishedAt}>{new Date(run.finishedAt).toLocaleString()}</time></>}
          </li>)}</ul>}
        <button type="button" onClick={reload}>Refresh runs</button>
      </details>
    </>}
  </details>;
}
