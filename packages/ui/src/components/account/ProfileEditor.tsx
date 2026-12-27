import { useState } from 'react';
import type { components } from '@platfolio/api-contract/product-types';
import { ProfileFollowCard, type FollowCard } from './ProfileFollowCard.tsx';

type Profile = components['schemas']['AccountProfile'];
type Follow = FollowCard & { id: string };
type Props = { profile: Profile; savedHandle?: string; revision: string; request: string; follows?: Follow[];
  avatarDisclosure?: 'upload' | 'link' };

export default function ProfileEditor({ profile, savedHandle, revision, request, follows, avatarDisclosure }: Props) {
  const [draft, setDraft] = useState(profile);
  const shared = new Set(draft.sharedFollowIds);
  const sharingLimit = 100;
  const offered = follows ?? [];
  const visible = offered.filter(({ id }) => shared.has(id));
  const required = <span className="required-mark" aria-hidden="true">*</span>;
  function share(id: string, checked: boolean) {
    setDraft((prior) => {
      const next = new Set(prior.sharedFollowIds);
      if (checked && next.size < sharingLimit) next.add(id);
      if (!checked) next.delete(id);
      return { ...prior, sharedFollowIds: [...next] };
    });
  }

  return <form className="workspace-form account-profile-form" method="post" autoComplete="off">
    <input type="hidden" name="revision" value={revision} />
    <input type="hidden" name="idempotency" value={request} />
    {follows && <input type="hidden" name="sharingAvailable" value="yes" />}
    <div className="profile-fields">
      <div className="profile-details">
        <label><span>Display name {required}</span>
          <input name="displayName" required maxLength={120} value={draft.displayName}
            onChange={(event) => setDraft({ ...draft, displayName: event.currentTarget.value })} />
        </label>
        <label><span>Username {required}</span>
          <input name="handle" required maxLength={63} pattern={String.raw`[a-z0-9][a-z0-9\-]{0,62}`}
            autoComplete="off" data-lpignore="true" data-1p-ignore data-bwignore value={draft.handle} aria-label="Username"
            onChange={(event) => setDraft({ ...draft, handle: event.currentTarget.value })} />
          <small>Used in your public profile link. Sign in with your email address.</small>
        </label>
        <label>Bio <textarea name="bio" maxLength={1200} rows={4} value={draft.bio ?? ''}
          onChange={(event) => setDraft({ ...draft, bio: event.currentTarget.value })} /></label>
        <label>Website <input name="website" type="url" value={draft.website ?? ''}
          onChange={(event) => setDraft({ ...draft, website: event.currentTarget.value })} />
          <small>Optional. Shown on your public profile.</small>
        </label>
        <section className="profile-visibility" aria-labelledby="profile-visibility-heading">
          <h2 id="profile-visibility-heading">Public visibility</h2>
          <label className="workspace-checkbox"><input type="checkbox" name="public" value="yes" checked={draft.public}
            onChange={(event) => setDraft({ ...draft, public: event.currentTarget.checked })} /> Show my public profile</label>
          <p className="muted">Shows your name, username, avatar, bio, and website. Your email addresses stay private.</p>
        </section>
        <section className="panel profile-sharing" aria-labelledby="profile-sharing-heading">
          <header><h2 id="profile-sharing-heading">Following on your public profile</h2>
            <p className="muted">Share the platforms you want visitors to see. New follows start private.</p>
          </header>
          {offered.length ? <ul>
            {offered.map((item) => <li key={item.id}>
              <ProfileFollowCard item={item} />
              <label className="profile-share-switch">
                <input type="checkbox" role="switch" name="sharedFollow" value={item.id} checked={shared.has(item.id)}
                  disabled={!shared.has(item.id) && shared.size >= sharingLimit}
                  aria-label={'Share ' + item.title + ' on my public profile'}
                  onChange={(event) => share(item.id, event.currentTarget.checked)} />
                <span>{shared.has(item.id) ? 'Shared' : 'Private'}</span>
              </label>
            </li>)}
          </ul> : <p className="muted profile-sharing-hint">{follows ? 'Platforms you follow appear here.' : 'Your follows couldn’t load. Reload this page to edit sharing.'}</p>}
          {shared.size >= sharingLimit && <p className="muted profile-sharing-hint">You can share up to {sharingLimit} platforms.</p>}
        </section>
      </div>
      <section className="panel profile-avatar-card" aria-labelledby="avatar-heading">
        <header className="profile-avatar-heading">
          {draft.avatarUrl ? <img className="profile-avatar" src={draft.avatarUrl} alt="" width={48} height={48} referrerPolicy="no-referrer" /> :
            <span className="workspace-glyph profile-avatar" aria-hidden="true">{draft.displayName.slice(0, 2).toUpperCase()}</span>}
          <div><h2 id="avatar-heading">Avatar</h2><p className="muted">Used across Platfolio.</p></div>
        </header>
        <div className="profile-avatar-actions">
          <details name="avatar-choice" open={avatarDisclosure === 'upload'}>
            <summary className="button secondary compact">Upload image</summary>
            <label>Choose an image <input type="file" accept="image/png,image/jpeg,image/webp" form="upload-avatar" name="avatar" required /></label>
            <button className="button secondary" form="upload-avatar">Upload avatar</button>
          </details>
          <details name="avatar-choice" open={avatarDisclosure === 'link'}>
            <summary className="button secondary compact">Use image link</summary>
            <label>Avatar image URL <input name="avatarUrl" type="url" defaultValue={draft.avatarUrl} key={draft.avatarUrl ?? ''}
              onInvalid={(event) => { const details = event.currentTarget.closest('details'); if (details) details.open = true; }} /></label>
          </details>
          {draft.avatarUrl && <button className="button secondary compact" type="button" aria-label="Remove avatar"
            onClick={() => setDraft((prior) => {
              const { avatarUrl: _removed, ...remaining } = prior;
              return remaining;
            })}>Remove</button>}
        </div>
      </section>
      <div className="workspace-actions profile-save">
        <button className="button primary" type="submit">Save profile</button>
        {savedHandle && <a href={'/people/' + encodeURIComponent(savedHandle)}>View public profile <span aria-hidden="true">↗</span></a>}
      </div>
      <aside className="panel profile-preview" aria-labelledby="profile-preview-heading">
        <h2 id="profile-preview-heading">Public preview</h2>
        <strong>{draft.displayName}</strong>
        <p className="muted">@{draft.handle}</p>
        {draft.bio && <p>{draft.bio}</p>}
        {draft.website && <p>{draft.website.replace(/^https:\/\//i, '')}</p>}
        {visible.length > 0 && <section className="profile-preview-following" aria-label="Following">
          <h3>Following</h3>
          <ul>{visible.map((item) => <li key={item.id}><ProfileFollowCard item={item} /></li>)}</ul>
        </section>}
      </aside>
    </div>
  </form>;
}
