import * as React from 'react';
import { ageLabel, useClock } from '../components/freshness.ts';
import { useOperation } from '../sdk/use-operation.ts';
import { supportFrameSandbox, supportFrameUrl } from './bridge.ts';
import { SupportBrowserContext } from './support-browser.ts';

const params = {};
export function SupportHubPanel({ publicPage = false }: { publicPage?: boolean } = {}) {
  const browser = React.useContext(SupportBrowserContext);
  const project = useOperation('getSupportProject', { params, anonymous: true });
  const proposals = useOperation('listSupportProposals', { params, anonymous: true, enabled: project.state.status === 'loaded' });
  const [origin, setOrigin] = React.useState('');
  const [message, setMessage] = React.useState('');
  const clock = useClock();
  if (project.state.status !== 'loaded' || project.state.data.role !== 'hub') {
    return publicPage ? <p role="status">{project.state.status === 'pending' ? 'Checking proposals…' : 'Proposals are unavailable.'}</p> : null;
  }
  const config = project.state.data;
  const embedOrigin = origin || config.allowedOrigins[0]!;
  const code = `<iframe title="Platfolio feedback" src="${supportFrameUrl(config.intakeOrigin, embedOrigin).replaceAll('&', '&amp;')}" width="100%" height="640" referrerpolicy="no-referrer" sandbox="${supportFrameSandbox}"></iframe>`;
  const copy = () => void (browser?.copy(code) ?? Promise.reject()).then(
    () => setMessage('Embed code copied.'),
    () => setMessage('Select and copy the embed code below.'),
  );
  return <section className="ui-workspace-panel ui-support-form" aria-label="Feedback project">
    {!publicPage && <><h2>{config.title} feedback</h2>
    <label>Website that will embed feedback
      <select value={embedOrigin} onChange={event => { setOrigin(event.target.value); setMessage(''); }}>
        {config.allowedOrigins.map(allowed => <option key={allowed}>{allowed}</option>)}
      </select>
    </label>
    <label>Embed code<textarea readOnly value={code} rows={3} /></label>
    <button type="button" onClick={copy}>Copy iframe code</button>
    {message && <p role="status">{message}</p>}
    <h3>Proposals</h3></>}
    {proposals.state.status === 'failed' && <p role="status">Couldn’t load proposals. <button type="button" onClick={proposals.reload}>Try again</button></p>}
    {proposals.state.status === 'loaded' && <>
      <small>{ageLabel(proposals.state.freshness, clock().toISOString()).text}</small>
      {proposals.state.data.length === 0 && <p>No proposals have been published yet.</p>}
      {proposals.state.data.map(proposal => <article key={proposal.id} id={'proposal-' + proposal.id} className="ui-support-report">
        <h4>{proposal.title}</h4><p className="ui-support-message">{proposal.summary}</p><p>Proposed</p>
      </article>)}
    </>}
  </section>;
}
