import { useEffect, useState } from 'react';
import type { components } from '@platfolio/api-contract/product-types';
import { eventLabels, followedEvents, frequencyLabels, kindLabels, managedEvents, settingsHref } from '@platfolio/ui/regions/options.ts';

type Types = components['schemas'];
type Rule = Types['NotificationRule'];
interface Props {
  rule?: Rule;
  revision?: string;
  request: string;
  teams: Pick<Types['Team'], 'id' | 'displayName'>[];
  apps: Pick<Types['App'], 'id' | 'teamId' | 'kind' | 'displayName' | 'environments'>[];
  follows: Pick<Types['Listing'], 'id' | 'title' | 'kind' | 'publisher'>[];
  emails: Types['EmailEntry'][];
}

export default function RuleEditor({ rule, revision, request, teams, apps, follows, emails }: Props) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const existing = rule?.source;
  const [source, setSource] = useState(existing?.kind ?? (teams.length ? 'managed' : 'marketplace_follow'));
  const [team, setTeam] = useState(existing?.kind === 'managed' ? existing.teamId : teams[0]?.id ?? '');
  const [publisher, setPublisher] = useState(existing?.kind === 'marketplace_follow' ? existing.publisherId ?? '' : '');
  const [kind, setKind] = useState<Types['PlatformKind'] | ''>(existing?.platformKind ?? '');
  const [platform, setPlatform] = useState(existing?.kind === 'managed' ? existing.appId ?? '' : existing?.listingId ?? '');
  const [environment, setEnvironment] = useState(existing?.kind === 'managed' ? existing.environment ?? '' : '');
  const [event, setEvent] = useState(rule?.event ?? (source === 'managed' ? 'incident_opened' : 'release_published'));
  const [frequency, setFrequency] = useState(rule?.frequency ?? (source === 'managed' ? 'immediate' : 'weekly'));
  const [recipient, setRecipient] = useState(rule?.recipient.kind === 'selected' ? rule.recipient.emailId : '');
  const managed = source === 'managed';
  const publishers = [...new Map(follows.map(({ publisher }) => [publisher.handle, publisher.displayName]))];
  const environments = apps.find(({ id }) => id === platform)?.environments ?? [];
  const options = managed ? apps.filter(({ teamId }) => teamId === team).map((app) => ({ ...app, title: app.displayName }))
    : follows.filter((entry) => !publisher || entry.publisher.handle === publisher);
  const platformOptions = options.filter((entry) => !kind || entry.kind === kind);
  const selected = emails.find((entry) => recipient ? entry.id === recipient : entry.primary);
  const scopeLabel = managed ? teams.find(({ id }) => id === team)?.displayName : publishers.find(([id]) => id === publisher)?.[1] ?? 'Marketplace follows';
  function resetPlatform() { setPlatform(''); setEnvironment(''); }
  return <form className="panel notification-editor" method="post" aria-label={rule ? 'Edit notification rule' : 'Add notification rule'}>
    <h3>{rule ? 'Edit notification rule' : 'Add notification rule'}</h3>
    <p className="muted">Choose an event and the platforms it applies to.</p>
    <input name="request" type="hidden" value={request} />
    <input name="id" type="hidden" value={rule?.id ?? ''} />
    <input name="revision" type="hidden" value={revision ?? ''} />
    <input name="paused" type="hidden" value={rule?.paused ? '1' : '0'} />
    <fieldset className="notification-fields" disabled={!ready}>
      <label>Source<select name="source" value={source} onChange={(change) => {
        const value = change.currentTarget.value as typeof source;
        setSource(value); setKind(''); resetPlatform();
        setEvent(value === 'managed' ? 'incident_opened' : 'release_published');
        setFrequency(value === 'managed' ? 'immediate' : 'weekly');
      }}>
        <option value="managed" disabled={!teams.length}>Platforms my teams manage</option>
        <option value="marketplace_follow">Marketplace platforms I follow</option>
      </select></label>
      {managed ? <label>Team<select name="team" value={team} onChange={(change) => { setTeam(change.currentTarget.value); resetPlatform(); }} required>
        {teams.map(({ id, displayName }) => <option key={id} value={id}>{displayName}</option>)}
      </select></label> : <label>Publisher<select name="publisher" value={publisher} onChange={(change) => { setPublisher(change.currentTarget.value); resetPlatform(); }}>
        <option value="">Any followed publisher</option>
        {publishers.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
      </select></label>}
      <label>Platform type<select name="kind" value={kind} onChange={(change) => { setKind(change.currentTarget.value as typeof kind); resetPlatform(); }}>
        <option value="">All platform types</option>
        {Object.entries(kindLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
      <label>Platform<select name="platform" value={platform} onChange={(change) => { setPlatform(change.currentTarget.value); setEnvironment(''); }}>
        <option value="">All matching platforms</option>
        {platformOptions.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
      </select></label>
      {managed && platform && <label>Environment<select name="environment" value={environment} onChange={(change) => setEnvironment(change.currentTarget.value)}>
        <option value="">All environments</option>
        {environments.map((name) => <option key={name} value={name}>{name}</option>)}
      </select></label>}
      <label>Event<select name="event" value={event} onChange={(change) => setEvent(change.currentTarget.value as typeof event)}>
        {(managed ? managedEvents : followedEvents).map((kind) => <option key={kind} value={kind}>{eventLabels[kind]}</option>)}
      </select></label>
      <label>Email frequency<select name="frequency" value={frequency} onChange={(change) => setFrequency(change.currentTarget.value as typeof frequency)}>
        {Object.entries(frequencyLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label>Send email to<select name="recipient" value={recipient} onChange={(change) => setRecipient(change.currentTarget.value)}>
        <option value="">Primary address</option>
        {recipient && !emails.some(({ id, verified }) => id === recipient && verified) && <option value={recipient}>Previously selected address</option>}
        {emails.filter(({ verified }) => verified).map(({ id, address }) => <option key={id} value={id}>{address}</option>)}
      </select></label>
    </fieldset>
    <p className="notification-preview">{[eventLabels[event], scopeLabel,
      platformOptions.find(({ id }) => id === platform)?.title ?? (kind ? kindLabels[kind] : undefined), environment,
      frequencyLabels[frequency], selected?.address].filter(Boolean).join(' · ')}</p>
    <div className="workspace-actions">
      <button className="button primary" name="action" value="save" disabled={!ready}>Save rule</button>
      <a className="button secondary" href={settingsHref}>Cancel</a>
      {rule && <button className="button secondary notification-remove" name="action" value="remove" disabled={!ready}>Remove rule</button>}
    </div>
  </form>;
}
