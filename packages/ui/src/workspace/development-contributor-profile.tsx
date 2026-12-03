import * as React from 'react';
import type { DevelopmentContributorCard, RequestBodyOf, TeamDevelopmentSubscription } from '@platfolio/api-contract/generated/types';
import { useCommand } from '../sdk/use-operation.ts';
import { DevelopmentContributor } from './development-contributor.tsx';
import { WorkspaceAction } from './workspace-action.tsx';
import { WorkspaceField } from './workspace-field.tsx';
import { WorkspacePanel } from './workspace-panel.tsx';

export function ContributorProfile({ teamId, record, onSaved }: {
  readonly teamId: string;
  readonly record: TeamDevelopmentSubscription;
  readonly onSaved: () => void;
}) {
  const put = useCommand('putDevelopmentContributor');
  const [description, setDescription] = React.useState(record.profile?.description ?? '');
  const [logoUrl, setLogoUrl] = React.useState(record.profile?.logoUrl ?? '');
  const [preview, setPreview] = React.useState<DevelopmentContributorCard>();
  const [pending, setPending] = React.useState(false);
  const [message, setMessage] = React.useState('');

  function edit(callback: () => void) {
    callback();
    setPreview(undefined);
    setMessage('');
  }

  async function submit(action: RequestBodyOf<'putDevelopmentContributor'>['action']) {
    setPending(true);
    try {
      const result = await put({ params: { teamId }, body: { action, profile: action === 'withdraw' ? { description: '' } :
        { description, ...(logoUrl.trim() ? { logoUrl: logoUrl.trim() } : {}) } } });
      if (!result.ok) { setMessage(result.error.message); return; }
      setPreview(result.value.card);
      setMessage(action === 'withdraw' ? 'Your team’s public profile was removed.'
        : action === 'publish' ? 'Your team opted in.' : result.value.card
          ? `Preview · Rank ${result.value.card.rank} · Level ${result.value.card.level}` : 'A paid cycle is needed to preview your team’s rank.');
      if (action !== 'preview') onSaved();
    } finally { setPending(false); }
  }

  return <WorkspacePanel title="Public contributor profile">
    <p>{record.optedIn ? 'Your team is opted in. The profile appears while paid credits are active.'
      : 'Choose whether to show your team on the contributors page.'}</p>
    <WorkspaceField id="development-description" label="Team description">
      <textarea id="development-description" maxLength={280} value={description}
        onChange={(event) => edit(() => setDescription(event.target.value))} disabled={pending} />
    </WorkspaceField>
    <WorkspaceField id="development-logo" label="Public logo URL">
      <input id="development-logo" type="url" maxLength={512} value={logoUrl}
        onChange={(event) => edit(() => setLogoUrl(event.target.value))} disabled={pending} />
    </WorkspaceField>
    <WorkspaceAction disabled={pending} onClick={() => void submit('preview')}>Preview profile</WorkspaceAction>
    <WorkspaceAction disabled={pending || (!preview && !record.optedIn)} onClick={() => void submit('publish')}>
      {record.optedIn ? 'Update public profile' : 'Publish profile'}
    </WorkspaceAction>
    {record.optedIn && <WorkspaceAction disabled={pending} onClick={() => void submit('withdraw')}>Remove public profile</WorkspaceAction>}
    {message && <p role="status">{message}</p>}
    {preview && <DevelopmentContributor card={preview} />}
  </WorkspacePanel>;
}
