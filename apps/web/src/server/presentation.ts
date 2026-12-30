import {recentResult} from './receipt.ts';
import type { APIContext } from 'astro';
import type { WorkspaceProps } from '@platfolio/ui/layouts/page.ts';
import { dock } from './dock.ts';
import { readRunnerOutcome, safeDestination } from './session.ts';
import { readDeploymentSetup } from './deployment-setup-return.ts';
import { productClient } from './product.ts';
import { readWorkspaceTeams } from './team.ts';

type Page = Pick<APIContext, 'locals' | 'url' | 'cookies' | 'request'>;

// Bind data access at the gateway. Both renderers supply the same request-scoped
// loaders and the shared layouts receive only the values they display.
async function workspace(context: Page, props: WorkspaceProps) {
  const { team, setup } = props;
  const identity = context.locals.identity;
  const runnerOutcome = readRunnerOutcome(context.cookies, context.locals.browserOrigin, context.url.pathname);
  const runnerDownload = /^download-([a-zA-Z0-9_-]{43})$/.exec(runnerOutcome ?? '')?.[1];
  const runnerDownloadHref = runnerDownload && '/callback?runnerDownload=' + runnerDownload;
  const client = identity.state === 'authenticated' ? productClient(context.request, identity.access) : undefined;
  const gateway = context.locals.gateway;
  const teamPath = team ? '/dashboard/teams/' + encodeURIComponent(team.slug) : undefined;
  const { dockSource, applications, privateProject } = await dock(
    context.request,
    context.locals.browserOrigin,
    !setup && Boolean(client),
  );
  const section = team ? context.url.pathname.split('/').slice(4).join('/') : '';
  const deploymentSetup =
    !setup &&
    gateway.role === 'spoke' &&
    team?.role === 'owner' &&
    teamPath &&
    context.url.pathname.startsWith(teamPath + '/') &&
    /^(apps|connections|marketplace|publishing)(\/|$)/.test(section)
      ? readDeploymentSetup(context, teamPath)
      : undefined;
  const [teams, profile, system] = await Promise.all([
    props.teams ?? (client ? readWorkspaceTeams(client).then((list) => list ?? []) : []),
    props.account ??
      (client
        ? client
            .GET('/account/profile')
            .then(({ data }) => data && { name: data.displayName, avatar: data.avatarUrl })
            .catch(() => undefined)
        : undefined),
    client && gateway.has('workspace-recovery') && team?.role === 'owner' && !setup
      ? client.GET('/system').catch(() => undefined)
      : undefined,
  ]);
  if (identity.state==='authenticated' && client && identity.session.recentResult && context.request.method==='GET') {
    const url = new URL(context.url.pathname + context.url.search, context.locals.browserOrigin);
    const message = await recentResult(client,identity.session,team,url);
    if (message) context.locals.workspaceOutcome=message;
  }
  const backups = Boolean(system?.data?.capabilities.includes('continuous_backups'));
  return {
    runnerOutcome,
    runnerDownloadHref,
    teamPath,
    dockSource,
    applications,
    privateProject,
    deploymentSetup,
    teams,
    profile,
    backups,
    authenticated: Boolean(client),
  };
}

async function account(context: Page) {
  const { identity } = context.locals;
  return identity.state === 'authenticated'
    ? (
        await productClient(context.request, identity.access)
          .GET('/account/profile')
          .catch(() => null)
      )?.data
    : undefined;
}

async function menu(context: Page, props: Pick<WorkspaceProps, 'setup' | 'administration'>) {
  const identity = context.locals.identity;
  const url = context.locals.productUrl ?? context.url;
  const destination = safeDestination(url.pathname + url.search);
  const signInHref =
    destination === '/dashboard' ? '/sign-in' : '/sign-in?next=' + encodeURIComponent(destination);
  const gateway = context.locals.gateway;
  const client =
    identity.state === 'authenticated' && !props.setup
      ? productClient(context.request, identity.access)
      : undefined;
  const canRelay =
    client &&
    (await client
      .GET('/setup/mail')
      .then(({ response }) => response.ok)
      .catch(() => false));
  const integrationReviewer =
    client &&
    !canRelay &&
    gateway.role === 'hub' &&
    gateway.runtimeIntegrations &&
    (await client
      .GET('/administration/integration-reviews', {
        params: { query: { limit: 1 } },
      })
      .then(({ response }) => response.ok)
      .catch(() => false));
  const admin = client && (props.administration ?? (canRelay || integrationReviewer));
  const federation =
    admin &&
    gateway.has('hub-federation') &&
    (await client
      .GET('/identity/federation')
      .then(({ data }) => Boolean(data))
      .catch(() => false));

  return {
    state: identity.state,
    signInHref,
    admin: Boolean(admin),
    canRelay: Boolean(canRelay),
    integrationReviewer: Boolean(integrationReviewer),
    federation: Boolean(federation),
    notifications: gateway.has('notifications'),
    recovery: gateway.has('workspace-recovery'),
  };
}

export const presentation = { workspace, account, menu, dock };
