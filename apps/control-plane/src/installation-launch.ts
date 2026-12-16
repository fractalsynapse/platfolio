import { randomUUID } from 'node:crypto';
import { authorizeInstallation } from './scoped-installation-authorization.ts';
import { validateRequestBody } from '@platfolio/api-contract';
import type { RequestBodyOf, SuccessOf } from '@platfolio/api-contract/generated/types';
import type { ExtensionDescriptor } from '@platfolio/kernel';
import { journalState, leaseDeadline, runInstallation } from '@platfolio/workspaces/runner';
import type { InstallationAuthorization, InstallationAuthorizationRequest, InstallationProvider } from '../../../packages/contracts/src/installation-provider.ts';
import type { InstallationJournal } from '../../../packages/contracts/src/installation-journal.ts';
import { readInstallationSetupStatus } from '../../../packages/contracts/src/installation-setup-status.ts';
import type { scoped } from './capabilities.ts';
import { badRequest, bearerToken, notFound, send, spec } from './respond.ts';
import { signInRegistrationPath, type managedSignInRegistration } from './hub-sign-in-registration.ts';
import { installationBootstrap } from './installation-bootstrap.ts';
import { hubRailwayReturnPath } from './provider-return-paths.ts';

const collection = '/api/v1/teams/{teamId}/marketplace/installation-launches';
export const installationAuthorizationCallback = '/api/v1/hosting/installation-authorization/callback';
type Progress = SuccessOf<'getHubInstallationLaunch'>;
type Input = RequestBodyOf<'startHubInstallation'>;
type MaintenanceInput = RequestBodyOf<'maintainHubInstallation'>;
type Session = {
  owner: string;
  team: string;
  until: number;
  pending?: InstallationAuthorizationRequest;
  grant?: InstallationAuthorization;
  starting?: boolean;
  failed?: boolean;
  returnPath?: string;
};
const absent = () => notFound('installation launch', '');
const conflict = (message: string) => ({ status: 409, body: { error: 'conflict', message } });
const noCache = { 'cache-control': 'no-store' };

function projectProgress(row?: InstallationJournal, session?: Session): Progress {
  const state = session ? session.failed ? 'failed' : session.grant ? 'authorized' : 'authorizing' : row ? journalState(row) : 'failed';
  return {
    state,
    workspaces: [...session?.grant?.workspaces ?? []],
    events: row?.events ?? [],
    environments: row?.environments.map(({ name, origin }) => ({ name, origin })) ?? [],
    ...(row?.projectId ? { projectId: row.projectId } : {}),
  };
}

export function installationLaunch(scopedRoute: typeof scoped, configuration?: { providerId: string; returnTo: string },
  key?: string, request: typeof fetch = fetch, registrar?: ReturnType<typeof managedSignInRegistration>): ExtensionDescriptor {
  let config: { provider: InstallationProvider; returnTo: string } | undefined;
  const bootstrap = key && installationBootstrap(key);
  const sessions = new Map<string, Session>();
  const active = new Set<() => void>();
  function prune() {
    for (const [id, session] of sessions) {
      if (session.until <= Date.now() && !session.starting) sessions.delete(id);
    }
  }
  function visible(id: string, team: string, owner: string) {
    prune();
    const session = sessions.get(id);
    return session?.team === team && session.owner === owner ? session : undefined;
  }
  const scopedOwner: typeof scoped = (method, path, operation, action, handler) =>
    scopedRoute(method, path, operation, action, async (scope, request, params) =>
      config ? handler(scope, request, params) : absent());
  const result = (operation: 'getHubInstallationLaunch' | 'startHubInstallation' | 'maintainHubInstallation', status: 200 | 202, progress: Progress) =>
    ({ ...send(operation, status, progress), headers: noCache });

  return {
    id: 'installation-launch',
    requires: ['identity', 'store', 'infra'],
    onBoot: ({ infra }) => {
      if (!configuration) return;
      const provider = infra.installation(configuration.providerId)?.workspace;
      if (!provider) throw new Error('The selected provider cannot launch private workspaces');
      config = { provider, returnTo: configuration.returnTo };
      const cleanup = setInterval(prune, 30_000);
      cleanup.unref();
      return () => { clearInterval(cleanup); sessions.clear(); for (const stop of active) stop(); };
    },
    routes: [
      {
        method: 'POST', path: signInRegistrationPath, operationId: 'registerInstallationSignInClient',
        async handle(request, _params, { store }) {
          const placement = registrar?.verify(bearerToken(request.headers.authorization));
          if (!config || !registrar || !placement) return absent();
          if (request.bodyError || request.body !== undefined) return badRequest('This registration uses the installation grant without a request body.');
          const row = await store.getInstallationJournal(placement.teamId, placement.personId, placement.id);
          const environment = row?.environments.find(({ name }) => name === placement.environment);
          if (!environment || !row?.projectId || row.removedAt || row.maintenance?.action === 'wipe' || row.provider !== config.provider.id) return absent();
          return await registrar.ensure(placement, environment.origin) ? { status: 204, body: undefined }
            : send('registerInstallationSignInClient', 503, { error: 'hub-sign-in-unavailable', message: 'Hub identity could not register this installation. Try again shortly.' });
        },
      },
      scopedOwner('GET', '/api/v1/teams/{teamId}/marketplace/installation-offer', 'getHubInstallationOffer', 'marketplace.manage', async () =>
        send('getHubInstallationOffer', 200, { provider: config!.provider.id, revision: config!.provider.revision,
          ...(bootstrap ? { managedFirstSignIn: true } : {}) })),
      scopedOwner('GET', collection, 'listHubInstallationLaunches', 'marketplace.manage', async ({ context, teamId, personId }) => {
        const journals = await context.store.listInstallationJournals(teamId, personId);
        return { ...send('listHubInstallationLaunches', 200, journals.map((row) => ({
          id: row.id, name: row.name, workspaceId: row.workspaceId, state: journalState(row),
          requested: row.requested, verified: row.environments.map(({ name }) => name),
          installed: row.environments.map(({ name, revision }) => ({ name, revision: revision ?? row.revision })),
          canRemove: Boolean(row.projectId && !row.removedAt),
          ...(row.maintenance ? { maintenance: row.maintenance.action } : {}),
          ...(row.maintenance?.action === 'update' ? { maintenanceEnvironment: row.maintenance.environment } : {}),
        }))), headers: noCache };
      }),
      scopedOwner('POST', collection, 'authorizeHubInstallation', 'marketplace.manage', async ({ context, teamId, personId }, request) => {
        if (request.bodyError || !validateRequestBody(spec(), 'authorizeHubInstallation', request.body).ok) return badRequest('Choose one installation.');
        prune();
        const input = request.body as RequestBodyOf<'authorizeHubInstallation'> | undefined;
        const target = input?.installationId;
        const row = target ? await context.store.getInstallationJournal(teamId, personId, target) : undefined;
        if (target && !row) return absent();
        if (row && journalState(row) === 'running') return conflict('Setup is still running. Check progress before retrying.');
        if (row && (row.provider !== config!.provider.id || row.removedAt)) return absent();
        const id = row?.id ?? randomUUID();
        let returnPath: string | undefined;
        const resume = input?.resume;
        if (resume) {
          if (resume.action !== 'launch' && !row) return badRequest('Choose an existing installation for this action.');
          if (resume.action === 'update' && !row?.environments.some(({ name }) => name === resume.environment)) {
            return badRequest('Choose an installed environment.');
          }
          const team = await context.store.getTeam(teamId);
          if (!team.ok) return absent();
          returnPath = hubRailwayReturnPath(team.value.name, id, resume, config!.provider.revision);
        }
        if (sessions.size >= 500 || (target && sessions.get(target)?.starting)) return conflict('Wait for the active launch before trying again.');
        const pending = await authorizeInstallation(config!.provider, teamId);
        if (!pending) return conflict('Enable Railway for this team before connecting a workspace.');
        sessions.set(id, { owner: personId, team: teamId, until: Date.now() + 10 * 60_000, pending, ...(returnPath ? { returnPath } : {}) });
        return { ...send('authorizeHubInstallation', 201, { id, authorizationUrl: pending.url }), headers: noCache };
      }),
      scopedOwner('GET', collection + '/{launchId}', 'getHubInstallationLaunch', 'marketplace.manage', async ({ teamId, personId, context }, _req, params) => {
        const id = params.launchId ?? '';
        const session = visible(id, teamId, personId);
        const journal = await context.store.getInstallationJournal(teamId, personId, id);
        return journal || session ? result('getHubInstallationLaunch', 200, projectProgress(journal, session)) : absent();
      }),
      scopedOwner('DELETE', collection + '/{launchId}', 'forgetHubInstallation', 'marketplace.manage', async ({ teamId, personId, context }, _req, params) => {
        const id = params.launchId ?? '';
        const row = await context.store.getInstallationJournal(teamId, personId, id);
        if (!row) return absent();
        if (!row.removedAt || row.maintenance) return conflict('Verify the installation removal before deleting its record.');
        if (!await context.store.forgetInstallationJournal(teamId, personId, id, row.version)) return conflict('Installation history changed. Try again.');
        sessions.delete(id);
        return { status: 204, body: undefined };
      }),
      scopedOwner('GET', collection + '/{launchId}/first-sign-in/{environment}', 'getHubInstallationFirstSignIn', 'marketplace.manage', async ({ teamId, personId, context }, _req, params) => {
        const row = await context.store.getInstallationJournal(teamId, personId, params.launchId ?? '');
        const name = params.environment;
        if (!bootstrap || !row || row.packageReleaseId || row.removedAt || (name !== 'staging' && name !== 'production') || !row.managedFirstSignIn?.includes(name)) return absent();
        const origin = row.environments.find((item) => item.name === name)?.apiOrigin;
        if (!origin || !/^https:\/\/[a-z0-9-]+\.up\.railway\.app$/.test(origin)) return absent();
        try {
          const setup = await readInstallationSetupStatus(origin, request);
          return setup.temporaryPasswordActive === true && setup.smtpRequired === true
            ? { ...send('getHubInstallationFirstSignIn', 200, { temporaryPassword: bootstrap.password(row, name) }), headers: noCache }
            : absent();
        } catch { return { status: 503, body: { error: 'private-setup-unavailable', message: 'Could not confirm private sign-in status. Try again.' } }; }
      }),
      scopedOwner('PUT', collection + '/{launchId}', 'startHubInstallation', 'marketplace.manage', async ({ teamId, personId, context }, request, params) => {
        const id = params.launchId ?? '';
        const session = visible(id, teamId, personId);
        if (!session) return await context.store.getInstallationJournal(teamId, personId, id) ? conflict('Authorize the workspace again to continue.') : absent();
        if (request.bodyError || !validateRequestBody(spec(), 'startHubInstallation', request.body).ok) return badRequest('Choose a workspace and environments, and enter a valid owner email.');
        const input = request.body as Input;
        const { workspaceId, name, environments } = input;
        const grant = session.grant;
        if (!grant?.recover || session.starting || !grant.workspaces.some(({ id }) => id === workspaceId)) {
          return conflict('Authorize the workspace for this launch before continuing.');
        }
        session.starting = true;
        try {
          const row = await context.store.getInstallationJournal(teamId, personId, id);
          if (row && (row.workspaceId !== workspaceId || row.name !== name || row.provider !== config!.provider.id)) {
            return conflict('Use the original project name and workspace.');
          }
          if (row && journalState(row) === 'running') return conflict('An installation job is already running.');
          if (row?.maintenance || row?.removedAt) return conflict('Finish the current lifecycle operation from Connections.');
          const verified = row?.environments.map((item) => item.name) ?? [];
          if (row?.state === 'ready' && environments.some((item) => verified.includes(item))) {
            return conflict('Choose only environments that have not been installed.');
          }
          if (row && row.state !== 'ready' && (row.revision !== config!.provider.revision ||
              row.requested.length !== environments.length || !row.requested.every((item) => environments.includes(item)))) {
            return conflict('Resume the original release and environment choices before adding an environment.');
          }
          const journal: InstallationJournal = {
            ...row, id, teamId, personId, workspaceId, name, provider: config!.provider.id, revision: config!.provider.revision,
            requested: [...new Set([...verified, ...environments])], state: 'running',
            submitted: row?.submitted ?? [],
            environments: row?.environments.map((entry) => ({ ...entry, revision: entry.revision ?? row.revision })) ?? [],
            events: row?.events ?? [],
            ...(bootstrap ? { managedFirstSignIn: [...new Set([...row?.managedFirstSignIn ?? [], ...environments.filter((environment) => !row?.submitted.includes(environment))])] } : {}),
            version: row ? row.version + 1 : 0, leaseUntil: leaseDeadline(),
          };
          const audit = await context.store.appendAudit({ actorKind: 'user', actorRef: personId, action: 'installation.launch.request',
            target: teamId, detail: { ref: id, name, environment: environments.join(',') } });
          if (!audit.ok || !await context.store.saveInstallationJournal(journal)) {
            return conflict('Platfolio could not reserve this project. Check your existing installations before retrying.');
          }
          sessions.delete(id);
          const recover = grant.recover.bind(grant);
          const apiOrigins = new Map<string, string>();
          runInstallation(context.store, journal, active, (observer, _beforeWrite, checkpoint) =>
            recover({ ...input, environments: journal.requested }, observer, {
              id: journal.id,
              ...(journal.projectId ? { projectId: journal.projectId } : {}),
              verified: journal.environments.map(({ name }) => name), submitted: journal.submitted,
              observeApiOrigin: (environment, origin) => { apiOrigins.set(environment, origin); },
              ...(registrar ? { hubSignInRegistration: (environment: typeof journal.requested[number]) =>
                registrar.enrollment(journal, environment) } : {}),
              ...(bootstrap ? { firstSignIn: async (environment: typeof journal.requested[number]) =>
                journal.managedFirstSignIn?.includes(environment) ? bootstrap.verifier(journal, environment) : { verifier: input.verifier, salt: input.salt } } : {}),
              beforeWrite: (environment) => checkpoint((current) => environment
                ? { submitted: [...new Set([...current.submitted, environment])] } : {}),
            }), apiOrigins);
          return result('startHubInstallation', 202, projectProgress(journal));
        } finally {
          delete session.starting;
        }
      }),
      scopedOwner('POST', collection + '/{launchId}/maintenance', 'maintainHubInstallation', 'marketplace.manage',
        async ({ teamId, personId, context }, request, params) => {
          const id = params.launchId ?? '';
          const row = await context.store.getInstallationJournal(teamId, personId, id);
          if (!row || row.removedAt) return absent();
          if (request.bodyError || !validateRequestBody(spec(), 'maintainHubInstallation', request.body).ok) {
            return badRequest('Choose an environment to update or confirm the project name.');
          }
          const input = request.body as MaintenanceInput;
          if (input.action === 'wipe' && row.packageReleaseId) {
            return conflict('Review and approve removal from the workspace page.');
          }
          const session = visible(id, teamId, personId);
          const grant = session?.grant;
          if (!session || !grant?.maintain || session.starting || grant.expires <= Date.now() ||
              !grant.workspaces.some(({ id: workspace }) => workspace === row.workspaceId)) {
            return conflict('Authorize the original hosting workspace before continuing.');
          }
          if (!row.projectId || row.provider !== config!.provider.id || journalState(row) === 'running') {
            return conflict('Wait for the current job or verify the original project first.');
          }
          if (input.action === 'wipe' && input.confirmation !== row.name) return badRequest('Type the exact project name to confirm.');
          const revision = config!.provider.revision;
          if (input.action === 'update') {
            if (input.revision !== revision) return conflict('The offered release changed. Refresh Connections and review the new build.');
            const installed = row.environments.find(({ name }) => name === input.environment);
            const prior = row.maintenance;
            if (!installed || (row.state !== 'ready' &&
              (prior?.action !== 'update' || prior.environment !== input.environment || prior.revision !== revision))) {
              return conflict('Choose an installed environment or retry its previous update.');
            }
            if ((installed.revision ?? row.revision) === revision) return conflict('This environment is already on the offered release.');
          }
          session.starting = true;
          try {
            const maintenance = input.action === 'update'
              ? { action: input.action, environment: input.environment, revision }
              : { action: input.action };
            const next: InstallationJournal = {
              ...row, maintenance, state: 'running', version: row.version + 1, leaseUntil: leaseDeadline(),
            };
            const audit = await context.store.appendAudit({
              actorKind: 'user', actorRef: personId, action: 'installation.maintenance.request', target: teamId,
              detail: { ref: id, action: input.action, ...(input.action === 'update' ? { environment: input.environment, commit: revision } : {}) },
            });
            if (!audit.ok || !await context.store.saveInstallationJournal(next)) return conflict('Another operation changed this installation.');
            sessions.delete(id);
            const maintain = grant.maintain.bind(grant);
            const target = { id, name: row.name, projectId: row.projectId, workspaceId: row.workspaceId, requested: row.requested,
              ...(registrar && input.action === 'update' ? { hubSignInRegistration: registrar.enrollment(row, input.environment) } : {}) };
            runInstallation(context.store, next, active, (observer, beforeWrite) => maintain(target, maintenance, observer, beforeWrite));
            return result('maintainHubInstallation', 202, projectProgress(next));
          } finally {
            delete session.starting;
          }
        }),
      {
        method: 'GET', path: installationAuthorizationCallback, operationId: 'completeHubInstallationAuthorization',
        async handle(request) {
          prune();
          if (!config) return absent();
          const [code = '', state = '', issuer = '', error = ''] = ['code', 'state', 'iss', 'error'].map((key) => request.query.get(key) ?? '');
          if ([code, state, issuer, error].some((value) => value.length > 1024)) return absent();
          const session = [...sessions.values()].find((entry) => entry.pending?.state === state);
          if (!session?.pending) return absent();
          const pending = session.pending;
          delete session.pending;
          try {
            const grant = await pending.complete({ code, state, issuer, error });
            if (session.until > Date.now() && grant.workspaces.length) {
              session.grant = grant;
              session.until = Math.min(grant.expires, Date.now() + 10 * 60_000);
            } else session.failed = true;
          } catch {
            session.failed = true;
          }
          const location = session.returnPath ? new URL(session.returnPath, config.returnTo).href : config.returnTo;
          return { status: 303, body: null, headers: { ...noCache, location, 'referrer-policy': 'no-referrer' } };
        },
      },
    ],
  };
}
