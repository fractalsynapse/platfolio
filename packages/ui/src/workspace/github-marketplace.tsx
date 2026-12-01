import * as React from 'react';
import type { RequestBodyOf, SuccessOf } from '@platfolio/api-contract/generated/types';
import { useCommand } from '../sdk/use-operation.ts';
import { WorkspaceAction } from './workspace-action.tsx';
import { WorkspaceField } from './workspace-field.tsx';
import { WorkspacePanel } from './workspace-panel.tsx';

export function GitHubMarketplace({ teamId }: { readonly teamId: string }) {
  const approve = useCommand('prepareSpokeMarketplaceRelease');
  const [pending, setPending] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [approval, setApproval] = React.useState<SuccessOf<'prepareSpokeMarketplaceRelease'>>();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    const value = (name: string) => String(fields.get(name) ?? '').trim();
    const body: RequestBodyOf<'prepareSpokeMarketplaceRelease'> = {
      repository: value('repository'), repositoryId: value('repositoryId'), branch: value('branch'), commit: value('commit'),
      platform: { title: value('title'), slug: value('slug'), variant: value('variant') === 'shared-service' ? 'shared-service' : 'hosted-application' },
      version: value('version'), spokeDigest: value('spokeDigest'), offer: value('offer') === 'maintenance' ? 'maintenance' : 'free',
    };
    setPending(true);
    setMessage('');
    setApproval(undefined);
    try {
      const result = await approve({ params: { teamId }, body });
      if (result.ok) setApproval(result.value);
      else setMessage(result.error.status === 404 ? 'CI publishing is unavailable on this hub.' : result.error.message);
    } finally { setPending(false); }
  }

  return <WorkspacePanel title="Approve a release from spoke CI">
    <p>Push your image to the spoke registry first. Approve its digest and the exact commit of your publishing workflow. Then run that workflow in your repository.</p>
    <form className="ui-workspace-form" onSubmit={(event) => void submit(event)}>
      <WorkspaceField id="publishing-repository" label="GitHub repository">
        <input id="publishing-repository" name="repository" placeholder="owner/repository" maxLength={200} required disabled={pending} />
      </WorkspaceField>
      <WorkspaceField id="publishing-repository-id" label="GitHub repository ID">
        <input id="publishing-repository-id" name="repositoryId" inputMode="numeric" pattern="[1-9][0-9]{0,19}" required disabled={pending} />
      </WorkspaceField>
      <WorkspaceField id="publishing-branch" label="Workflow branch">
        <input id="publishing-branch" name="branch" defaultValue="main" maxLength={128} required disabled={pending} />
      </WorkspaceField>
      <WorkspaceField id="publishing-commit" label="Workflow commit">
        <input id="publishing-commit" name="commit" pattern="[a-f0-9]{40}" required disabled={pending} />
      </WorkspaceField>
      <WorkspaceField id="publishing-title" label="Marketplace title">
        <input id="publishing-title" name="title" maxLength={120} required disabled={pending} />
      </WorkspaceField>
      <WorkspaceField id="publishing-slug" label="Listing slug">
        <input id="publishing-slug" name="slug" pattern={'[a-z0-9]+(\\x2d[a-z0-9]+)*'} maxLength={80} required disabled={pending} />
      </WorkspaceField>
      <WorkspaceField id="publishing-variant" label="Platform type">
        <select id="publishing-variant" name="variant" disabled={pending}><option value="hosted-application">Hosted application</option><option value="shared-service">Shared service</option></select>
      </WorkspaceField>
      <WorkspaceField id="publishing-version" label="Version">
        <input id="publishing-version" name="version" placeholder="1.0.0" pattern="(0|[1-9][0-9]*)[.](0|[1-9][0-9]*)[.](0|[1-9][0-9]*)" required disabled={pending} />
      </WorkspaceField>
      <WorkspaceField id="publishing-digest" label="Spoke image digest">
        <input id="publishing-digest" name="spokeDigest" pattern="sha256:[a-f0-9]{64}" required disabled={pending} />
      </WorkspaceField>
      <WorkspaceField id="publishing-offer" label="Availability">
        <select id="publishing-offer" name="offer" disabled={pending}><option value="free">Free</option><option value="maintenance">Maintenance required</option></select>
      </WorkspaceField>
      <WorkspaceAction type="submit" variant="primary" disabled={pending}>{pending ? 'Approving…' : 'Approve release'}</WorkspaceAction>
    </form>
    {message && <p role="status">{message}</p>}
    {approval && <>
      <p role="status">Release approved until <time dateTime={approval.expiresAt}>{new Date(approval.expiresAt).toLocaleString()}</time>.</p>
      <p><a href={approval.actionsUrl} target="_blank" rel="noreferrer">Open the publishing workflow</a>, choose the approved branch, and paste this value into the Release approval field.</p>
      <WorkspaceField id="publishing-approval" label="Release approval">
        <textarea id="publishing-approval" readOnly value={JSON.stringify(approval.release)} rows={4} />
      </WorkspaceField>
    </>}
  </WorkspacePanel>;
}
