import { createHash, randomBytes } from 'node:crypto';
import {
  AttestationSchema, GitScm, MarketplaceReleasePublicationSchema, MarketplaceReleaseSelectionSchema, NotificationRuleSchema, StarterBrandChangeSchema, checkBindingPolicy, CONTRACT_NAME, CONTRACT_VERSION, DispatchIntentSchema, HostingProviderIdSchema, InstanceSchema, PrivateLaunchTemplateSchema, type PrivateLaunchTemplate, RAILWAY_AUTHORIZATION_CALLBACK,
  reasonOf, decide, checkInvitationAcceptance, bindingImpact, normaliseName, rollupState, type BindingRecord, type CapabilityOffer, type HubSignInTrust, type Person, type PolicyAction, type VerificationResult, type VerifiedClaims,
} from '@platfolio/contracts';
import { RepositoryReadError } from '@platfolio/contracts';
import { ScmNotConfiguredError } from '@platfolio/kernel';
import { buildPlan, enabledEnvironments, FREE_STARTER_RELEASE, MARKETPLACE_RELEASES, SHARED_IDENTITY_RELEASE, STARTER_WORKER_RELEASE, marketplaceCatalog, marketplaceInstaller, parseCompose, parseComposeDeploymentConfiguration, readTemplate, templateCatalogEntry, validateManifest, validateIdentitySource, validateStarterSource, validateWorkerSource } from '@platfolio/manifest';
import type { RequestBodyOf, SuccessOf } from '@platfolio/api-contract/generated/types';
import { validateRequestBody } from '@platfolio/api-contract';
import { matchWorkspaceRoute, workspaceReturnPath } from './provider-return-paths.ts';
import { pluginProfileHeader } from '../../../packages/kernel/src/plugin-loader.ts';
import type { ExtensionDescriptor, KernelContext, Request, Response_, RouteDefinition } from '@platfolio/kernel';
import { ArtifactRecordSchema, InfraPlanSchema, secretWriteScope, type Instance } from '@platfolio/contracts';
import type { customerLaunch } from './customer-launch.ts';
import { hostedStarterLink, hostedStarterObservation } from './hosted-starter.ts';
import { checkHostedApp, hostedAppStatus } from './hosted-availability.ts';
import { listNotificationMatches } from './notification-rules.ts';
import type { NotificationDirectory } from './notification-directory.ts';
import { notificationEmail } from './notification-email.ts';
import type { StarterLaunch } from '@platfolio/deployments/hosting/starter-launch';
import { badRequest, bearerToken, notFound, send, spec, unauthorized } from './respond.ts';
import { installationLaunch } from './installation-launch.ts';
import { hostingLifecycle } from './hosting-lifecycle.ts';
import { githubMarketplace } from './github-marketplace.ts';
import { platformCatalog } from './platform-catalog.ts';
import { marketplaceCheckout } from './marketplace-checkout.ts';
import { supportFeedback } from './support.ts';
import type { SupportConfig } from '@platfolio/workspaces/support-config';
import { developmentSubscriptions } from './development-subscriptions.ts';
import type { StripeDevelopment } from './stripe-development.ts';
import type { MarketplaceCheckoutProvider } from '@platfolio/contracts';
import type { supportWorkerClient } from './support-worker-client.ts';
import { privateMarketplaceInstall } from './private-marketplace-install.ts';
import { privateReleaseUpdates } from './private-release-updates.ts';
import { privateRecoveryCheckpoints } from './private-recovery-checkpoints.ts';
import { sharedIdentityBinding } from './shared-identity-binding.ts';
import { identityClient, hasIdentityClient } from './identity-client.ts';
import { hubSignIn } from './hub-sign-in.ts';
import type { managedSignInRegistration, spokeSignInRegistration } from './hub-sign-in-registration.ts';
import { privateSetup } from './private-setup.ts';
import type { ArtifactConfig } from '@platfolio/deployments/artifacts/marketplace-artifacts';
import { accountProfile, type AccountIssuer } from './account-profile.ts';
import { customHostname } from '../../../packages/contracts/src/railway-domains.ts';

/**
 * The control plane's capabilities, expressed as plugins (D40: everything is a plugin).
 *
 * Each descriptor declares the routes it owns and, when it has a background duty, a boot hook that returns its
 * own disposer. Nothing in this file knows what a Fiber is -- the kernel turns these into plugins -- so the API
 * surface is data, and a new capability is added by adding one object to the array, not by editing a switch.
 *
 * Dispatching handlers take `deps` as arguments rather than reaching for globals: the same descriptors run
 * against the in-memory store in tests and Postgres in the container, and a capability that captured a
 * singleton would only be honest in one of them.
 */
export interface CapabilityDeps {
  build: { version: string | null; commit: string; buildTime: string };
  domainSignInReady?: boolean;
  installationRole?: 'hub' | 'private';
  pluginProfileDigest?: string;
  /** Injected so the controller can be tested without waiting on a wall clock. */
  now?: () => Date;
  dispatchTtlMs?: number;
  marketplaceEnabled?: boolean;
  marketplaceCheckout?: MarketplaceCheckoutProvider;
  marketplaceCheckoutPolicy?: import('./marketplace-checkout-policy.ts').MarketplaceCheckoutPolicy;
  marketplaceConnect?: import('./stripe-connect.ts').StripeConnect;
  marketplaceCoverage?: import('./stripe-coverage.ts').StripeCoverage;
  developmentSubscriptions?: StripeDevelopment;
  support?: SupportConfig;
  supportWorker?: ReturnType<typeof supportWorkerClient>;
  artifacts?: ArtifactConfig;
  marketplacePublisherTeam?: string;
  installation?: Parameters<typeof installationLaunch>[1];
  invitationOrigin?: string;
  accountIssuer?: AccountIssuer;
  notificationDirectory?: NotificationDirectory;
  starterLaunch?: StarterLaunch;
  customerLaunch?: ReturnType<typeof customerLaunch>;
  hubIdentity?: HubSignInTrust;
  hubIdentityFetch?: typeof fetch;
  hubSignInRegistrar?: ReturnType<typeof managedSignInRegistration>;
  spokeSignInRegistration?: ReturnType<typeof spokeSignInRegistration>;
  privateSetup?: Parameters<typeof privateSetup>[0];
  hubBootstrapKey?: string;
}

const nowOf = (deps: CapabilityDeps): Date => (deps.now?.() ?? new Date());
const REQUIRED_SCOPE = 'platfolio.user';
const installationIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const registryCredentialPattern = /^[A-Za-z0-9_-]{43}$/;
const digestCredential = (credential: string): string => createHash('sha256').update(credential).digest('hex');

/** A request-time authorizer: the identity capability is read from the context, never captured at boot. */
async function authorize(context: KernelContext, request: Request, localOnly = false): Promise<{ ok: true; claims: VerifiedClaims; person?: Person } | { ok: false; response: Response_ }> {
    const token = bearerToken(request.headers.authorization);
    if (!token) return { ok: false, response: unauthorized('no-credentials') };
    // Authentication first, authorization second: a token that is genuine but unscoped is a 403, and calling
    // that a 401 would make the spec's 403 unreachable and the refusal unreadable.
    const result: VerificationResult & { person?: Person } = await (localOnly ? context.identity.verifyAccessToken(token) : context.identity.verifyUserAccessToken(token));
    if (result.ok === false) return { ok: false, response: unauthorized(result) };
    const person = result.person;
    if (!person && !result.claims.scope.includes(REQUIRED_SCOPE)) {
      return { ok: false, response: { status: 403, body: { error: 'insufficient-scope', message: `token lacks the ${REQUIRED_SCOPE} scope` } } };
    }
    return { ok: true, claims: result.claims, ...(person ? { person } : {}) };
}

function authorizedPerson(context: KernelContext, auth: { claims: VerifiedClaims; person?: Person }) {
  return auth.person ? Promise.resolve({ ok: true as const, value: { person: auth.person, created: false } }) :
    context.store.resolvePerson({ issuer: auth.claims.issuer, subject: auth.claims.subject });
}

const authorizeLocal = (context: KernelContext, request: Request) => authorize(context, request, true);

type Body<T> = { ok: true; value: T | undefined } | { ok: false; error: string };

const bodyOf = <T>(request: Request): Body<T> => {
  if (request.bodyError !== undefined) return { ok: false, error: request.bodyError };
  return { ok: true, value: request.body === undefined ? undefined : (request.body as T) };
};

type Scope = { context: KernelContext; claims: VerifiedClaims; personId: string; role: 'owner' | 'member'; teamId: string };
type ScopedHandler = (scope: Scope, request: Request, params: Record<string, string>) => Promise<Response_>;

async function instanceEnvironments(store: KernelContext['store'], instance: Instance) {
  const recorded = await store.listInstanceEnvironments(instance.id);
  if (!instance.lastAppliedPlanHash || instance.templateRef || recorded.length || instance.state !== 'live') return recorded;
  // OCI installs apply through their worker, so an initial provider-verified plan has no source attestations.
  const install = await store.getMarketplaceInstall(instance.teamId, instance.name);
  if (install?.instance.id !== instance.id || !install.receipt.release.bundle) return recorded;
  const stored = await store.getPlan(instance.id);
  const plan = stored.ok && InfraPlanSchema.safeParse(stored.value.plan);
  if (!plan || !plan.success || plan.data.planHash !== instance.lastAppliedPlanHash) return recorded;
  return Promise.all(plan.data.environments.map(async ({ name }) => {
    const pin = name === 'staging' || name === 'production' ? await store.getMarketplaceReleasePin(instance.id, name) : undefined;
    return { instanceId: instance.id, environment: name, state: 'live' as const,
      appliedPlanHash: pin?.planHash ?? plan.data.planHash, updatedAt: pin?.verifiedAt ?? instance.updatedAt };
  }));
}

/**
 * The authorization boundary, resolved once per request.
 *
 * Handlers receive a scope or never run -- they cannot forget the check, because they are not given a context
 * to reach through. That is the whole design decision behind #173: authentication was already verified and
 * every team's rows still came back, so a rule that lives in each handler is a rule the next handler forgets.
 *
 * Cross-team reads answer 404, not 403. A 403 confirms the record exists, which is a finding in itself; the
 * caller is told nothing about what they cannot see.
 */
async function resolveScope(context: KernelContext, request: Request, params: Record<string, string>, action: PolicyAction, viaTeamId?: string, localOnly = false): Promise<{ ok: true; scope: Scope } | { ok: false; response: Response_ }> {
  const auth = await authorize(context, request, localOnly);
  if (auth.ok === false) return { ok: false, response: auth.response };
  // #177: the verified claims resolve to a **person**, and membership is read from the person. Keying teams
  // off a bare `sub` made two realms that mint the same subject string the same person, and left no way to
  // attach a machine client. The issuer here comes from the verified claims, so a caller cannot name one.
  const resolved = await authorizedPerson(context, auth);
  if (resolved.ok === false) return { ok: false, response: { status: 503, body: { error: 'principal-unresolved', message: reasonOf(resolved) } } };
  const person = resolved.value.person;
  const teams = await context.store.teamsForPerson(person.id);
  if (teams.length === 0) {
    // Authenticated, and member of nothing. Not an error to explain -- a 404 on a specific resource and an
    // empty list on a collection, which is what an outsider is entitled to know.
    return { ok: false, response: { status: 404, body: { error: 'not-found', message: 'no such resource for this principal' } } };
  }
  let teamId = viaTeamId ?? params.teamId;
  if (teamId === undefined && params.instanceId !== undefined) {
    const found = await context.store.getInstance(params.instanceId);
    if (found.ok === false) return { ok: false, response: notFound('instance', params.instanceId) };
    teamId = found.value.teamId;
  }
  if (teamId === undefined) return { ok: false, response: badRequest('this operation needs a team or an instance the caller belongs to') };
  // One decision, from one table. Membership used to be the whole answer here, which made owner and member
  // identical and left D43's owner-only destroy nowhere to live.
  const membership = await context.store.getTeamMember(teamId, person.id);
  const verdict = decide({ action, membership: membership.ok ? { role: membership.value.role } : null });
  if (verdict.ok === false) {
    // 404 for a non-member, 403 for an under-roled one: the first protects existence, the second is advice
    // the caller is entitled to because they can already see the resource.
    return { ok: false, response: { status: verdict.status, body: { error: verdict.error.code, message: reasonOf(verdict.error) } } };
  }
  return { ok: true, scope: { context, claims: auth.claims, personId: person.id, role: verdict.role, teamId } };
}

/**
 * Which operation authorises as what. Populated by `scoped()` at build time rather than maintained by hand,
 * so the route-table test can assert coverage over the routes that actually exist -- a hand-written list would
 * silently keep passing after someone added a route and forgot to add it here, which is the exact mistake this
 * table is meant to prevent.
 */
export const OPERATION_ACTIONS = new Map<string, PolicyAction>();

/** Record what an operation authorises as. `scoped()` does this for its own routes; the handful of handlers
 *  that resolve a team from a body, or filter a list instead of gating one resource, register explicitly --
 *  otherwise the coverage test would pass for the routes that happen to use the wrapper and ignore the rest. */
function actionFor(operationId: string, action: PolicyAction): void {
  OPERATION_ACTIONS.set(operationId, action);
}

/** Wraps a handler so the scope is resolved before it runs. Team-scoped routes are built with this only. */
export function scoped(method: string, path: string, operationId: string, action: PolicyAction, handler: ScopedHandler, localOnly = false): RouteDefinition {
  actionFor(operationId, action);
  return {
    method,
    path,
    operationId,
    handle: async (request, params, context) => {
      // No default action: a new route cannot exist without naming what it authorises. That is the whole
      // difference between a policy and a habit, and the route-table test enforces the naming.
      const resolved = await resolveScope(context, request, params, action, undefined, localOnly);
      if (resolved.ok === false) return resolved.response;
      return handler(resolved.scope, request, params);
    },
  };
}

/**
 * The custody location the platform description chose for one declared secret, or `undefined` when the name is
 * not declared for that service in that environment. Presence and delivery both consult THIS lookup, so they
 * cannot disagree about what a service was told to expect.
 */
function declaredSecretSource(plan: unknown, environment: string, service: string, name: string): 'service' | 'shared-variable' | undefined {
  const p = plan as { environments?: { name: string; services?: { name: string; secrets?: { name: string; source?: string }[] }[] }[] };
  const env = (p.environments ?? []).find((e) => e.name === environment);
  const svc = (env?.services ?? []).find((s) => s.name === service);
  const entry = (svc?.secrets ?? []).find((s) => s.name === name);
  return entry === undefined ? undefined : secretWriteScope(entry.source);
}

/**
 * The secret names a registered plan declares for one service in one environment, or `undefined` when that
 * service/environment pair is not in the plan at all. Written against the plan's own shape because the plan is
 * the record -- re-reading the tenant's compose file here would put a second source of truth about what a
 * service needs, and the two would disagree the first time a plan was registered from a different commit.
 */
function secretNamesInPlan(plan: unknown, environment: string, service: string): string[] | undefined {
  const p = plan as { environments?: { name: string; services?: { name: string; secrets?: { name: string }[] }[] }[] };
  const env = (p.environments ?? []).find((e) => e.name === environment);
  if (!env) return undefined;
  const svc = (env.services ?? []).find((s) => s.name === service);
  if (!svc) return undefined;
  return (svc.secrets ?? []).map((s) => s.name);
}

export function buildCapabilities(deps: CapabilityDeps): ExtensionDescriptor[] {
  const now = () => nowOf(deps);

  // Registered here rather than inside a handler, so the coverage assertion sees the surface that exists
  // instead of the surface that happened to be exercised first. These are the operations that resolve a team
  // from a body, or filter a list by membership, instead of going through `scoped()` -- nothing else would
  // record them, and an unlabelled operation is indistinguishable from an unguarded one.
  actionFor('createInstance', 'instance.create');
  actionFor('listInstances', 'instance.read');
  actionFor('listAudit', 'audit.read');

  const core: ExtensionDescriptor = {
    id: 'core',
    requires: ['identity', 'store'],
    routes: [
      {
        method: 'GET', path: '/status', operationId: 'getStatus',
        handle: async () => ({
          ...send('getStatus', 200, { status: 'ok' }),
          headers: { 'cache-control': 'no-store' },
        }),
      },
      {
        method: 'GET', path: '/healthz', operationId: 'getHealth',
        handle: async (_request, _params, _context) => {
          const { createHash } = await import('node:crypto');
          const token = createHash('sha256').update(`${deps.build.commit}\u0000${deps.build.version}`).digest('hex').slice(0, 16);
          return send('getHealth', 200, { status: 'ok', livenessToken: token });
        },
      },
      {
        method: 'GET', path: '/readyz', operationId: 'getReady',
        handle: async (_request, _params, context) => {
          const checks: Array<{ name: string; status: 'ok' | 'degraded' | 'failed' | 'not-configured'; detail?: string }> = [];
          const identity = context.identity.describe();
          checks.push(identity.provider === 'unattached'
            ? { name: 'identity', status: 'failed', detail: 'identity is configured but has no key set -- every token will be refused' }
            : { name: 'identity', status: 'ok' });
          const storeInfo = context.store.describe();
          const alive = await context.store.ping();
          if (storeInfo.driver === 'memory') {
            // Degraded even when it answers, and always with the reason. A development store that reports
            // `ok` is how a stack that loses every record on restart gets mistaken for one that is ready to
            // serve a tenant.
            checks.push({ name: 'database', status: 'degraded', detail: 'in-memory store: records are lost on restart, so this is a development stack' });
          } else {
            checks.push(alive
              ? { name: 'database', status: 'ok' }
              : { name: 'database', status: 'failed', detail: 'the store could not be reached, or the schema is not migrated' });
          }
          if (deps.domainSignInReady) checks.push({ name: 'identity-address-change', status: 'ok' });
          const body = { status: checks.some((c) => c.status === 'failed') ? 'not-ready' : 'ready', checks } as const;
          return send('getReady', body.status === 'ready' ? 200 : 503, body);
        },
      },
      {
        method: 'GET', path: '/version', operationId: 'getVersion',
        handle: async () => {
          const response = send('getVersion', 200, {
            name: 'control-plane', version: deps.build.version, commit: deps.build.commit, buildTime: deps.build.buildTime,
            ...(deps.installationRole ? { installationRole: deps.installationRole } : {}),
            // Import, never retype: the contract version this build speaks is a fact about the code, and a
            // literal here would silently disagree with packages/contracts the day the contract moves.
            providerContract: { name: CONTRACT_NAME, version: CONTRACT_VERSION },
          });
          return deps.pluginProfileDigest
            ? { ...response, headers: { ...response.headers, [pluginProfileHeader]: deps.pluginProfileDigest } }
            : response;
        },
      },
      {
        method: 'GET', path: '/api/v1/whoami', operationId: 'getWhoami',
        handle: async (request, _params, context) => {
          const auth = await authorize(context, request);
          if (auth.ok === false) return auth.response;
          // Allow-listed projection. The claims object is not echoed: a token must not be able to smuggle
          // content into a response body, a log line, or a UI.
          const claims = auth.claims;
          return send('getWhoami', 200, {
            subject: claims.subject, issuer: claims.issuer, audience: claims.audience, clientId: claims.clientId,
            scope: claims.scope, expiresAt: claims.expiresAt, tenantAuthority: false,
          });
        },
      },
    ],
  };

  const instances: ExtensionDescriptor = {
    id: 'instances',
    // `infra` joined this list for `redeployInstance`, which is the first operation the instances capability
    // performs against a provider on an operator's word rather than through a dispatch. Declaring it is not
    // bookkeeping: the kernel refuses to hand a capability a service it did not ask for, so an undeclared
    // dependency surfaces as a runtime "cannot get property" 500 on the route -- which is how I found it, by
    // writing the test before the wiring.
    requires: ['store', 'identity', 'scm', 'infra'],
    routes: [
      {
        method: 'GET', path: '/api/v1/instances', operationId: 'listInstances',
        handle: async (request, _params, context) => {
          // A filtered read of the caller's own teams. It still names its action, because an unlabelled
          // operation is indistinguishable from an unguarded one.
          actionFor('listInstances', 'instance.read');
          const auth = await authorize(context, request);
          if (auth.ok === false) return auth.response;
          const resolved = await authorizedPerson(context, auth);
          if (resolved.ok === false) return { status: 503, body: { error: 'principal-unresolved', message: reasonOf(resolved) } };
          const teams = await context.store.teamsForPerson(resolved.value.person.id);
          // Filtered by membership, not by "there is only one team in the demo". An outsider sees an empty
          // list, which is the same answer as a member of an empty team -- no signal about what exists.
          const visible = await Promise.all(teams.map((teamId) => context.store.listInstances(teamId)));
          // Each instance carries its environment rows, so a client never has to guess whether `state` is
          // production's truth or the average of everything (#179).
          const instances = visible.flat();
          const withEnvs = await Promise.all(instances.map(async (instance) => ({
            ...instance, environments: await instanceEnvironments(context.store, instance),
          })));
          return send('listInstances', 200, withEnvs);
        },
      },
      {
        method: 'POST', path: '/api/v1/instances', operationId: 'createInstance',
        handle: async (request, params, context) => {
          actionFor('createInstance', 'instance.create');
          const parsed = bodyOf<{ teamId?: unknown; name?: unknown; template?: unknown }>(request);
          if (parsed.ok === false) return badRequest(parsed.error);
                    // `templateRef` belongs here: the spec declares it, the entity stores it, and
          // POST …/plan/from-repository cannot work without it. `pick()` on a STRICT schema keeps the strictness,
          // so leaving a documented field out made the handler reject the very body the contract describes --
          // found by running the operation against a live control plane, not by reading the code. The fix is to
          // pick the fields the request has, and the test below is the assertion that keeps them in step.
          const input = InstanceSchema.pick({ teamId: true, name: true, template: true, templateRef: true }).extend({ provider: HostingProviderIdSchema.optional() }).safeParse(parsed.value ?? {});
          if (!input.success) return badRequest(input.error.issues.map((i) => `${i.path.join('.') || '<root>'} ${i.message}`).join('; '));
          // Membership is checked against the team named in the body, which resolveScope cannot read from
          // params. Passing it explicitly keeps the decision in one place: the caller may act for that team or
          // get the same 404 as if the team did not exist.
          const resolved = await resolveScope(context, request, params, 'instance.create', input.data.teamId);
          if (resolved.ok === false) return resolved.response;
          // Built field by field rather than handed over wholesale: the store's `NewInstance` declares
          // `templateRef?: {…}` while a parsed strict schema yields `{…} | undefined`, and under
          // exactOptionalPropertyTypes those are different things. Passing an explicit `templateRef: undefined`
          // is a type error the compiler catches; passing a whole object that merely CONTAINS one is how the
          // distinction would have been lost.
          if (input.data.provider && !context.infra.forProvider(input.data.provider)) {
            return badRequest('The selected hosting provider is not configured');
          }
          const created = await context.store.createInstance({
            teamId: input.data.teamId,
            name: input.data.name,
            template: input.data.template,
            ...(input.data.provider === undefined ? {} : { provider: input.data.provider }),
            ...(input.data.templateRef === undefined ? {} : { templateRef: input.data.templateRef }),
          });
          if (created.ok === false) return { status: 400, body: { error: created.code, message: reasonOf(created) } };
          await context.store.appendAudit({ actorKind: 'user', actorRef: resolved.scope.claims.subject, action: 'instance.create', target: created.value.id, detail: { template: created.value.template, teamId: created.value.teamId } });
          // A 201 records intent. Nothing about provisioning is claimed, because nothing was verified
          // (D30 law 1): state stays `pending` and only a reconciled attestation moves it.
          return send('createInstance', 201, created.value);
        },
      },
      {
        method: 'GET', path: '/api/v1/me', operationId: 'getCurrentPerson',
        handle: async (request, _params, context) => {
          const auth = await authorize(context, request);
          if (auth.ok === false) return auth.response;
          const resolved = await authorizedPerson(context, auth);
          if (resolved.ok === false) return { status: 503, body: { error: 'principal-unresolved', message: reasonOf(resolved) } };
          const { person } = resolved.value;
          const identities = await context.store.listIdentities(person.id);
          const memberships = await context.store.teamsForPerson(person.id);
          const teams: Array<{ teamId: string; name: string; role: 'owner' | 'member' }> = [];
          for (const teamId of memberships) {
            const team = await context.store.getTeam(teamId);
            const member = await context.store.getTeamMember(teamId, person.id);
            if (team.ok && member.ok) teams.push({ teamId, name: team.value.name, role: member.value.role });
          }
          // Proofs are listed as issuer+subject only. A token, a session id, or an email taken from the
          // request would all be different answers -- the caller is told who they are, not allowed to say.
          return send('getCurrentPerson', 200, {
            personId: person.id, kind: person.kind,
            identities: identities.map((i) => ({ issuer: i.issuer, subject: i.subject })),
            teams,
          });
        },
      },
      scoped('DELETE', '/api/v1/instances/{instanceId}', 'destroyInstance', 'instance.destroy', async (scope, _request, params) => {
        if (await hasIdentityClient(scope.context.store, params.instanceId ?? '')) {
          return { status: 409, body: { error: 'conflict', message: 'Revoke the app’s identity clients before removing it.' } };
        }
        // The reason #176 exists. `decide` already proved this caller is an OWNER of the team that holds the
        // instance (D43); this proves the destroy will not strand something that is running.
        const consumers = await scope.context.store.listConsumers(params.instanceId ?? '');
        if (consumers.length > 0) {
          // 409 naming the dependants. Not 202-with-a-warning: an API that says yes to a destructive operation
          // it knows is unsafe has made the tenant's outage its own.
          return {
            status: 409,
            body: { error: 'conflict', message: `removing this instance would strand: ${bindingImpact(consumers).join('; ')}` },
          };
        }
        // Recorded, not claimed done: provider teardown is a dispatch the action executes and attests (#196).
        // Reporting completed destruction the control plane has not performed is a lie with consequences -- a
        // tenant reads it as licence to reclaim their own compute.
        if ((await scope.context.store.getHostedStarter(params.instanceId ?? '')).ok) {
          return { status: 409, body: { error: 'conflict', message: 'Choose a storage policy in the app’s setup before removing it.' } };
        }
        const moved = await scope.context.store.updateInstanceState(params.instanceId ?? '', 'deprovisioning');
        if (moved.ok === false) return { status: moved.code === 'not-found' ? 404 : 400, body: { error: moved.code, message: reasonOf(moved) } };
        await scope.context.store.appendAudit({ actorKind: 'user', actorRef: scope.personId, action: 'instance.destroy', target: moved.value.id, detail: { from: scope.role, state: 'deprovisioning' } });
        return send('destroyInstance', 202, { instanceId: moved.value.id, state: 'deprovisioning', recorded: true });
      }),
      /**
       * Restart a running service so it picks up configuration it does not hold (D48).
       *
       * A separate verb from `applyPlan`, and the reason is the gap this closes: a plan whose content has not
       * changed is a NOOP *by design*. Asking the apply path for a refresh either does nothing or forces the
       * issue by perturbing the plan hash -- faking a configuration change to obtain a restart. So the restart
       * is said out loud, gets an audit row, and is answered with an observation.
       *
       * What this deliberately does NOT do is claim to know whether the value changed. platfolio may not read
       * configuration values back (D4), so the question is unanswerable here; the measurement in
       * docs/research/railway-variable-value-redeploy-2026-11-15.md says the provider already diffs values on the
       * write side, and the design follows that instead of storing a digest of a credential we are forbidden to
       * read. The tradeoff -- a needless bounce when nothing changed -- is the price of keeping that line.
       */
      scoped('POST', '/api/v1/instances/{instanceId}/redeploy', 'redeployInstance', 'instance.redeploy', async (scope, request, params) => {
        const id = params.instanceId ?? '';
        const found = await scope.context.store.getInstance(id);
        if (found.ok === false) return notFound('instance', id);
        const body = bodyOf<{ environment?: string; service?: string }>(request);
        if (body.ok === false) return badRequest(body.error);
        const environment = body.value?.environment;
        if (!environment) return badRequest('environment is required: a refresh names WHICH environment, because the same service name exists in more than one (D57)');
        const service = body.value?.service;
        if (service !== undefined && service.trim() === '') return badRequest('service, when present, must not be blank -- omit it to refresh the whole environment');

        // A provider that cannot restart is discoverable from its advertised operations, so this answers 501
        // with the provider's name rather than attempting a call that throws inside a facade.
        const provider = scope.context.infra.forInstance(found.value);
        if (!provider?.redeploy || !provider.describe().operations.includes('redeploy')) {
          return { status: 501, body: { error: 'provider-cannot-redeploy', message: `The selected provider (${found.value.provider}) cannot redeploy this instance. Restart it in your own provider project.` } };
        }
        const result = await provider.redeploy({ instanceId: id, environment, ...(service === undefined ? {} : { service }) });
        await scope.context.store.appendAudit({
          actorKind: 'user', actorRef: scope.personId, action: 'instance.redeploy', target: id,
          // Names, counts and codes only. Nothing here could carry a configuration value, and `verified:false`
          // is recorded rather than smoothed over -- the audit row is where "we asked and it did not move" lives.
          // Joined to strings because `AuditEntry.detail` is a scalar map by contract
          // (packages/contracts/src/persistence.ts:185), and that restriction is not incidental: the
          // token-shaped-string guard that keeps a credential out of an audit row inspects these values.
          // Counting instead of listing would have thrown away the one fact an operator needs -- WHICH service
          // did not restart.
          detail: {
            environment,
            restarted: result.services.join(','),
            refused: result.refused.map((r) => `${r.service}:${r.code}`).join(','),
            budgetSkipped: result.budgetSkipped.join(','),
            verified: result.verified,
          },
        });
        // 202 even when verified is false: the request WAS accepted and the restart was asked for. `verified`
        // carries the outcome, and a 2xx with an explicit "this did not move" is a truer answer than a 502 for a
        // provider that accepted the call -- which is also the shape that keeps a caller from retrying into a
        // second bounce.
        return send('redeployInstance', 202, {
          instanceId: id,
          environment: result.environment,
          services: result.services,
          refused: result.refused,
          budgetSkipped: result.budgetSkipped,
          verified: result.verified,
        });
      }),
      scoped('GET', '/api/v1/instances/{instanceId}', 'getInstance', 'instance.read', async (scope, _request, params) => {
        const found = await scope.context.store.getInstance(params.instanceId ?? '');
        // resolveScope already proved the instance exists and is the caller's team's; a mismatch here means the
        // row went away mid-request, which is a 404 like any other missing record.
        if (found.ok === false) return notFound('instance', params.instanceId ?? '');
        return send('getInstance', 200, { ...found.value, environments: await instanceEnvironments(scope.context.store, found.value) });
      }),
      scoped('GET', '/api/v1/instances/{instanceId}/environments/{environment}', 'getInstanceEnvironment', 'instance.read', async (scope, _request, params) => {
        const instanceId = params.instanceId ?? '';
        const environment = params.environment ?? '';
        const store = scope.context.store;
        const [recorded, storedPlan] = await Promise.all([store.getInstanceEnvironment(instanceId, environment), store.getPlan(instanceId)]);
        const parsed = storedPlan.ok ? InfraPlanSchema.safeParse(storedPlan.value.plan) : undefined;
        const plan = parsed?.success ? parsed.data.environments.find(({ name }) => name === environment) : undefined;
        if (!recorded.ok && !plan) return notFound('environment', environment);
        const reports = await store.listEnvironmentAttestations(instanceId, environment, 25);
        const hosting = environment === 'staging' ? await store.getHostedStarter(instanceId) : undefined;
        return send('getInstanceEnvironment', 200, {
          planned: plan !== undefined,
          ...(hosting?.ok ? { hosting: hosting.value } : {}),
          services: plan?.services.map(({ name, secrets }) => ({ name, secrets: secrets.map((secret) => secret.name) })) ?? [],
          domains: plan?.domains.map(({ host, service }) => ({ host, service })) ?? [],
          deployments: reports.map(({ dispatchId, result, finishedAt, release, errorCode }) => ({
            id: dispatchId, result, reportedAt: finishedAt,
            ...(release ? { commit: release.commitSha } : {}),
            ...(errorCode && /^[a-z][a-z0-9-]{0,79}$/.test(errorCode) ? { problem: errorCode } : {}),
          })),
        });
      }),
      scoped('PUT', '/api/v1/instances/{instanceId}/plan', 'putPlan', 'instance.plan.write', async (scope, request, params) => {
        const parsed = bodyOf<{ plan?: unknown }>(request);
        if (parsed.ok === false) return badRequest(parsed.error);
        const plan = parsed.value?.plan;
        if (!plan || typeof plan !== 'object') return badRequest('body must be { plan: object }');
        const hash = (plan as { planHash?: unknown }).planHash;
        if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash)) {
          // The digest on the plan is authoritative. Re-deriving one here would recreate the bug that made
          // every honest attestation fail with 400: two implementations of a truth that has one home.
          return badRequest(`plan must carry a bare 64-hex planHash computed by buildPlan, got ${typeof hash === 'string' ? hash.slice(0, 24) : String(hash)}`);
        }
        const stored = await scope.context.store.putPlan(params.instanceId ?? '', plan, hash);
        if (stored.ok === false) return { status: 400, body: { error: stored.code, message: reasonOf(stored) } };
        await scope.context.store.updateInstanceState(params.instanceId ?? '', 'pending', { desiredPlanHash: hash });
        await scope.context.store.appendAudit({ actorKind: 'user', actorRef: scope.personId, action: 'plan.register', target: params.instanceId ?? '', detail: { planHash: hash.slice(0, 12) } });
        return send('putPlan', 200, { instanceId: params.instanceId ?? '', planHash: hash });
      }),
      scoped('POST', '/api/v1/instances/{instanceId}/plan/from-repository', 'registerPlanFromRepository', 'instance.plan.write', async (scope, request, params) => {
        // Read the instance's pinned repository commit so the plan stays bound to its source.
        const id = params.instanceId ?? '';
        const found = await scope.context.store.getInstance(id);
        if (found.ok === false) return notFound('instance', id);
        const instance = found.value;
        const pinned = instance.templateRef;
        if (!pinned) {
          return {
            status: 400,
            body: {
              error: 'no-pinned-source',
              message: `instance "${id}" cites no templateRef {repo, commitSha}; platfolio builds plans only from a pinned commit (D29) -- a branch name would let a plan be built from content that no longer exists by the time it is applied`,
            },
          };
        }
        const body = bodyOf<RequestBodyOf<'registerPlanFromRepository'>>(request);
        if (body.ok === false) return badRequest(body.error);
        const selected = body.value?.environments;
        if (selected !== undefined && (!Array.isArray(selected) || !selected.length || selected.length > 2 ||
            new Set(selected).size !== selected.length || selected.some((name) => name !== 'staging' && name !== 'production'))) {
          return badRequest('Choose staging, production, or both.');
        }
        const mainPath = body.value?.path ?? 'compose.yaml';
        let configuration: ReturnType<typeof parseComposeDeploymentConfiguration> | undefined;
        if (body.value?.configuration !== undefined) {
          if (!validateRequestBody(spec(), 'registerPlanFromRepository', body.value).ok) return badRequest('Supply valid separate deployment configuration.');
          try {
            configuration = parseComposeDeploymentConfiguration(body.value.configuration);
          } catch {
            return badRequest('Supply valid separate deployment configuration.');
          }
        }
        const overlayPath = body.value?.overlayPath ?? (configuration ? undefined : 'compose.prod.yaml');

        const files: { path: string; blobSha: string; size: number }[] = [];
        const docs: string[] = [];
        try {
          const main = await scope.context.scm.readFile({ repo: pinned.repo, ref: pinned.commitSha, path: mainPath });
          docs.push(main.content);
          files.push({ path: main.path, blobSha: main.sha, size: main.size });
          // A missing overlay is a legitimate state: every service may already carry its own digest. Any
          // OTHER read failure is not, and propagates -- "it is not there" and "we could not read it" send an
          // operator to different places, which is the whole lesson of #130.
          if (overlayPath !== undefined) try {
            const overlay = await scope.context.scm.readFile({ repo: pinned.repo, ref: pinned.commitSha, path: overlayPath });
            docs.push(overlay.content);
            files.push({ path: overlay.path, blobSha: overlay.sha, size: overlay.size });
          } catch (error) {
            if (!(error instanceof RepositoryReadError) || error.failure.kind !== 'not-found') throw error;
          }
        } catch (error) {
          if (error instanceof ScmNotConfiguredError) return { status: 503, body: { error: error.code, message: error.message } };
          if (error instanceof RepositoryReadError) {
            const detail = error.failure.detail.slice(0, 400);
            if (error.failure.kind === 'forbidden') return { status: 403, body: { error: 'repository-not-installed', message: detail } };
            if (error.failure.kind === 'not-a-file' || error.failure.kind === 'too-large') return { status: 400, body: { error: `manifest-${error.failure.kind}`, message: detail } };
            return { status: 400, body: { error: 'source-unreadable', message: detail } };
          }
          return { status: 400, body: { error: 'source-unreadable', message: (error as Error).message.slice(0, 400) } };
        }

        // Release artifacts resolve the digest for any service the platform builds, so a fork needs no
        // compose.prod.yaml at all: the builder reports the image and the plan reads it back (D54). Third-party
        // services still require a committed digest, because nobody's pipeline compiles them.
        const artifacts = await scope.context.store.listArtifacts(id);
        const byService = new Map(artifacts.map((a) => [a.service, `${a.image}@${a.digest}` as const]));
        const parsed = parseCompose(docs, { resolveArtifact: (service) => byService.get(service), ...(configuration ? { configuration } : {}) });
        if (!parsed.manifest) {
          return {
            status: 400,
            body: {
              error: 'manifest-invalid',
              // Quoted from the renderer rather than paraphrased: it already names the service and the reason
              // (#84's unpinned refusal is the one an operator most needs to read unchanged), and a second
              // voice between a tenant and that reason is how a message becomes a guess.
              message: parsed.issues.map((issue) => `${issue.path}: ${configuration ? issue.code : issue.message}`).join('; ').slice(0, 500),
            },
          };
        }

        if (configuration) {
          const deploymentIssues = validateManifest(parsed.manifest);
          if (deploymentIssues.length) {
            return { status: 400, body: { error: 'manifest-invalid',
              message: deploymentIssues.map(({ path, code }) => `${path}: ${code}`).join('; ').slice(0, 500) } };
          }
        }
        const enabled = enabledEnvironments(parsed.manifest);
        const disabled = selected?.find((name) => !enabled.includes(name));
        if (disabled) return badRequest(`Environment "${disabled}" is disabled in the platform manifest.`);
        const plan = buildPlan(parsed.manifest, {
          instanceId: id, teamId: instance.teamId, provider: instance.provider,
          ...(selected === undefined ? {} : { environments: selected }),
        });
        // One hash, one home. `plan.planHash` is handed to the store exactly as PUT …/plan demands a caller
        // supply it; re-deriving a digest in the API is the bug that made every honest attestation fail 400.
        const stored = await scope.context.store.putPlan(id, plan, plan.planHash);
        if (stored.ok === false) return { status: 400, body: { error: stored.code, message: reasonOf(stored) } };
        await scope.context.store.updateInstanceState(id, 'pending', { desiredPlanHash: plan.planHash });
        await scope.context.store.appendAudit({
          actorKind: 'user', actorRef: scope.personId, action: 'plan.register', target: id,
          // `detail` is a record, not a sentence: an audit row that must be read by eye is a log line wearing a
          // schema. Values are names and digest prefixes only -- never a token, never a key.
          detail: { repo: pinned.repo, commit: pinned.commitSha.slice(0, 12), files: files.map((f) => f.path).join(', ') },
        });
        const warnings = parsed.issues.map((issue) => ({ code: 'compose-issue', message: `${issue.path}: ${issue.message}` }));
        return send('registerPlanFromRepository', 200, {
          instanceId: id,
          planHash: plan.planHash,
          source: { repo: pinned.repo, ref: pinned.commitSha, files },
          summary: {
            services: plan.environments.reduce((n, e) => n + e.services.length, 0),
            databases: plan.environments.reduce((n, e) => n + e.databases.length, 0),
            environments: plan.environments.map((e) => e.name),
          },
          ...(warnings.length ? { warnings } : {}),
        });
      }),
      scoped('POST', '/api/v1/instances/{instanceId}/artifacts', 'reportArtifact', 'instance.artifact.write', async (scope, request, params) => {
        // D54: the release pipeline's one required interaction. The digest is not committed to source control,
        // so it cannot go stale the way a generated pin file did, and nothing here checks that the digest
        // exists in a registry either -- platfolio holds no tenant registry credentials. What makes the report
        // load-bearing is downstream: the plan hash a runner must attest against is derived from it, and D30
        // law 1 means platfolio deploys on trust and then proves the result from the provider's own state.
        const id = params.instanceId ?? '';
        const found = await scope.context.store.getInstance(id);
        if (found.ok === false) return notFound('instance', id);
        const body = bodyOf<{ service?: string; image?: string; digest?: string; sourceRef?: string; version?: string }>(request);
        if (body.ok === false) return badRequest(body.error);
        const parsed = ArtifactRecordSchema.omit({ instanceId: true, reportedAt: true, reportedBy: true }).safeParse(body.value ?? {});
        if (!parsed.success) {
          return {
            status: 400,
            // Field-level, because the realistic mistake is a CI variable holding a tag rather than a digest,
            // and "invalid request" without a path sends the operator to the spec instead of to their pipeline.
            body: { error: 'invalid-artifact', message: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ') },
          };
        }
        const stored = await scope.context.store.putArtifact({ ...parsed.data, instanceId: id, reportedBy: scope.personId });
        if (stored.ok === false) return { status: 400, body: { error: stored.code, message: reasonOf(stored) } };
        const record = stored.value;
        await scope.context.store.appendAudit({
          actorKind: 'user', actorRef: scope.personId, action: 'artifact.report', target: id,
          // A digest is an identity, not a credential, so it is recorded -- truncated only to keep rows tight.
          detail: { service: record.service, image: record.image, digest: record.digest.slice(0, 19) },
        });
        return send('reportArtifact', 201, {
          instanceId: record.instanceId, service: record.service, image: record.image, digest: record.digest, reportedAt: record.reportedAt,
        });
      }),
    ],
  };

  const dispatches: ExtensionDescriptor = {
    id: 'dispatches',
    requires: ['store', 'identity', 'scm'],
    routes: [
      scoped('POST', '/api/v1/instances/{instanceId}/dispatches', 'createDispatch', 'instance.dispatch', async (scope, request, params) => {
        const instanceId = params.instanceId ?? '';
        const plan = await scope.context.store.getPlan(instanceId);
        if (plan.ok === false) return notFound('plan', instanceId);
        const parsed = bodyOf<{ action?: 'apply' | 'destroy'; environment?: string }>(request);
        if (parsed.ok === false) return badRequest(parsed.error);
        const action = parsed.value?.action ?? 'apply';
        const environment = parsed.value?.environment ?? 'production';
        const issued = now();
        const ttl = deps.dispatchTtlMs ?? 15 * 60_000;
        const created = await scope.context.store.createDispatch({
          instanceId,
          // The dispatch copies the plan at issue time: a runner must not be authorised for a desired state
          // that moved while its workflow sat in a queue.
          nonce: randomBytes(16).toString('hex'),
          planHash: plan.value.planHash,
          action,
          environment,
          issuedAt: issued.toISOString(),
          expiresAt: new Date(issued.getTime() + ttl).toISOString(),
          plan: plan.value.plan,
        });
        if (created.ok === false) return { status: 400, body: { error: created.code, message: reasonOf(created) } };
        const instance = await scope.context.store.getInstance(instanceId);
        const intent = DispatchIntentSchema.parse({
          instanceId, teamId: instance.ok ? instance.value.teamId : 'unknown',
          dispatchId: created.value.id, nonce: created.value.nonce, planHash: created.value.planHash,
          action, environment, issuedAt: created.value.issuedAt, expiresAt: created.value.expiresAt,
        });
        // Target is the team-owned instance, not the dispatch id. The audit list is filtered by what the
        // caller's teams own, so a row addressed to a dispatch would be invisible to the very people whose
        // action it records -- which the authorization filter caught the first time it ran.
        await scope.context.store.appendAudit({ actorKind: 'user', actorRef: scope.personId, action: 'dispatch.create', target: instanceId, detail: { dispatchId: created.value.id, action, environment } });
        return send('createDispatch', 201, { intent });
      }),
      scoped('POST', '/api/v1/instances/{instanceId}/dispatches/{dispatchId}/trigger', 'triggerDispatch', 'instance.dispatch', async (scope, request, params) => {
        // The other half of the middle. Recording a dispatch states platfolio's INTENT; nothing happens until
        // the tenant's own workflow runs, because only the tenant's credentials may touch the tenant's provider
        // account (D24). This is the call that asks GitHub for that run.
        const id = params.instanceId ?? '';
        const dispatchId = params.dispatchId ?? '';
        const dispatch = await scope.context.store.getDispatch(dispatchId);
        if (dispatch.ok === false) return notFound('dispatch', dispatchId);
        if (dispatch.value.instanceId !== id) return notFound('dispatch', dispatchId);
        if (dispatch.value.consumedAt !== null) {
          return {
            status: 409,
            body: {
              error: 'dispatch-consumed',
              message: `dispatch ${dispatchId} was already fetched by a runner at ${dispatch.value.consumedAt}; triggering again would send a second runner to fetch a plan that is gone`,
            },
          };
        }
        if (new Date(dispatch.value.expiresAt).getTime() < Date.now()) {
          return { status: 409, body: { error: 'dispatch-expired', message: `dispatch ${dispatchId} expired at ${dispatch.value.expiresAt}` } };
        }
        const body = bodyOf<{ ref?: string; workflow?: string }>(request);
        if (body.ok === false) return badRequest(body.error);
        const ref = body.value?.ref;
        if (!ref) return badRequest("a trigger needs the branch or tag GitHub should run on; the plan's commit travels as an input, not as the ref");
        const workflow = body.value?.workflow ?? 'platfolio-managed.yml';

        const instance = await scope.context.store.getInstance(id);
        if (instance.ok === false) return notFound('instance', id);
        const pinned = instance.value.templateRef;
        if (!pinned) {
          return { status: 400, body: { error: 'no-pinned-source', message: `instance "${id}" cites no templateRef {repo, commitSha}, so platfolio does not know which repository owns its workflow` } };
        }
        if (scope.context.scm.configured === false) {
          return { status: 503, body: { error: 'source-control-not-configured', message: 'platfolio has no GitHub App installation configured, so it cannot ask the tenant repository to run' } };
        }

        // The six inputs are exactly the ones the rendered workflow declares as required. A seventh (the nonce
        // is deliberately NOT written to audit below) is how the runner authenticates its plan fetch; it is a
        // secret handed to the tenant's own environment, which is the only place it can be used.
        const result = await scope.context.scm.dispatchWorkflow({
          repo: pinned.repo,
          workflow,
          ref,
          inputs: {
            action: dispatch.value.action,
            environment: dispatch.value.environment,
            instance_id: id,
            dispatch_id: dispatchId,
            nonce: dispatch.value.nonce,
            plan_hash: dispatch.value.planHash,
          },
        });
        if (result.kind !== 'requested') {
          // The provider's own words, forwarded. A refused dispatch is otherwise undebuggable: the runner never
          // started, so there are no run logs to read, and the only evidence is this response.
          return { status: 502, body: { error: result.kind, message: ('detail' in result ? result.detail : 'source control refused the dispatch').slice(0, 500) } };
        }
        await scope.context.store.appendAudit({
          actorKind: 'user', actorRef: scope.personId, action: 'dispatch.trigger', target: id,
          detail: { repo: pinned.repo, ref, workflow, dispatchId, planHash: dispatch.value.planHash },
        });
        return send('triggerDispatch', 202, { instanceId: id, dispatchId, repo: pinned.repo, ref, workflow, state: 'requested' });
      }),
      {
        method: 'GET', path: '/api/v1/instances/{instanceId}/dispatches/{dispatchId}', operationId: 'getDispatchPlan',
        handle: async (_request, params, context) => {
          // Deliberately not team-scoped: the caller is GitHub Actions, which holds the dispatch secret and
          // no user token. Its authority is the single-use nonce, which the store enforces, and the runner's
          // *identity* is the #159 gap. Wrapping this route in a user guard would break the one flow the
          // platform exists to run.
          const dispatchId = params.dispatchId ?? '';
          const existing = await context.store.getDispatch(dispatchId);
          if (existing.ok === false) return notFound('dispatch', dispatchId);
          if (existing.value.instanceId !== params.instanceId) return notFound('dispatch', dispatchId);
          const consumed = await context.store.consumeDispatch(dispatchId);
          if (consumed.ok === false) {
            if (consumed.code === 'consumed') return { status: 409, body: { error: 'nonce-consumed', message: reasonOf(consumed) } };
            if (consumed.code === 'expired') return { status: 409, body: { error: 'dispatch-expired', message: reasonOf(consumed) } };
            return { status: 500, body: { error: consumed.code, message: reasonOf(consumed) } };
          }
          return send('getDispatchPlan', 200, { plan: consumed.value.plan, planHash: consumed.value.planHash, issuedAt: consumed.value.issuedAt, expiresAt: consumed.value.expiresAt });
        },
      },
      {
        method: 'POST', path: '/api/v1/attestations', operationId: 'postAttestation',
        handle: async (request, _params, context) => {
          // Same reasoning as the runner's fetch: bound by nonce, plan hash and one-row-per-dispatch, not by
          // team membership. Acceptance policy is `checkAttestationPolicy`, shared by every store driver.
          const parsed = bodyOf<unknown>(request);
          if (parsed.ok === false) return badRequest(parsed.error);
          const attestation = AttestationSchema.safeParse(parsed.value ?? {});
          if (!attestation.success) return { status: 400, body: { error: 'invalid-attestation', message: attestation.error.issues.map((i) => `${i.path.join('.') || '<root>'} ${i.message}`).join('; ').slice(0, 200) } };
          const recorded = await context.store.recordAttestation(attestation.data, now().toISOString());
          if (recorded.ok === false) {
            const status = recorded.code === 'conflict' && reasonOf(recorded).includes('already attested') ? 409 : 400;
            return { status, body: { error: recorded.code, message: reasonOf(recorded) } };
          }
          await context.store.appendAudit({ actorKind: 'runner', actorRef: recorded.value.dispatchId, action: 'attestation.record', target: recorded.value.instanceId, detail: { result: recorded.value.result, environment: recorded.value.environment, resources: recorded.value.resources.length } });
          return send('postAttestation', 202, { accepted: true, dispatchId: recorded.value.dispatchId, result: recorded.value.result });
        },
      },
      scoped('GET', '/api/v1/instances/{instanceId}/latest-attestation', 'getLatestAttestation', 'instance.read', async (scope, _request, params) => {
        const latest = await scope.context.store.latestAttestation(params.instanceId ?? '');
        return latest.ok ? send('getLatestAttestation', 200, latest.value) : notFound('attestation', params.instanceId ?? '');
      }),
    ],
  };

  const audit: ExtensionDescriptor = {
    id: 'audit',
    requires: ['store', 'identity'],
    routes: [
      scoped('GET', '/api/v1/teams/{teamId}/activity', 'listTeamActivity', 'audit.read', async ({ context, teamId }) => {
        const apps = await context.store.listInstances(teamId);
        const targets = [teamId, ...apps.flatMap(({ id }) => [id, `instance/${id}`])];
        // Invitation and member administration records stay in the owner view.
        const activity = await context.store.recentAuditForTargets(targets, 100);
        return send('listTeamActivity', 200, activity.filter(({ action }) => !action.startsWith('team.member.')));
      }),
      {
      method: 'GET', path: '/api/v1/audit', operationId: 'listAudit',
      handle: async (request, _params, context) => {
        const auth = await authorize(context, request);
        if (auth.ok === false) return auth.response;
        const limit = Number(request.query.get('limit') ?? 50);
        if (!Number.isInteger(limit) || limit < 1 || limit > 200) return badRequest('limit must be between 1 and 200');
        const resolved = await authorizedPerson(context, auth);
          if (resolved.ok === false) return { status: 503, body: { error: 'principal-unresolved', message: reasonOf(resolved) } };
          const teams = await context.store.teamsForPerson(resolved.value.person.id);
        const apps = (await Promise.all(teams.map((teamId) => context.store.listInstances(teamId)))).flat();
        const targets = apps.flatMap(({ id }) => [id, `instance/${id}`]);
        return send('listAudit', 200, await context.store.recentAuditForTargets(targets, limit));
      },
    }],
  };

  // The controller: Slice 2's promise that something other than a human reads what the runner reported.
  const controller: ExtensionDescriptor = {
    id: 'controller',
    requires: ['store'],
    onBoot: (context: KernelContext) => {
      const intervalMs = Number(process.env.PLATFOLIO_RECONCILE_INTERVAL_MS ?? 15_000);
      let sweeps = 0;
      let running = false;
      const sweep = async (): Promise<void> => {
        if (running) return;
        running = true;
        try {
          const launcher = deps.customerLaunch;
          if (launcher?.teamId) {
            const reports = await Promise.all([
              launcher.call('report'),
              ...PrivateLaunchTemplateSchema.options.map((template) => launcher.call('template-report', { template })),
            ]);
            for (const launch of reports) {
              const observation = launch.ok && hostedStarterObservation(launcher.teamId, launch.body);
              if (!observation) continue;
              const stored = await context.store.recordHostedStarter(observation);
              if (stored.ok && observation.state === 'live' && observation.template === FREE_STARTER_RELEASE.template) {
                await checkHostedApp(context.store, stored.value.id, observation, () => nowOf(deps));
              }
            }
          }
          const instances = await context.store.listInstances();
          for (const instance of instances) {
            const latest = await context.store.latestAttestation(instance.id);
            if (latest.ok === false) continue;
            const attested = latest.value;
            // A plan-hash disagreement with the *dispatch* was already refused at the door. What is left for
            // the controller is the honest part: an attested result moves the recorded state, and it records
            // which digest it was for. No read of GitHub, no reading of logs -- the attestation is the input.
                        // ok/noop -> live, partial -> degraded (some resources landed and some did not), failed -> failed.
            // Anything else leaves the state alone rather than inventing a transition.
            const next = attested.result === 'ok' || attested.result === 'noop' ? 'live'
              : attested.result === 'partial' ? 'degraded'
                : attested.result === 'failed' ? 'failed'
                  : instance.state;
            // Per environment (#179): an attestation names one environment, and recording it as "the
            // instance's state" was the lie that staging degraded could erase production live.
            const wrote = await context.store.setInstanceEnvironment({
              instanceId: instance.id, environment: attested.environment, state: next,
              appliedPlanHash: attested.planHash, attestationId: attested.dispatchId,
            });
            if (wrote.ok === false) {
              context.logger.error(`controller: environment state write refused for ${instance.id}/${attested.environment}: ${reasonOf(wrote)}`);
              continue;
            }
            const rows = await context.store.listInstanceEnvironments(instance.id);
            const rollup = rollupState(rows);
            if (rollup === instance.state && instance.lastAppliedPlanHash === attested.planHash) continue;
            const updated = await context.store.updateInstanceState(instance.id, rollup, { lastAppliedPlanHash: attested.planHash });
            if (updated.ok) {
              await context.store.appendAudit({
                actorKind: 'controller', actorRef: `sweep-${String(sweeps)}`, action: 'instance.state', target: instance.id,
                detail: { from: instance.state, to: rollup, environment: attested.environment, environmentState: next, dispatchId: attested.dispatchId },
              });
            }
          }
          sweeps += 1;
        } catch (error) {
          // A sweep that cannot complete is logged and retried on the next tick; it must never kill the
          // process, and it must never be silent.
          context.logger.error(`controller sweep failed: ${(error as Error).message.slice(0, 200)}`);
        } finally {
          running = false;
        }
      };
      void sweep();
      const timer = setInterval(() => void sweep(), intervalMs);
      // The disposer is the whole point of a boot hook: without it the interval outlives the runtime and a
      // rolling restart leaves a process that will not come down.
      return () => {
        clearInterval(timer);
      };
    },
  };

  // Bindings (#176, D42). The provider side and the consumer side are separate routes because the question
  // asked of each is opposite: "what do I depend on" versus "what breaks if I go away".
  const bindings: ExtensionDescriptor = {
    id: 'bindings',
    requires: ['store', 'identity'],
    routes: [
      {
        method: 'GET', path: '/api/v1/capabilities', operationId: 'listAvailableCapabilities',
        handle: async (request, _params, context) => {
          const auth = await authorize(context, request);
          if (auth.ok === false) return auth.response;
          const resolved = await authorizedPerson(context, auth);
          if (resolved.ok === false) return { status: 503, body: { error: 'principal-unresolved', message: reasonOf(resolved) } };
          const teams = await context.store.teamsForPerson(resolved.value.person.id);
          const wanted = request.query.get('capability') ?? undefined;
          const perTeam = await Promise.all(teams.map((teamId) => context.store.availableOffersForTeam(teamId, wanted)));
          const seen = new Map<string, CapabilityOffer>();
          for (const offer of perTeam.flat()) seen.set(`${offer.instanceId}/${offer.capability}`, offer);
          return send('listAvailableCapabilities', 200, [...seen.values()]);
        },
      },
      scoped('POST', '/api/v1/instances/{instanceId}/capability', 'publishCapability', 'capability.publish', async (scope, request, params) => {
        const parsed = bodyOf<{ capability?: unknown; outputs?: unknown }>(request);
        if (parsed.ok === false) return badRequest(parsed.error);
        const capability = parsed.value?.capability;
        if (typeof capability !== 'string' || capability.length === 0) return badRequest('capability is required');
        const outputs = Array.isArray(parsed.value?.outputs) ? parsed.value.outputs : [];
        const published = await scope.context.store.publishCapability({ instanceId: params.instanceId ?? '', teamId: scope.teamId, capability, outputs: outputs as CapabilityOffer['outputs'] });
        if (published.ok === false) return { status: published.code === 'not-found' ? 404 : 400, body: { error: published.code, message: reasonOf(published) } };
        await scope.context.store.appendAudit({ actorKind: 'user', actorRef: scope.personId, action: 'capability.publish', target: params.instanceId ?? '', detail: { capability } });
        return send('publishCapability', 200, published.value);
      }),
      scoped('PUT', '/api/v1/instances/{instanceId}/capability/{capability}/shares', 'shareCapability', 'capability.share', async (scope, request, params) => {
        const parsed = bodyOf<{ toTeamId?: unknown }>(request);
        if (parsed.ok === false) return badRequest(parsed.error);
        const toTeamId = parsed.value?.toTeamId;
        if (typeof toTeamId !== 'string' || toTeamId.length === 0) return badRequest('toTeamId is required (a team id, or * for every team)');
        const shared = await scope.context.store.shareCapability({ instanceId: params.instanceId ?? '', capability: params.capability ?? '', toTeamId, sharedBy: scope.claims.subject });
        if (shared.ok === false) return { status: shared.code === 'not-found' ? 404 : 400, body: { error: shared.code, message: reasonOf(shared) } };
        await scope.context.store.appendAudit({ actorKind: 'user', actorRef: scope.personId, action: 'capability.share', target: params.instanceId ?? '', detail: { capability: params.capability ?? '', toTeamId } });
        return send('shareCapability', 200, shared.value);
      }),
      scoped('DELETE', '/api/v1/instances/{instanceId}/capability/{capability}/shares/{toTeamId}', 'revokeCapabilityShare', 'capability.share', async (scope, _request, params) => {
        // The team is in the path, not a body: the transport does not read DELETE bodies, and a revoke that
        // cannot say which share it means is a foot-gun rather than a convenience.
        const toTeamId = params.toTeamId;
        if (typeof toTeamId !== 'string' || toTeamId.length === 0) return badRequest('toTeamId is required to revoke one specific share');
        const revoked = await scope.context.store.revokeCapabilityShare(params.instanceId ?? '', params.capability ?? '', toTeamId);
        if (revoked.ok === false) return { status: revoked.code === 'not-found' ? 404 : 400, body: { error: revoked.code, message: reasonOf(revoked) } };
        await scope.context.store.appendAudit({ actorKind: 'user', actorRef: scope.personId, action: 'capability.revoke', target: params.instanceId ?? '', detail: { capability: params.capability ?? '', toTeamId } });
        return send('revokeCapabilityShare', 200, { revoked: true });
      }),
      scoped('GET', '/api/v1/instances/{instanceId}/bindings', 'listBindings', 'instance.read', async (scope, _request, params) => {
        return send('listBindings', 200, await scope.context.store.listBindings(params.instanceId ?? ''));
      }),
      scoped('PUT', '/api/v1/instances/{instanceId}/bindings/{capability}', 'bindCapability', 'capability.bind', async (scope, request, params) => {
        const parsed = bodyOf<{ providerInstanceId?: unknown; destinations?: unknown }>(request);
        if (parsed.ok === false) return badRequest(parsed.error);
        const providerInstanceId = parsed.value?.providerInstanceId;
        if (typeof providerInstanceId !== 'string' || providerInstanceId.length === 0) return badRequest('providerInstanceId is required');
        const consumer = await scope.context.store.getInstance(params.instanceId ?? '');
        if (consumer.ok === false) return notFound('instance', params.instanceId ?? '');
        const provider = await scope.context.store.getInstance(providerInstanceId);
        if (provider.ok === false) return notFound('instance', providerInstanceId);
        const capability = params.capability ?? '';
        const offer = await scope.context.store.getCapabilityOffer(providerInstanceId, capability);
        const destinations = Array.isArray(parsed.value?.destinations) ? parsed.value.destinations as BindingRecord['destinations'] : [];
        // Policy before write, and the same function the stores are tested with: a binding that cannot fill
        // every destination the consumer declares is a broken promise, not a partial success.
        const verdict = checkBindingPolicy({
          consumer: consumer.value, provider: provider.value, offer: offer.ok ? offer.value : null,
          required: destinations.map((d: { output: string; into: string[] }) => ({ output: d.output, into: d.into })),
          shares: await scope.context.store.listCapabilityShares(providerInstanceId, capability),
        });
        if (verdict.ok === false) return { status: verdict.error.code === 'not-found' ? 404 : 400, body: { error: verdict.error.code, message: reasonOf(verdict.error) } };
        const bound = await scope.context.store.bindCapability({ consumerInstanceId: consumer.value.id, capability, providerInstanceId, destinations, boundBy: scope.claims.subject });
        if (bound.ok === false) return { status: 400, body: { error: bound.code, message: reasonOf(bound) } };
        await scope.context.store.appendAudit({ actorKind: 'user', actorRef: scope.personId, action: 'capability.bind', target: consumer.value.id, detail: { capability, providerInstanceId } });
        return send('bindCapability', 200, bound.value);
      }),
      scoped('DELETE', '/api/v1/instances/{instanceId}/bindings/{capability}', 'unbindCapability', 'capability.bind', async (scope, _request, params) => {
        const removed = await scope.context.store.unbindCapability(params.instanceId ?? '', params.capability ?? '');
        if (!removed.ok && removed.code === 'conflict') return send('unbindCapability', 409, { error: 'conflict', message: 'Revoke each environment’s identity client before removing this binding.' });
        if (removed.ok === false) return { status: removed.code === 'not-found' ? 404 : 400, body: { error: removed.code, message: reasonOf(removed) } };
        await scope.context.store.appendAudit({ actorKind: 'user', actorRef: scope.personId, action: 'capability.unbind', target: params.instanceId ?? '', detail: { capability: params.capability ?? '' } });
        return { status: 204, body: undefined };
      }),
      scoped('GET', '/api/v1/instances/{instanceId}/consumers', 'listConsumers', 'instance.read', async (scope, _request, params) => {
        // The deletion-guard answer (D43): refuse a destroy while this is non-empty.
        return send('listConsumers', 200, await scope.context.store.listConsumers(params.instanceId ?? ''));
      }),
    ],
  };

  // Invitations (#186, D44/D46). Two clusters of routes on purpose: the team-scoped ones are what an owner
  // manages, and the `/me` ones are what an outsider can reach before they are a member of anything. They are
  // not the same authorization question and do not share a guard.
  const invitations: ExtensionDescriptor = {
    id: 'invitations',
    requires: ['store', 'identity', 'email'],
    routes: [
      scoped('GET', '/api/v1/teams/{teamId}/invitations', 'listInvitations', 'invitation.list', async (scope, _request, params) => {
        return send('listInvitations', 200, await scope.context.store.listInvitations(params.teamId ?? ''));
      }),
      scoped('POST', '/api/v1/teams/{teamId}/invitations', 'createInvitation', 'team.invite', async (scope, request, params) => {
        const parsed = bodyOf<{ email?: unknown; role?: unknown; ttlDays?: unknown }>(request);
        if (parsed.ok === false) return badRequest(parsed.error);
        const email = parsed.value?.email;
        if (typeof email !== 'string' || email.trim().length === 0) return badRequest('email is required');
        const role = parsed.value?.role === 'owner' ? 'owner' : 'member';
        const ttlDays = typeof parsed.value?.ttlDays === 'number' ? parsed.value.ttlDays : undefined;
        const created = await scope.context.store.createInvitation({ teamId: params.teamId ?? '', email, role, invitedBy: scope.personId, ...(ttlDays === undefined ? {} : { ttlDays }) });
        if (created.ok === false) {
          const status = created.code === 'not-found' ? 404 : created.code === 'conflict' ? 409 : 400;
          return { status, body: { error: created.code, message: reasonOf(created) } };
        }
        const invitation = created.value;
        // Send, then record what the transport said. An unconfigured sender is reported, not hidden: the
        // invitation exists, and the operator needs to know the mail did not go out.
        let delivery: { sent: boolean; reason?: string };
        if (scope.context.email.driver === 'none') {
          // Not an error and not a success: the record exists, the mail did not leave, and both facts are on
          // the row. Refusing the whole request here would make "we never got it" unanswerable.
          const reason = 'no email transport is configured on this control plane';
          delivery = { sent: false, reason };
          await scope.context.store.setInvitationEmailResult(invitation.id, { error: reason });
        } else {
          const link = deps.invitationOrigin ? new URL('/dashboard/invitations', deps.invitationOrigin).href : 'the Platfolio address your inviter gave you, then open Invitations';
          const result = await scope.context.email.send({
            to: [invitation.email],
            subject: `You have been invited to a platfolio team`,
            text: `You have been invited to join a platfolio team as ${invitation.role}.\n\nTo accept: sign in at ${link}.\nThis invitation expires on ${invitation.expiresAt}.\nThe invitation is tied to this address as your identity provider asserts it, so forwarding this email grants nothing to whoever receives it.`,
            correlationId: invitation.id,
          });
          if (result.accepted) {
            delivery = { sent: true };
            await scope.context.store.setInvitationEmailResult(invitation.id, { receipt: result.providerId ?? result.messageId });
          } else {
            delivery = { sent: false, reason: result.reason };
            await scope.context.store.setInvitationEmailResult(invitation.id, { error: result.reason });
          }
        }
        await scope.context.store.appendAudit({ actorKind: 'user', actorRef: scope.personId, action: 'invitation.create', target: invitation.id, detail: { teamId: invitation.teamId, email: invitation.email, role: invitation.role, sent: delivery.sent } });
        // Re-read rather than echo the row we built before the delivery result was recorded: the response and
        // the record must be the same fact, or a client showing `emailError` from the list would disagree with
        // what it got from the create.
        const stored = await scope.context.store.getInvitation(invitation.id);
        return send('createInvitation', 201, { invitation: stored.ok ? stored.value : invitation, delivery });
      }),
      scoped('DELETE', '/api/v1/teams/{teamId}/invitations/{invitationId}', 'revokeInvitation', 'invitation.revoke', async (scope, _request, params) => {
        const existing = await scope.context.store.getInvitation(params.invitationId ?? '');
        if (existing.ok === false) return notFound('invitation', params.invitationId ?? '');
        // Reading it is one question (is it this team's?), withdrawing it another. A pending invitation from
        // another team must be indistinguishable from one that does not exist.
        if (existing.value.teamId !== (params.teamId ?? '')) return notFound('invitation', params.invitationId ?? '');
        const revoked = await scope.context.store.revokeInvitation(params.invitationId ?? '');
        if (revoked.ok === false) return { status: revoked.code === 'conflict' ? 409 : 400, body: { error: revoked.code, message: reasonOf(revoked) } };
        await scope.context.store.appendAudit({ actorKind: 'user', actorRef: scope.personId, action: 'invitation.revoke', target: revoked.value.id, detail: { teamId: revoked.value.teamId } });
        return { status: 204, body: undefined };
      }),
      {
        method: 'GET', path: '/api/v1/me/invitations', operationId: 'listMyInvitations',
        handle: async (request, _params, context) => {
          const auth = await authorizeLocal(context, request);
          if (auth.ok === false) return auth.response;
          const email = auth.claims.email;
          const verified = auth.claims.emailVerified;
          if (email === undefined || verified !== true) {
            // Not an empty list: "nobody invited you" and "your identity asserts no address, so nothing can
            // match you" are different answers, and only one of them is actionable.
            return { status: 409, body: { error: 'conflict', message: 'your identity does not assert a verified email address, so there is nothing here to match an invitation against' } };
          }
          const now = nowOf(deps).getTime();
          const mine = (await context.store.findInvitationsForEmail(email))
            .filter(({ state, expiresAt }) => state === 'pending' && Date.parse(expiresAt) > now);
          const named = await Promise.all(mine.map(async (invitation) => {
            const team = await context.store.getTeam(invitation.teamId);
            return team.ok ? { ...invitation, teamName: team.value.name } : invitation;
          }));
          return send('listMyInvitations', 200, named);
        },
      },
      {
        method: 'POST', path: '/api/v1/me/invitations/{invitationId}/accept', operationId: 'acceptInvitation',
        handle: async (request, params, context) => {
          const auth = await authorizeLocal(context, request);
          if (auth.ok === false) return auth.response;
          const found = await context.store.findInvitationsForEmail(auth.claims.email ?? '');
          const invitation = found.find((i) => i.id === params.invitationId) ?? null;
          const verdict = checkInvitationAcceptance({
            invitation,
            // The address is the IdP's assertion, never a body field. A caller that could name its own address
            // could claim any invitation it had merely learned the id of.
            callerEmail: auth.claims.email,
            callerEmailVerified: auth.claims.emailVerified,
            now: new Date().toISOString(),
          });
          if (verdict.ok === false || invitation === null) {
            // `invitation === null` is unreachable when the verdict is ok -- the policy refuses a null
            // invitation -- but the type cannot see that, and a non-null assertion here would be me telling the
            // compiler to trust me rather than showing it.
            if (verdict.ok === false) return { status: verdict.error.code === 'not-found' ? 404 : 409, body: { error: verdict.error.code, message: reasonOf(verdict.error) } };
            return notFound('invitation', params.invitationId ?? '');
          }
          const resolved = await authorizedPerson(context, auth);
          if (resolved.ok === false) return { status: 503, body: { error: 'principal-unresolved', message: reasonOf(resolved) } };
          const accepted = await context.store.acceptInvitation(invitation.id, resolved.value.person.id);
          if (accepted.ok === false) return { status: accepted.code === 'not-found' ? 404 : 409, body: { error: accepted.code, message: reasonOf(accepted) } };
          await context.store.appendAudit({ actorKind: 'user', actorRef: resolved.value.person.id, action: 'invitation.accept', target: accepted.value.invitation.id, detail: { teamId: accepted.value.member.teamId, role: accepted.value.member.role } });
          return send('acceptInvitation', 200, { teamId: accepted.value.member.teamId, role: accepted.value.member.role, personId: accepted.value.member.personId });
        },
      },
    ],
  };

  // Teams (#195, D44). These are not team-scoped routes -- there is no team to scope to yet. Creation is
  // guarded by authentication plus the verified person, and the caller becomes the owner in the same
  // operation, because a team nobody owns cannot invite, share, or destroy anything and has no way out of that.
  async function changeMember(scope: Scope, personId: string, role: 'owner' | 'member' | null): Promise<Response_> {
    const changed = await scope.context.store.changeTeamMember(scope.teamId, scope.personId, personId, role);
    if (!changed.ok) return {
      status: changed.code === 'conflict' ? 409 : 404,
      body: { error: changed.code, message: reasonOf(changed) },
    };
    await scope.context.store.appendAudit({
      actorKind: 'user', actorRef: scope.personId, action: role === null ? 'team.member.remove' : 'team.member.role',
      target: scope.teamId, detail: { personId, ...(role === null ? {} : { role }) },
    });
    return { status: 204, body: undefined };
  }

  const teams: ExtensionDescriptor = {
    id: 'teams',
    requires: ['store', 'identity'],
    routes: [
      scoped('GET', '/api/v1/teams/{teamId}/members', 'listTeamMembers', 'team.member.manage', async ({ context, teamId, personId }) => {
        const [members, invitations] = await Promise.all([
          context.store.listTeamMembers(teamId), context.store.listInvitations(teamId),
        ]);
        return send('listTeamMembers', 200, members.map((member) => {
          const invite = invitations.find((record) => record.state === 'accepted' && record.acceptedBy === member.personId);
          return { personId: member.personId, role: member.role, addedAt: member.addedAt,
            self: member.personId === personId, ...(invite ? { invitedAddress: invite.email } : {}) };
        }));
      }),
      scoped('PATCH', '/api/v1/teams/{teamId}/members/{personId}', 'updateTeamMemberRole', 'team.member.manage', async (scope, request, params) => {
        const body = bodyOf<{ role?: unknown }>(request);
        const role = body.ok ? body.value?.role : undefined;
        if (role !== 'member' && role !== 'owner') return badRequest('Choose a team role');
        return changeMember(scope, params.personId ?? '', role);
      }),
      scoped('DELETE', '/api/v1/teams/{teamId}/members/{personId}', 'removeTeamMember', 'team.member.manage',
        (scope, _request, params) => changeMember(scope, params.personId ?? '', null)),
      {
        method: 'GET', path: '/api/v1/teams', operationId: 'listTeams',
        handle: async (request, _params, context) => {
          const auth = await authorize(context, request);
          if (auth.ok === false) return auth.response;
          const resolved = await authorizedPerson(context, auth);
          if (resolved.ok === false) return { status: 503, body: { error: 'principal-unresolved', message: reasonOf(resolved) } };
          const teamIds = await context.store.teamsForPerson(resolved.value.person.id);
          const rows: Array<{ teamId: string; name: string; role: 'owner' | 'member' }> = [];
          // Read from membership, never from a `teamId` the caller supplied: that would be the client
          // asserting its own scope, which is the thing #173 moved out of handlers entirely.
          for (const teamId of teamIds) {
            const [team, member] = await Promise.all([context.store.getTeam(teamId), context.store.getTeamMember(teamId, resolved.value.person.id)]);
            if (team.ok && member.ok) rows.push({ teamId, name: team.value.name, role: member.value.role });
          }
          return send('listTeams', 200, rows);
        },
      },
      {
        method: 'POST', path: '/api/v1/teams', operationId: 'createTeam',
        handle: async (request, _params, context) => {
          const auth = await authorize(context, request);
          if (auth.ok === false) return auth.response;
          const parsed = bodyOf<{ name?: unknown }>(request);
          if (parsed.ok === false) return badRequest(parsed.error);
          if (typeof parsed.value?.name !== 'string' || parsed.value.name.trim().length === 0) return badRequest('name is required');
          const resolved = await authorizedPerson(context, auth);
          if (resolved.ok === false) return { status: 503, body: { error: 'principal-unresolved', message: reasonOf(resolved) } };
          const personId = resolved.value.person.id;
          // Normalised here so the 409 message names the address the caller will actually type, and refused by
          // the schema if it is not a slug at all: `team/name` is a URL segment (D45).
          const name = normaliseName(parsed.value.name);
          const created = await context.store.createTeam({ name });
          if (created.ok === false) {
            const reason = reasonOf(created);
            return created.code === 'conflict' && reason.includes('already exists')
              ? { status: 409, body: { error: created.code, message: reason } } : badRequest(reason);
          }
          const member = await context.store.putTeamMember({ teamId: created.value.id, personId, role: 'owner' });
          if (member.ok === false) {
            // Reported, not papered over -- and no rollback. The first version of this branch called a
            // `deleteTeam` method I had invented for the purpose, which the seam does not have and does not
            // need: a half-applied team is unrecoverable only in theory, because both rows were just read
            // back as existing (the person was resolved above, the team was inserted here). Adding a deletion
            // capability to erase a state that requires the database to have lost a row it just accepted would
            // be a new API for a bug in someone else's transaction -- and dead code the moment it is unwired.
            // If this ever does fire, the operator hears about it through the audit trail and a 503.
            await context.store.appendAudit({ actorKind: 'system', actorRef: 'teams', action: 'team.ownership-failed', target: created.value.id, detail: { personId, reason: reasonOf(member) } });
            return { status: 503, body: { error: member.code, message: `team created but ownership failed: ${reasonOf(member)}` } };
          }
          await context.store.appendAudit({ actorKind: 'user', actorRef: personId, action: 'team.create', target: created.value.id, detail: { name } });
          return send('createTeam', 201, { teamId: created.value.id, name: created.value.name, role: 'owner' });
        },
      },
    ],
  };

  /**
   * Secret delivery and presence (D53). Separate from `instances` because the authority differs: writing a
   * credential is an owner decision while reading presence is what any member needs to finish an install, and
   * one capability per authority is how the policy table stays reviewable.
   */
  const secrets: ExtensionDescriptor = {
    id: 'secrets',
    requires: ['store', 'identity', 'infra'],
    routes: [
      scoped('PUT', '/api/v1/instances/{instanceId}/secrets/{name}', 'putSecret', 'instance.secret.write', async (scope, request, params) => {
        if (deps.starterLaunch || deps.customerLaunch) return { status: 503, body: { error: 'secret-store-unavailable', message: 'Wait for your customer OpenBao connection before sending app secrets.' } };
        // Write-through: the value is handed to the provider and kept nowhere. There is no assignment to a
        // local variable that survives this function, no audit field that could carry it, and the success
        // response is 204 with no body -- an echo would be the leak.
        const id = params.instanceId ?? '';
        const name = params.name ?? '';
        if (!/^[A-Z][A-Z0-9_]{1,119}$/.test(name)) {
          return { status: 400, body: { error: 'invalid-secret-name', message: `"${name.slice(0, 40)}" is not an environment variable name: uppercase letters, digits and underscores, starting with a letter` } };
        }
        const found = await scope.context.store.getInstance(id);
        if (found.ok === false) return notFound('instance', id);
        const body = bodyOf<{ service?: string; environment?: string; value?: string; refresh?: string }>(request);
        if (body.ok === false) return badRequest(body.error);
        const service = body.value?.service;
        const environment = body.value?.environment;
        const value = body.value?.value;
        if (!service || !environment) return badRequest('body must carry service and environment: a credential has to name where it goes');
        if (typeof value !== 'string' || value.length === 0) {
          // An empty value is a deletion the tenant did not ask for. Refusing beats implementing a semantic the
          // contract does not have (there is no DELETE …/secrets/{name} yet, and revoking a credential is not
          // the same act as overwriting it).
          return badRequest('value must be a non-empty string; platfolio has no delete verb for secrets yet, and an empty write is not one');
        }
        const provider = scope.context.infra.forInstance(found.value);
        if (!provider?.putSecretValue || !provider.describe().operations.includes('putSecretValue')) {
          return { status: 501, body: { error: 'provider-cannot-deliver', message: `the selected provider (${found.value.provider}) cannot deliver secrets; the value stays the tenant's to set in their own provider project` } };
        }
        // WHERE the value lands is decided by the platform description, not by whoever holds the value
        // (D52, D53): the registered plan's own secrets entry for this service in this environment carries the
        // source. An undeclared name is refused outright -- platfolio does not invent a custody location on
        // someone's behalf, and a variable no deployment was told to read is not a credential we should place.
        const planResult = await scope.context.store.getPlan(id);
        if (planResult.ok === false) {
          return { status: 400, body: { error: 'no-plan', message: `no plan is registered for "${id}", so platfolio cannot know where "${name}" belongs -- record the plan (from-repository or PUT …/plan) before delivering credentials` } };
        }
        const source = declaredSecretSource(planResult.value.plan, environment, service, name);
        if (source === undefined) {
          return { status: 400, body: { error: 'secret-not-declared', message: `"${name}" is not declared for service "${service}" in environment "${environment}" by the registered plan, and platfolio does not choose a custody location for a credential it was never told about (declare it in the platform description)` } };
        }
        // `refresh` is the maintainer's request made callable: writing a credential can also ask the provider to
        // make the running container pick it up. The DEFAULT is the old behaviour, and the reason is D4 rather
        // than conservatism -- platfolio cannot read the value back, so it cannot know a change happened, so
        // restarting on every delivery would be an unobservable guess with downtime attached. With `auto` the
        // provider does the comparing on the side that holds the value: measured to restart for a changed value
        // and to start nothing for an identical one (docs/research/railway-variable-value-redeploy-2026-11-15.md).
        const refresh = body.value?.refresh === 'auto' ? 'auto' : body.value?.refresh === 'suppress' || body.value?.refresh === undefined ? 'suppress' : undefined;
        if (body.value?.refresh !== undefined && refresh === undefined) {
          return badRequest(`refresh must be "suppress" or "auto"; got an unrecognised value`);
        }
        const delivered = await provider.putSecretValue({ instanceId: id, environment, service, name, value, source, ...(refresh === 'auto' ? { refresh: 'auto' as const } : {}) });
        if (delivered.ok === false) {
          if (delivered.code === 'not-found') return notFound(delivered.reason.includes('environment') ? 'environment' : 'service', id);
          if (delivered.code === 'invalid-value') return badRequest(delivered.reason);
          return { status: 502, body: { error: delivered.code, message: delivered.reason } };
        }
        await scope.context.store.appendAudit({
          actorKind: 'user', actorRef: scope.personId, action: 'secret.deliver', target: id,
          // Names and destinations only. The value is never a candidate for an audit row, and `verified` is not
          // claimed here because presence is read separately, by name, through GET …/secrets.
          // `refresh` is recorded because it is a fact about what the delivery DID to a running service, and
          // it is a word -- redeployed / unchanged / unknown -- never a value and never a digest of one.
          detail: { name, service, environment, ...(delivered.refresh === undefined ? {} : { refresh: delivered.refresh }) },
        });
        return { status: 204, body: undefined };
      }),
      scoped('GET', '/api/v1/instances/{instanceId}/secrets', 'listSecretPresence', 'instance.secret.read', async (scope, request, params) => {
        const id = params.instanceId ?? '';
        const environment = request.query.get('environment') ?? '';
        const service = request.query.get('service') ?? '';
        if (!environment || !service) return badRequest('both environment and service are required: presence is per deployed service, not per tenant');
        const found = await scope.context.store.getInstance(id);
        if (found.ok === false) return notFound('instance', id);
        const planResult = await scope.context.store.getPlan(id);
        if (planResult.ok === false) {
          // The names come from the registered plan, so this endpoint cannot be used to enumerate a tenant's
          // provider environment for variables platfolio never asked about.
          return { status: 400, body: { error: 'no-plan', message: `no plan is registered for "${id}", so platfolio does not know which secret names this service declares -- record the plan (from-repository or PUT …/plan) first` } };
        }
        const names = secretNamesInPlan(planResult.value.plan, environment, service);
        if (names === undefined) {
          return { status: 400, body: { error: 'unknown-service', message: `the registered plan has no service "${service}" in environment "${environment}"` } };
        }
        if (names.length === 0) return send('listSecretPresence', 200, { instanceId: id, environment, service, presence: [] });
        const provider = scope.context.infra.forInstance(found.value);
        if (!provider?.secretPresence || !provider.describe().operations.includes('secretPresence')) {
          // 501 rather than a table of `missing`: "we cannot check" and "it is not there" are different facts,
          // and collapsing them is how an operator rebuilds something that was already correct.
          return { status: 501, body: { error: 'provider-cannot-read-presence', message: `the selected provider (${found.value.provider}) cannot read secret presence` } };
        }
        const presence = await provider.secretPresence({ instanceId: id, environment, service, names });
        return send('listSecretPresence', 200, {
          instanceId: id, environment, service,
          presence: names.map((n) => ({ name: n, state: presence[n] ?? 'unverifiable' })),
        });
      }),
    ],
  };

  const marketplaceCollection = '/api/v1/teams/{teamId}/marketplace/installations';
  const marketplacePath = marketplaceCollection + '/{installationId}';
  const registryPath = '/api/v1/marketplace/installations/{installationId}';
  const claim = (installationId: string) => ({
    ...FREE_STARTER_RELEASE, installationId, repo: templateCatalogEntry(FREE_STARTER_RELEASE.template).repo,
  });
  const marketplaceRoute = (method: string, path: string, operationId: string, handle: (scope: Scope, id: string) => Promise<Response_>) =>
    scoped(method, path, operationId, 'marketplace.manage', async (scope, _request, params) => {
      if (!deps.marketplaceEnabled) return notFound('marketplace installation', '');
      const id = params.installationId ?? '';
      if (!installationIdPattern.test(id)) return badRequest('installationId must be a lowercase UUID v4');
      return handle(scope, id);
    });
  const registryRoute = (
    path: string, operationId: string,
    handle: (context: KernelContext, request: Request, id: string, credentialDigest: string) => Promise<Response_>,
  ): RouteDefinition => ({
    method: 'POST', path, operationId,
    async handle(request, params, context) {
      if (!deps.marketplaceEnabled) return notFound('marketplace installation', '');
      const id = params.installationId ?? '';
      if (!installationIdPattern.test(id)) return badRequest('installationId must be a lowercase UUID v4');
      const credential = bearerToken(request.headers.authorization);
      if (!credential || !registryCredentialPattern.test(credential)) return notFound('marketplace installation', '');
      return handle(context, request, id, digestCredential(credential));
    },
  });
  const marketplace: ExtensionDescriptor = {
    id: 'marketplace',
    requires: ['identity', 'store'],
    routes: [
      scoped('POST', '/api/v1/teams/{teamId}/marketplace/releases', 'publishMarketplaceRelease', 'marketplace.manage',
        async ({ context, teamId, personId }, request) => {
          if (!deps.marketplaceEnabled || teamId !== deps.marketplacePublisherTeam) return notFound('marketplace publisher', '');
          const parsed = MarketplaceReleasePublicationSchema.safeParse(request.body);
          if (request.bodyError || !parsed.success) return badRequest('Supply a template, stable version, installer and full source commit.');
          const release = parsed.data;
          const { template, version, revision, installer, image } = release;
          if (installer !== marketplaceInstaller(template) || (template === 'shared-identity') !== (image !== undefined)) {
            return badRequest('Choose a supported installer and include an image digest for Shared Identity.');
          }
          const conflict = () => ({ status: 409, body: { error: 'release-already-published', message: 'This version has a different pin. Publish a new version.' } });
          const existing = [...MARKETPLACE_RELEASES, ...await context.store.listMarketplaceReleases()]
            .find((entry) => entry.template === template && entry.version === version);
          if (existing) return existing.revision === revision && existing.installer === installer && existing.image === image
            ? { status: 204, body: undefined } : conflict();
          const scm = new GitScm();
          let source;
          try {
            source = await readTemplate((target) => scm.readRepositoryFile(target), templateCatalogEntry(template), revision);
          } catch {
            return { status: 503, body: { error: 'release-source-unavailable', message: 'Verify the commit is available in the public template repository and try again.' } };
          }
          try {
            if (template === 'starter-web') validateStarterSource(source.compose, source.inventory, version);
            else if (template === 'starter-worker') validateWorkerSource(source.compose, source.inventory ?? '', version);
            else validateIdentitySource(source, version, image!);
          } catch {
            return badRequest('The pinned source does not match the version or the supported installer topology.');
          }
          const result = await context.store.publishMarketplaceRelease(release);
          if (result === 'conflict') return conflict();
          if (result === 'created') await context.store.appendAudit({
            actorKind: 'user', actorRef: personId, action: 'marketplace.publish', target: `${template}@${version}`,
            detail: { teamId, commit: revision },
          });
          return { status: 204, body: undefined };
        }),
      scoped('GET', marketplaceCollection, 'listMarketplaceInstallations', 'marketplace.manage', async ({ context, teamId }) =>
        deps.marketplaceEnabled ? send('listMarketplaceInstallations', 200, await context.store.listMarketplaceInstallations(teamId))
          : notFound('marketplace installations', '')),
      marketplaceRoute('PUT', marketplacePath, 'connectMarketplaceInstallation', async ({ context, teamId }, id) =>
        await context.store.connectMarketplaceInstallation(teamId, id) ? { status: 204, body: undefined } : notFound('marketplace installation', '')),
      marketplaceRoute('DELETE', marketplacePath, 'disconnectMarketplaceInstallation', async ({ context, teamId }, id) =>
        await context.store.disconnectMarketplaceInstallation(teamId, id) ? { status: 204, body: undefined } : notFound('marketplace installation', '')),
      marketplaceRoute('POST', `${marketplacePath}/claim`, 'claimFreeMarketplaceRelease', async ({ context, teamId, personId }, id) => {
        if (!await context.store.marketplaceInstallationConnected(teamId, id)) return notFound('marketplace installation', '');
        const release = FREE_STARTER_RELEASE;
        await context.store.appendAudit({ actorKind: 'user', actorRef: personId, action: 'marketplace.claim', target: id,
          detail: { teamId, template: release.template, commit: release.revision } });
        return send('claimFreeMarketplaceRelease', 200, claim(id));
      }),
      marketplaceRoute('POST', `${marketplacePath}/enrollment`, 'issueMarketplaceEnrollment', async ({ context, teamId }, id) => {
        const enrollmentCode = randomBytes(32).toString('base64url');
        const expiresAt = new Date(nowOf(deps).getTime() + 15 * 60_000).toISOString();
        if (!await context.store.issueMarketplaceEnrollment(teamId, id, digestCredential(enrollmentCode), expiresAt)) {
          return notFound('marketplace installation', '');
        }
        return { ...send('issueMarketplaceEnrollment', 201, { enrollmentCode, expiresAt }), headers: { 'cache-control': 'no-store' } };
      }),
      registryRoute(`${registryPath}/enrollment`, 'redeemMarketplaceEnrollment', async (context, request, id, enrollmentDigest) => {
        const body = bodyOf<{ registryDigest?: unknown }>(request);
        const registryDigest = body.ok ? body.value?.registryDigest : undefined;
        if (typeof registryDigest !== 'string' || !/^[a-f0-9]{64}$/.test(registryDigest) || registryDigest === enrollmentDigest) {
          return badRequest('Supply the SHA-256 verifier for the installation credential');
        }
        return await context.store.redeemMarketplaceEnrollment(id, enrollmentDigest, registryDigest, nowOf(deps).toISOString())
          ? { status: 204, body: undefined } : notFound('marketplace installation', '');
      }),
      registryRoute(`${registryPath}/catalog`, 'getEnrolledMarketplaceCatalog', async (context, request, id, registryDigest) => {
        if (!await context.store.verifyMarketplaceCredential(id, registryDigest)) return notFound('marketplace installation', '');
        const entries = request.query.get('format') === 'releases'
          ? marketplaceCatalog(await context.store.listMarketplaceReleases()) : MARKETPLACE_RELEASES;
        return { ...send('getEnrolledMarketplaceCatalog', 200, entries), headers: { 'cache-control': 'no-store' } };
      }),
      registryRoute(`${registryPath}/claim`, 'claimEnrolledMarketplaceRelease', async (context, _request, id, registryDigest) => {
        if (!await context.store.verifyMarketplaceCredential(id, registryDigest)) return notFound('marketplace installation', '');
        return send('claimEnrolledMarketplaceRelease', 200, claim(id));
      }),
      registryRoute(`${registryPath}/disconnect`, 'revokeEnrolledMarketplaceCredential', async (context, _request, id, registryDigest) =>
        await context.store.revokeMarketplaceCredential(id, registryDigest)
          ? { status: 204, body: undefined, headers: { 'cache-control': 'no-store' } }
          : notFound('marketplace installation', '')),
    ],
  };

  const customer = deps.customerLaunch;
  let railwayReturn: { state: string; path: string; until: number } | undefined;
  const unavailable = () => ({ status: 503, body: { error: 'launcher-setup-unavailable', message: 'Check the customer worker, OpenBao and Railway connection, then try again.' } });
  const relay = async (teamId: string, operation: string, action: Parameters<NonNullable<typeof customer>['call']>[0], body?: object) => {
    if (!customer || customer.teamId !== teamId) return notFound('launch', 'starter');
    let output = await customer.call(action, body);
    // Older workers reject the opt-in. Their original setup reply still describes the existing installation.
    if (action === 'setup' && !output.ok && output.status === 400) output = await customer.call('setup');
    if (!output.ok && output.status === 409 && (action === 'start' || action === 'template-start')) {
      return { status: 409, body: { error: 'marketplace-release-unavailable',
        message: 'Check Marketplace in Connections, then open Choose template and select an available release.' } };
    }
    if (!output.ok && output.status === 400 && (action === 'template-start' || action === 'template-restore')) {
      return badRequest('Generate a new encrypted admin credential if this app has not finished its first launch.');
    }
    if (!output.ok) return unavailable();
    return action === 'unlock' ? { status: 204, body: null } : send(operation, 200, output.body);
  };
  const privateMarketplacePath = '/api/v1/teams/{teamId}/marketplace/connection';
  const marketplaceUnavailable = () => ({
    status: 503,
    body: { error: 'marketplace-unavailable', message: 'Check that OpenBao is unlocked and the marketplace is reachable, then try again.' },
  });
  const privateMarketplace: ExtensionDescriptor = {
    id: 'private-marketplace',
    requires: ['identity', 'store'],
    routes: [
      scoped('GET', privateMarketplacePath, 'getPrivateMarketplaceConnection', 'marketplace.manage', async ({ teamId }) => {
        if (!customer || customer.teamId !== teamId) return notFound('marketplace connection', '');
        const result = await customer.call('marketplace-status');
        return result.ok ? { ...send('getPrivateMarketplaceConnection', 200, result.body), headers: { 'cache-control': 'no-store' } }
          : marketplaceUnavailable();
      }),
      scoped('POST', privateMarketplacePath, 'enrollPrivateMarketplaceConnection', 'marketplace.manage', async ({ teamId }, request) => {
        if (!customer || customer.teamId !== teamId) return notFound('marketplace connection', '');
        const body = bodyOf<{ handoff?: unknown }>(request);
        const handoff = body.ok ? body.value?.handoff : undefined;
        if (typeof handoff !== 'string' || !/^[0-9a-f-]{36}:[A-Za-z0-9_-]{43}$/.test(handoff)) return badRequest('Paste the complete marketplace connection code');
        const result = await customer.call('marketplace-enroll', { handoff });
        if (!result.ok || result.body === 'unavailable') return marketplaceUnavailable();
        return result.body === 'enrolled' ? { status: 204, body: null } :
          { status: 409, body: { error: 'marketplace-code-refused', message: 'Check the connection code and whether this installation is already connected.' } };
      }),
    ],
  };
  const domainPath = '/api/v1/instances/{instanceId}/environments/{environment}/custom-domains';
  const domainConflict = (message: string) => ({ status: 409, body: { error: 'domain-conflict', message } });
  async function hostedDomains({ context, teamId, personId }: Scope, params: Record<string, string>,
    operation: 'listHostedCustomDomains' | 'attachHostedCustomDomain' | 'detachHostedCustomDomain'): Promise<Response_> {
    const instanceId = params.instanceId ?? '';
    if (!customer || customer.teamId !== teamId || params.environment !== 'staging') return notFound('hosted domains', instanceId);
    const hosting = await context.store.getHostedStarter(instanceId);
    if (!hosting.ok || !hosting.value.origin) return notFound('hosted domains', instanceId);
    if (hosting.value.state !== 'live') return domainConflict('Restore the app before managing its public address.');
    const action = operation === 'listHostedCustomDomains' ? 'domains-list' :
      operation === 'attachHostedCustomDomain' ? 'domain-attach' : 'domain-detach';
    const hostname = action === 'domains-list' ? undefined : customHostname(params.hostname ?? '');
    if (action !== 'domains-list' && !hostname) return badRequest('Enter a hostname such as staging.example.com without https, a path, or a wildcard');
    const result = await customer.call(action, {
      projectId: hosting.value.projectId, deploymentId: hosting.value.deploymentId, ...(hostname ? { hostname } : {}),
    });
    if (!result.ok) return unavailable();
    const body = result.body as { outcome?: string; domains?: unknown; domain?: unknown } | null;
    if (body?.outcome === 'conflict') return domainConflict('Wait for the app or current update to finish. Remove any existing custom hostname before adding another.');
    if (body?.outcome === 'not-available') return domainConflict('Railway could not reserve this hostname. Check that it belongs to a public DNS zone and is available.');
    if (action === 'domains-list' && body?.outcome === 'listed') return send(operation, 200, body.domains);
    if (action === 'domain-attach' && body?.outcome === 'attached') {
      const response = send(operation, 200, body.domain);
      if (response.status === 200) await context.store.appendAudit({ actorKind: 'user', actorRef: personId,
        action: 'domain.attach', target: instanceId, detail: { hostname: hostname!, environment: 'staging' } });
      return response;
    }
    if (action === 'domain-detach' && body?.outcome === 'detached') {
      await context.store.appendAudit({ actorKind: 'user', actorRef: personId,
        action: 'domain.detach', target: instanceId, detail: { hostname: hostname!, environment: 'staging' } });
      return { status: 204, body: undefined };
    }
    return unavailable();
  }
  const launchPath = '/api/v1/teams/{teamId}/starter-launch';
  type LaunchTemplate = PrivateLaunchTemplate | typeof FREE_STARTER_RELEASE.template;
  const scopedLaunch = (method: string, suffix: string, operation: string,
    handle: (scope: Scope, request: Request, template: LaunchTemplate) => Promise<Response_>) =>
    scoped(method, launchPath + suffix, operation, 'marketplace.manage', async (scope, request) => {
      const selected = request.query.getAll('template');
      if (selected.length === 0) return handle(scope, request, FREE_STARTER_RELEASE.template);
      const template = PrivateLaunchTemplateSchema.safeParse(selected[0]);
      if (selected.length !== 1 || !template.success) return badRequest('Choose an installable template.');
      return handle(scope, request, template.data);
    });
  const brandPath = '/api/v1/instances/{instanceId}/environments/{environment}/configuration/starter-brand';
  async function hostedBrand({ context, teamId, personId }: Scope, request: Request, params: Record<string, string>,
    operation: 'getHostedStarterBrand' | 'updateHostedStarterBrand'): Promise<Response_> {
    const instanceId = params.instanceId ?? '';
    if (!customer || customer.teamId !== teamId || params.environment !== 'staging') return notFound('hosted setting', instanceId);
    const hosting = await context.store.getHostedStarter(instanceId);
    if (!hosting.ok) return notFound('hosted setting', instanceId);
    const conflict = () => ({ status: 409, body: { error: 'conflict', message: 'Finish the current setup or wait for the deployment to be recorded, then try again.' } });
    if (hosting.value.state !== 'live') return conflict();
    const target = { projectId: hosting.value.projectId, deploymentId: hosting.value.deploymentId };
    const editing = operation === 'updateHostedStarterBrand';
    const input = editing ? StarterBrandChangeSchema.safeParse(request.body) : undefined;
    if (input && (request.bodyError || !input.success)) return badRequest('Use 1–60 characters, starting with a letter or number. Use plain letters, numbers, spaces or basic punctuation.');
    const result = input?.success ? await customer.call('brand-apply', { ...target, value: input.data.value })
      : await customer.call('brand-read', target);
    if (!result.ok) return unavailable();
    const body = result.body as { outcome?: string; configuration?: unknown } | null;
    if (body?.outcome === 'conflict') return conflict();
    if (!editing && body?.outcome === 'read') return { ...send(operation, 200, body.configuration), headers: { 'cache-control': 'no-store' } };
    if (editing && body?.outcome === 'requested') {
      await context.store.appendAudit({ actorKind: 'user', actorRef: personId, action: 'configuration.request', target: instanceId,
        detail: { name: 'UI_BRAND', environment: 'staging' } });
      return send(operation, 202, { state: 'requested' });
    }
    return unavailable();
  }
  const launcher: ExtensionDescriptor = {
    id: 'starter-launch',
    requires: ['identity', 'store'],
    routes: [
      scoped('GET', brandPath, 'getHostedStarterBrand', 'instance.read', (scope, request, params) =>
        hostedBrand(scope, request, params, 'getHostedStarterBrand')),
      scoped('PUT', brandPath, 'updateHostedStarterBrand', 'marketplace.manage', (scope, request, params) =>
        hostedBrand(scope, request, params, 'updateHostedStarterBrand')),
      scoped('GET', domainPath, 'listHostedCustomDomains', 'instance.read', (scope, _request, params) =>
        hostedDomains(scope, params, 'listHostedCustomDomains')),
      scoped('PUT', domainPath + '/{hostname}', 'attachHostedCustomDomain', 'marketplace.manage', (scope, _request, params) =>
        hostedDomains(scope, params, 'attachHostedCustomDomain')),
      scoped('DELETE', domainPath + '/{hostname}', 'detachHostedCustomDomain', 'marketplace.manage', (scope, _request, params) =>
        hostedDomains(scope, params, 'detachHostedCustomDomain')),
      scopedLaunch('GET', '', 'getStarterLaunch', async ({ teamId, context }, _request, template) => {
        const extraTemplate = template !== FREE_STARTER_RELEASE.template;
        if (!extraTemplate && deps.starterLaunch?.teamId === teamId) return send('getStarterLaunch', 200, await deps.starterLaunch.read());
        if (!customer || customer.teamId !== teamId) return notFound('launch', 'starter');
        const report = extraTemplate ? await customer.call('template-report', { template })
          : await customer.call('report');
        if (!report.ok) return unavailable();
        const link = await hostedStarterLink(context.store, teamId, report.body);
        return send('getStarterLaunch', 200, { ...(report.body as object), removedProjectId: undefined, ...link });
      }),
      scopedLaunch('POST', '', 'startStarterLaunch', async ({ teamId }, request, template) => {
        const body = bodyOf<RequestBodyOf<'startStarterLaunch'>>(request);
        if (!body.ok || request.bodyError) return badRequest('Choose an available template release.');
        const selection = body.value?.release;
        if (selection !== undefined && !MarketplaceReleaseSelectionSchema.safeParse(selection).success) return badRequest('Choose an available template release.');
        const pin = selection === undefined ? {} : { release: selection };
        if (template === SHARED_IDENTITY_RELEASE.template) {
          if (customer?.teamId !== teamId) return notFound('launch', '');
          const bootstrap = body.value?.bootstrap;
          if (bootstrap === undefined && selection === undefined) return relay(teamId, 'startStarterLaunch', 'template-restore', { template });
          if (!bootstrap || !/^[A-Za-z0-9+/]{512}$/.test(bootstrap)) return badRequest('Generate and save the Shared Identity admin credential.');
          return relay(teamId, 'startStarterLaunch', 'template-start', { template, bootstrap, ...pin });
        }
        if (template === STARTER_WORKER_RELEASE.template) return relay(teamId, 'startStarterLaunch', 'template-start', { template, ...pin });
        return deps.starterLaunch?.teamId === teamId
          ? send('startStarterLaunch', 200, await deps.starterLaunch.start()) : relay(teamId, 'startStarterLaunch', 'start', selection === undefined ? undefined : pin);
      }),
      scopedLaunch('POST', '/remove', 'removeStarterLaunch', async ({ teamId, context }, request, template) => {
        const extraTemplate = template !== FREE_STARTER_RELEASE.template;
        if (customer?.teamId !== teamId && (extraTemplate || deps.starterLaunch?.teamId !== teamId)) return notFound('launch', '');
        const body = bodyOf<{ data: 'keep' | 'wipe'; confirmation?: string }>(request);
        if (!body.ok || !body.value || !['keep', 'wipe'].includes(body.value.data)) return badRequest('Select keep data or wipe data');
        if (body.value.data === 'wipe' && body.value.confirmation !== template) return badRequest(`Type ${template} to confirm deletion of its data`);
        const instance = (await context.store.listInstances(teamId)).find(({ name }) => name === template);
        if (instance && await hasIdentityClient(context.store, instance.id)) {
          return send('removeStarterLaunch', 409, { error: 'conflict', message: 'Revoke the app’s identity clients before removing it.' });
        }
        const hosting = instance && await context.store.getHostedStarter(instance.id);
        if (instance && hosting?.ok) {
          const consumers = await context.store.listConsumers(instance.id);
          if (consumers.length) return { status: 409, body: { error: 'conflict', message: `Removing this app would strand: ${bindingImpact(consumers).join('; ')}` } };
        }
        if (extraTemplate) return relay(teamId, 'removeStarterLaunch', 'template-remove', { template, data: body.value.data });
        return deps.starterLaunch?.teamId === teamId
          ? send('removeStarterLaunch', 200, await deps.starterLaunch.remove(body.value.data))
          : relay(teamId, 'removeStarterLaunch', 'remove', { data: body.value.data });
      }),
      scoped('GET', launchPath + '/setup', 'getStarterLaunchSetup', 'marketplace.manage',
        async ({ teamId }) => relay(teamId, 'getStarterLaunchSetup', 'setup', { identityPolicy: true })),
      scoped('POST', launchPath + '/openbao', 'initializeStarterOpenBao', 'marketplace.manage', async ({ teamId }, request) => {
        const body = bodyOf<{ publicKey?: unknown }>(request);
        const key = body.ok ? body.value?.publicKey : undefined;
        if (typeof key !== 'string' || !/^[a-zA-Z0-9+/=]{500,1024}$/.test(key)) return badRequest('Choose an owner recovery key file');
        return relay(teamId, 'initializeStarterOpenBao', 'initialize', { publicKey: key });
      }),
      scoped('POST', launchPath + '/openbao/unlock', 'unlockStarterOpenBao', 'marketplace.manage', async ({ teamId }, request) => {
        const operation = 'unlockStarterOpenBao';
        if (request.bodyError || !validateRequestBody(spec(), operation, request.body).ok) return badRequest('Choose the OpenBao recovery file');
        return relay(teamId, operation, 'unlock', request.body as RequestBodyOf<typeof operation>);
      }),
      scoped('POST', launchPath + '/railway', 'beginStarterRailwayAuthorization', 'marketplace.manage',
        async ({ teamId, context }, request) => {
          const operation = 'beginStarterRailwayAuthorization';
          if (request.bodyError || !validateRequestBody(spec(), operation, request.body).ok) return badRequest('Choose a workspace page to return to.');
          const input = request.body as RequestBodyOf<typeof operation> | undefined;
          const path = workspaceReturnPath(input?.returnPath);
          if (input) {
            const team = await context.store.getTeam(teamId);
            const route = matchWorkspaceRoute(path ?? '');
            if (!path || path.includes('?') || !team.ok || (route.kind !== 'launch' &&
                (!(route.kind === 'team-launch' || route.kind === 'team-connections' || route.kind === 'instance-setup') ||
                  route.team !== team.value.name))) return badRequest('Choose a page in this workspace to return to.');
          }
          const response = await relay(teamId, operation, 'authorize');
          if (response.status === 200) {
            const state = new URL((response.body as SuccessOf<typeof operation>).authorizationUrl).searchParams.get('state');
            railwayReturn = path && state && /^[A-Za-z0-9_-]{43}$/.test(state)
              ? { state, path, until: Date.now() + 5 * 60_000 } : undefined;
          }
          return response;
        }),
      {
        method: 'GET', path: RAILWAY_AUTHORIZATION_CALLBACK, operationId: 'completeStarterRailwayAuthorization',
        async handle(request) {
          if (!customer) return notFound('launch', 'starter');
          const values = ['code', 'state', 'iss', 'error'].map((key) => request.query.get(key) ?? '');
          if (values.some((value) => value.length > 1024) || !/^[a-zA-Z0-9_-]{43}$/.test(values[1]!)) return notFound('launch', 'starter');
          const [code, state, issuer, error] = values;
          const destination = railwayReturn?.state === state ? railwayReturn : undefined;
          if (destination) railwayReturn = undefined;
          const result = await customer.call('callback', { code, state, issuer, error });
          const location = new URL(destination && destination.until > Date.now() ? destination.path : customer.returnTo, customer.returnTo);
          location.searchParams.set('railway', result.ok && result.body === true ? 'connected' : 'retry');
          return { status: 303, body: null, headers: { location: location.href, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } };
        },
      },
    ],
  };

  const deliveryRuleSchema = NotificationRuleSchema.pick({ event: true, enabled: true, environment: true });
  async function saveNotification(scope: Scope, request: Request, params: Record<string, string>, operation: 'createNotificationRule' | 'updateNotificationRule') {
    const input = deliveryRuleSchema.safeParse(request.body);
    if (request.bodyError || !input.success) return badRequest('Choose an app event and environment');
    const result = await scope.context.store.saveNotificationRule(scope.personId, {
      ...input.data, instanceId: params.instanceId ?? '', ...(params.ruleId ? { id: params.ruleId } : {}),
    });
    if (!result.ok) return { status: result.code === 'conflict' ? 409 : 404, body: { error: result.code, message: reasonOf(result) } };
    return send(operation, operation === 'updateNotificationRule' ? 200 : 201, result.value);
  }
  const rulePath = '/api/v1/instances/{instanceId}/notification-rules';
  const notifications: ExtensionDescriptor = {
    id: 'notifications',
    requires: ['store', 'identity'],
    routes: [
      {
        method: 'GET', path: '/api/v1/me/notifications', operationId: 'listMyNotifications',
        async handle(request, _params, context) {
          const auth = await authorize(context, request);
          if (!auth.ok) return auth.response;
          const resolved = await authorizedPerson(context, auth);
          if (!resolved.ok) return { status: 503, body: { error: 'principal-unresolved', message: reasonOf(resolved) } };
          return send('listMyNotifications', 200, await listNotificationMatches(context.store, resolved.value.person.id));
        },
      },
      scoped('POST', rulePath, 'createNotificationRule', 'instance.read',
        (scope, request, params) => saveNotification(scope, request, params, 'createNotificationRule')),
      scoped('PUT', rulePath + '/{ruleId}', 'updateNotificationRule', 'instance.read',
        (scope, request, params) => saveNotification(scope, request, params, 'updateNotificationRule')),
      scoped('DELETE', rulePath + '/{ruleId}', 'deleteNotificationRule', 'instance.read', async ({ context, personId }, _request, params) =>
        await context.store.removeNotificationRule(personId, params.instanceId ?? '', params.ruleId ?? '')
          ? { status: 204, body: undefined } : notFound('notification rule', params.ruleId ?? '')),
    ],
  };

  const availability: ExtensionDescriptor = {
    id: 'app-availability',
    requires: ['store', 'identity'],
    routes: [
      scoped('GET', '/api/v1/instances/{instanceId}/status', 'getHostedAppStatus', 'instance.read', async ({ context }, _request, params) => {
        const status = await hostedAppStatus(context.store, params.instanceId ?? '');
        return status ? send('getHostedAppStatus', 200, status) : notFound('app checks', params.instanceId ?? '');
      }),
    ],
  };

  const catalog: ExtensionDescriptor = {
    id: 'template-catalog',
    requires: ['identity', 'store'],
    routes: [{
      method: 'GET', path: '/api/v1/marketplace/catalog', operationId: 'getPublicMarketplaceCatalog',
      async handle(_request, _params, context) {
        const catalog = customer
          ? await customer.call('marketplace-public-catalog')
          : { ok: true, body: marketplaceCatalog(await context.store.listMarketplaceReleases())
            .filter(({ template }, index, releases) => releases.findIndex((release) => release.template === template) === index) };
        if (!catalog.ok) return { status: 503, body: { error: 'marketplace-unavailable', message: 'The public template catalog is unavailable. Try again shortly.' } };
        return { ...send('getPublicMarketplaceCatalog', 200, catalog.body), headers: { 'cache-control': 'no-store' } };
      },
    }, {
      method: 'GET', path: '/api/v1/templates', operationId: 'listInstallableTemplates',
      async handle(request, _params, context) {
        const auth = await authorize(context, request);
        if (!auth.ok) return auth.response;
        const result = customer ? await customer.call('marketplace-catalog') : {
          ok: true, body: deps.marketplaceEnabled
            ? marketplaceCatalog(await context.store.listMarketplaceReleases()) : MARKETPLACE_RELEASES,
        };
        return result.ok ? { ...send('listInstallableTemplates', 200, result.body), headers: { 'cache-control': 'no-store' } }
          : marketplaceUnavailable();
      },
    }],
  };

  const setup = privateSetup(deps.privateSetup, deps.hubIdentityFetch);
  const extensions = [core, instances, hostingLifecycle(scoped), dispatches, audit, teams, bindings, sharedIdentityBinding(scoped), identityClient(scoped, customer), invitations, secrets, controller, marketplace,
    privateMarketplaceInstall(scoped, customer),
    privateReleaseUpdates(scoped, customer),
    privateRecoveryCheckpoints(scoped, customer),
    githubMarketplace(scoped, deps.marketplaceEnabled ? deps.artifacts : undefined, deps.build.commit),
    platformCatalog(deps.marketplaceEnabled ?? false, scoped, (suffix, operationId, handle) => registryRoute(registryPath + suffix, operationId, handle),
      deps.artifacts, customer, deps.marketplacePublisherTeam, deps.invitationOrigin, deps.marketplaceConnect, Boolean(deps.marketplaceCoverage)),
    marketplaceCheckout(scoped, deps.marketplaceEnabled ?? false, deps.marketplaceCheckout, deps.developmentSubscriptions,
      deps.now, deps.marketplaceConnect, deps.marketplaceCheckoutPolicy, deps.marketplaceCoverage),
    developmentSubscriptions(scoped, deps, authorizeLocal),
    supportFeedback(scoped, deps.support, async (context, request) => {
      const auth = await authorizeLocal(context, request);
      if (!auth.ok) return auth;
      const resolved = await authorizedPerson(context, auth);
      return resolved.ok ? { ok: true, personId: resolved.value.person.id, issuer: auth.claims.issuer } :
        { ok: false, response: { status: 503, body: { error: 'principal-unresolved', message: 'Could not check your account. Try again.' } } };
    }, deps.hubIdentityFetch, deps.now, deps.supportWorker, deps.notificationDirectory,
      deps.spokeSignInRegistration?.trust.issuer ?? deps.hubIdentity?.issuer, deps.developmentSubscriptions),
    installationLaunch(scoped, deps.installation, deps.hubBootstrapKey, deps.hubIdentityFetch, deps.hubSignInRegistrar), privateMarketplace, launcher, catalog, availability, notifications,
    notificationEmail(authorizeLocal, now, deps.notificationDirectory, deps.invitationOrigin),
    accountProfile(authorizeLocal, deps.accountIssuer),
    hubSignIn(scoped, deps.marketplaceEnabled ? undefined : deps.customerLaunch?.teamId, deps.hubIdentity, deps.hubIdentityFetch, deps.spokeSignInRegistration), setup.extension];
  return extensions.map((extension) => ({ ...extension, ...(extension.routes ? { routes: extension.routes.map(setup.guard) } : {}) }));
}

export type { VerifiedClaims };
