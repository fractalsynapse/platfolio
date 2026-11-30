import * as React from 'react';
import type { RequestBodyOf } from '@platfolio/api-contract/generated/types';
import { ageLabel, useClock } from '../components/freshness.ts';
import { useCommand, useOperation } from '../sdk/use-operation.ts';
import { OperationState } from './operation-state.tsx';
import { WorkspaceAction } from './workspace-action.tsx';
import { WorkspacePanel } from './workspace-panel.tsx';

type Release = RequestBodyOf<'startGitHubMarketplaceRelease'>;

export function GitHubMarketplace({ teamId }: { readonly teamId: string }) {
  const params = React.useMemo(() => ({ teamId }), [teamId]);
  const connection = useOperation('getGitHubPublishing', { params, key: 'marketplace-github-' + teamId });
  const authorize = useCommand('beginGitHubPublishing');
  const publish = useCommand('startGitHubMarketplaceRelease');
  const [repositoryId, select] = React.useState('');
  const [title, setTitle] = React.useState('');
  const [slug, setSlug] = React.useState('');
  const [version, setVersion] = React.useState('');
  const [spokeDigest, setSpokeDigest] = React.useState('');
  const [variant, setVariant] = React.useState<Release['platform']['variant']>('hosted-application');
  const [offer, setOffer] = React.useState<Release['offer']>('free');
  const [pending, setPending] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [actionsUrl, setActionsUrl] = React.useState('');
  const clock = useClock();

  async function connect() {
    setPending(true);
    setMessage('');
    try {
      const result = await authorize({ params });
      if (!result.ok) { setMessage(result.error.message); return; }
      const url = new URL(result.value.authorizationUrl);
      if (url.origin !== 'https://github.com' || url.pathname !== '/login/oauth/authorize') {
        setMessage('The GitHub authorization link is invalid. Try authorizing the app again.');
        return;
      }
      globalThis.location.assign(url.href);
    } finally { setPending(false); }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage('');
    setActionsUrl('');
    try {
      const result = await publish({ params, body: {
        repositoryId, platform: { title, slug, variant }, version, offer, ...(spokeDigest ? { spokeDigest } : {}),
      } });
      if (!result.ok) setMessage(result.error.message);
      else {
        setMessage('GitHub accepted the request. The release appears in the marketplace after the workflow publishes it.');
        setActionsUrl(result.value.actionsUrl);
      }
    } finally { setPending(false); }
  }

  if (connection.state.status === 'failed' && connection.state.error.status === 404) return null;
  return <WorkspacePanel title="Publish from GitHub">
    <OperationState status={connection.state.status} pending="Checking GitHub App access…"
      failed="Couldn’t check GitHub access. Authorize the app again or reload this section." retry={connection.reload}>
      {connection.state.status === 'loaded' && <>
        {connection.state.data.repositories.length === 0
          ? <>
            <p>Install the Platfolio GitHub App on the repository you want to publish, then authorize access. GitHub Actions builds the release in your GitHub account.</p>
            <p><a href={connection.state.data.installUrl} target="_blank" rel="noreferrer">Install or manage the GitHub App</a></p>
          </>
          : <form className="ui-workspace-form" onSubmit={(event) => void submit(event)}>
            <p>Choose a repository with the Platfolio publishing workflow. The workflow uses the deployment files from its default branch.</p>
            <label>Repository<select value={repositoryId} onChange={(event) => select(event.currentTarget.value)} required>
              <option value="">Choose a repository</option>
              {connection.state.data.repositories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select></label>
            <label>Marketplace title<input value={title} onChange={(event) => setTitle(event.currentTarget.value)} maxLength={120} required /></label>
            <label>Listing slug<input value={slug} onChange={(event) => setSlug(event.currentTarget.value)}
              pattern="[a-z0-9]+(\x2d[a-z0-9]+)*" maxLength={80} required /></label>
            <label>Platform type<select value={variant} onChange={(event) => setVariant(event.currentTarget.value === 'shared-service' ? 'shared-service' : 'hosted-application')}>
              <option value="hosted-application">Hosted application</option>
              <option value="shared-service">Shared service</option>
            </select></label>
            <label>Version<input value={version} onChange={(event) => setVersion(event.currentTarget.value)}
              placeholder="1.0.0" pattern="(0|[1-9][0-9]*)[.](0|[1-9][0-9]*)[.](0|[1-9][0-9]*)" required /></label>
            <label>Private spoke image digest (optional)<input value={spokeDigest}
              onChange={(event) => setSpokeDigest(event.currentTarget.value.trim())} pattern="sha256:[a-f0-9]{64}" /></label>
            <p>Enter a digest to publish an image your CI already pushed to the spoke. Leave it blank to build from the default branch.</p>
            <label>Availability<select value={offer} onChange={(event) => setOffer(event.currentTarget.value === 'maintenance' ? 'maintenance' : 'free')}>
              <option value="free">Free</option>
              <option value="maintenance">Maintenance required</option>
            </select></label>
            <WorkspaceAction type="submit" variant="primary" disabled={pending}>
              {pending ? 'Submitting…' : 'Publish from GitHub'}
            </WorkspaceAction>
          </form>}
        <p><WorkspaceAction type="button" variant="secondary" disabled={pending} onClick={() => void connect()}>Authorize GitHub App</WorkspaceAction></p>
        <p className="ui-workspace-meta">{ageLabel(connection.state.freshness, clock().toISOString()).text}</p>
      </>}
    </OperationState>
    {message && <p role="status">{message} {actionsUrl && <a href={actionsUrl} target="_blank" rel="noreferrer">View GitHub Actions</a>}</p>}
  </WorkspacePanel>;
}
