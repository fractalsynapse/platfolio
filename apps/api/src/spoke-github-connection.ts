import { randomBytes, randomUUID } from 'node:crypto';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { customerLaunch, type BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import type { StarterRepository } from '@platfolio/deployments/starter-review';
import type { ReadCompose } from '@platfolio/deployments/drafts';
import { GITHUB_CONNECTION_CALLBACK, GithubComposeFileSchema, GithubComposeFilesPageSchema, GithubConnectionStatusSchema, GithubTagPageSchema, GithubStarterPreviewSchema, type GithubDisconnect, githubConnectionConfig, githubConnectionOwner, githubInstallationTarget, githubRegistrationTarget,
  type GithubConnectionOwner } from '../../../packages/contracts/src/github-connection.ts';
import { integrationCallback } from './integration-callback.ts';
import type { OperatorInput } from './protected-operation.ts';

type Flow = components['schemas']['BrowserFlow'];
type Attempt = { state: string; actorId: string; account: GithubConnectionOwner; path: string; flow: Flow };

export function bindSpokeGithubConnection(contract: ProductContract, context: KernelContext, config: BootConfig,
  siteOrigin: string, apiOrigin: string, request: typeof fetch) {
  const customer = config.customerLaunch;
  if (!customer) return;
  const { teamId } = customer;
  const { store } = context;
  const worker = customerLaunch(customer, request);
  let pending: Attempt | undefined;
  let completing = false;
  let generation = 0;

  async function snapshot() {
    const result = await worker.call('github-connection-status');
    const value = GithubConnectionStatusSchema.safeParse(result.ok ? result.body : undefined);
    return value.success ? value.data : { status: 'failed' as const, slug: undefined };
  }

  async function status(): Promise<components['schemas']['Connection']> {
    const value = await snapshot();
    return { id: 'github', integrationId: 'github', teamId, label: 'GitHub', status: value.status,
      ...('repositories' in value && value.repositories ? { allowedResources: value.repositories } : {}),
      ...('organization' in value && value.organization ? { githubOrganization: value.organization } : {}),
      evidence: { source: 'worker', freshness: 'current', observedAt: new Date().toISOString(),
        result: value.status === 'verified' ? 'verified' : value.status === 'pending' ? 'pending' : 'unknown',
        ...(value.slug ? { reference: value.slug } : {}) } };
  }

  const readCompose: ReadCompose = async (scope, source) => {
    if (scope.teamId !== teamId) return;
    const result = await worker.call('github-compose-source', source, scope.appId);
    const file = GithubComposeFileSchema.safeParse(result.ok ? result.body : undefined);
    if (file.success && (!('commit' in source) || file.data.commit === source.commit) && file.data.tag === source.tag && file.data.composePath === source.composePath &&
        file.data.repository.toLowerCase() === source.repository.toLowerCase()) return file.data;
  };

  async function listTags(repository: string, page: number, limit: number) {
    const result = await worker.call('github-repository-tags', { repository, page, limit });
    if (result.status === 404) return { status: 404 } as const;
    const parsed = GithubTagPageSchema.safeParse(result.ok ? result.body : undefined);
    return parsed.success ? { status: 200, body: parsed.data } as const : { status: 503 } as const;
  }
  async function listComposeFiles(input: Extract<import('@platfolio/contracts').CustomerHostingCommand, { action: 'github-compose-files' }>['body']) {
    const result = await worker.call('github-compose-files', input);
    if (result.status === 404 || result.status === 409) return { status: result.status } as const;
    const parsed = GithubComposeFilesPageSchema.safeParse(result.ok ? result.body : undefined);
    return parsed.success ? { status: 200, body: parsed.data } as const : { status: 503 } as const;
  }

  const starter: StarterRepository = {
    async inspect(scope, input) {
      if (scope.teamId !== teamId) return;
      const result = await worker.call('github-starter-inspect', input);
      const preview = GithubStarterPreviewSchema.safeParse(result.ok ? result.body : undefined);
      if (preview.success && preview.data.destination.repository.toLowerCase() === input.repository.toLowerCase()) return preview.data;
    },
    async publish(scope, input) {
      if (scope.teamId !== teamId) return;
      const result = await worker.call('github-starter-publish', input);
      const verified = result.ok ? result.body as { commit?: unknown } | null : undefined;
      if (verified?.commit === input.expected.commit) return input.expected.commit;
    },
  };

  const provider = integrationCallback(contract, siteOrigin, 'github', async ({ code, state, error }) => {
    if (completing || !pending || pending.state !== state || Date.parse(pending.flow.expiresAt) <= Date.now()) return;
    const attempt = pending;
    pending = undefined;
    completing = true;
    generation++;
    try {
      const member = await store.getTeamMember(teamId, attempt.actorId);
      if (!member.ok || member.value.role !== 'owner') return;
      if (error || !/^[0-9a-f]{20,256}$/i.test(code)) return attempt.path + '?github=retry';
      const result = await worker.call('github-register', { ...attempt.account, siteOrigin, state, code });
      return attempt.path + (result.ok && result.body === true ? '?github=registered' : '?github=retry');
    } finally { completing = false; }
  });

  async function authorize({ operator, path, body }: OperatorInput, reconnect: boolean) {
    if (path.teamId !== teamId) return { status: 404 } as const;
    const actorId = operator.person.id;
    const member = await store.getTeamMember(teamId, actorId);
    if (!member.ok) return { status: 404 } as const;
    if (member.value.role !== 'owner') return { status: 403 } as const;
    const input = body as components['schemas']['ConnectionCreate'] | components['schemas']['FlowStart'];
    if (input.continuation !== 'connection-detail') return { status: 422, reason: 'Start from this workspace’s GitHub connection.' } as const;
    if (completing) return { status: 409, reason: 'A GitHub authorization is being processed.' } as const;
    const revision = generation;
    const current = await snapshot();
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
    if (reconnect) {
      if (!current.slug) return { status: 409, reason: 'Connect a GitHub account first.' } as const;
      return { status: 200, body: { id, href: githubInstallationTarget(current.slug), expiresAt } } as const;
    }
    if (current.slug) return { status: 409, reason: 'Reuse the GitHub App already registered for this workspace.' } as const;
    if (current.status === 'failed') return { status: 503, reason: 'Check that secret storage is ready, then try again.' } as const;
    const account = 'integrationId' in input ? githubConnectionOwner(input.resource) : undefined;
    if (!account) return { status: 422, reason: 'Choose a personal account or organization and enter its GitHub name.' } as const;
    const team = await store.getTeam(teamId);
    if (!team.ok) return { status: 404 } as const;
    const destination = '/dashboard/teams/' + encodeURIComponent(team.value.name) + '/connections/github';
    if (completing || revision !== generation) return { status: 409, reason: 'A GitHub authorization is being processed.' } as const;
    if (pending && Date.parse(pending.flow.expiresAt) > Date.now()) {
      if (pending.actorId !== actorId || pending.account.account !== account.account ||
          pending.account.kind !== account.kind) {
        return { status: 409, reason: 'A GitHub registration is already open. Complete it or wait for it to expire.' } as const;
      }
      return { status: 200, body: pending.flow } as const;
    }
    const state = randomBytes(32).toString('base64url');
    const callback = new URL(GITHUB_CONNECTION_CALLBACK, apiOrigin).href;
    const settings = githubConnectionConfig(account, state, siteOrigin, callback, new URL(destination, siteOrigin).href);
    const flow = { id, href: githubRegistrationTarget(settings, state), expiresAt };
    pending = { actorId, account, state, path: destination, flow };
    return { status: 200, body: flow } as const;
  }

  async function disconnect(input: GithubDisconnect) {
    if (completing) return 'unavailable';
    completing = true;
    generation++;
    try {
      const result = await worker.call('github-disconnect', input);
      if (!result.ok) return 'unavailable';
      if (result.body === 'revoked') {
        pending = undefined;
        return 'revoked';
      }
      return result.body === 'stale' ? 'stale' : 'unavailable';
    } finally { completing = false; }
  }

  return { ...provider, teamId, authorize, status, disconnect, readCompose, listTags, listComposeFiles, starter, disconnectTarget: () => worker.call('github-disconnect-target'),
    close() { pending = undefined; } };
}
