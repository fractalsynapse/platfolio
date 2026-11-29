import { Stack } from '../layout/index.ts';
import * as React from 'react';
import { AccountEmails } from './account-emails.tsx';
import { AccountHub } from './account-hub.tsx';
import { AccountIdentity } from './account-identity.tsx';
import { AccountPassword } from './account-password.tsx';
import { NotificationEmailPreference } from './notification-email-preference.tsx';
import { WorkspaceLink } from './workspace-link.tsx';
import { WorkspacePanel } from './workspace-panel.tsx';
import { accountTabs, workspacePaths } from './routes.ts';
import { SectionNav } from './section-nav.tsx';
import { WorkspaceHeading } from './workspace-heading.tsx';
import { Breadcrumbs } from './breadcrumbs.tsx';
import { WorkspaceNavigationContext } from './navigation.ts';
import { useCommand, useOperation } from '../sdk/use-operation.ts';
import { PrivateSmtpForm } from './private-smtp-form.tsx';
import { SmtpForm } from './smtp-form.tsx';

const params = {};

export function AccountWorkspace({ tab }: { readonly tab: keyof typeof accountTabs }): React.ReactElement {
  const navigation = React.useContext(WorkspaceNavigationContext);
  const hub = navigation?.installationRole === 'hub';
  const mail = useOperation('getInstallationMail', { params });
  const save = useCommand('configureInstallationMail');
  const canConfigure = mail.state.status === 'loaded' && mail.state.data.canConfigure;
  const configured = mail.state.status === 'loaded' && mail.state.data.configured;
  const relay = mail.state.status === 'loaded' ? mail.state.data.relay : undefined;
  const setup = useOperation('getPrivateSetup', { params, enabled: !canConfigure && !hub && tab === 'emails' });
  const managesSmtp = setup.state.status === 'loaded' && setup.state.data.smtpRequired;
  const person = useOperation('getCurrentPerson', { params, enabled: managesSmtp });
  const owner = person.state.status === 'loaded' && person.state.data.teams.find(({ role }) => role === 'owner');
  const [saved, setSaved] = React.useState(false);
  return <>
    <Breadcrumbs items={[{ label: 'Home', href: '/' }, { label: 'Account' }]} />
    <WorkspaceHeading title="Account" />
    <div className="ui-account-settings">
      <SectionNav label="Account settings" links={Object.entries(accountTabs)
        .filter(([id]) => id !== 'hub' || Boolean(navigation?.hubAccount))
        .filter(([id]) => id !== 'administration' || canConfigure || tab === id)
        .map(([id, item]) => ({ ...item, current: id === tab }))} />
      {tab === 'administration' ? <WorkspacePanel title={hub ? 'Hub email' : 'Private installation email'} form>
        {canConfigure ? <>
          <p>One relay sends account emails and app notifications. Saving sends a test to your account email.</p>
          {configured && <p>An SMTP relay is configured.</p>}
          <SmtpForm relay={relay} save={async body => (await save({ params, body })).ok} confirmed={() => { setSaved(true); mail.reload(); }} />
          {saved && <p role="status">SMTP relay verified and saved.</p>}
        </> : <p>{mail.state.status === 'loaded' ? 'Sign in as the local installation administrator to manage the SMTP relay.'
          : mail.state.status === 'failed' ? 'Couldn’t load mail settings. Try again or check the identity service.' : 'Loading mail settings…'}</p>}
      </WorkspacePanel> : tab === 'notifications' ? <WorkspacePanel title="Notification routing" form>
        <Stack>
          <NotificationEmailPreference />
          {!hub && <WorkspaceLink href={workspacePaths.notifications} className="ui-workspace-secondary ui-hit-primary">Manage notification rules</WorkspaceLink>}
        </Stack>
      </WorkspacePanel> : tab === 'hub' && navigation?.hubAccount ? <AccountHub account={navigation.hubAccount} />
        : tab === 'password' ? <AccountPassword /> : tab === 'emails' ? <AccountEmails /> : <AccountIdentity />}
      {tab === 'emails' && !canConfigure && managesSmtp && owner && <WorkspacePanel title="Private SMTP relay" form>
        <PrivateSmtpForm teamId={owner.teamId} confirmed={() => { setSaved(true); setup.reload(); }} />
        {saved && <p role="status">SMTP relay verified and saved.</p>}
      </WorkspacePanel>}
    </div>
  </>;
}
