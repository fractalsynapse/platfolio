import { createHash, randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { CustomerHostingCommand, Store } from '@platfolio/contracts';
import type { AppSecretTarget } from '../../contracts/src/customer-hosting-commands.ts';
import type { AppEnvironmentDraft } from '../../contracts/src/app-environment.ts';
import type { DeploymentAddress, DeploymentReview } from './deployment-reviews.ts';

type Presence = components['schemas']['SecretPresence'];
type Declaration = { name: string; services: string[] };
type ReadCommand = Extract<CustomerHostingCommand, { action: 'hosting-secret-presence' | 'hosting-draft-secret-presence' }>['body'];
type PlaceCommand = Extract<CustomerHostingCommand, { action: 'hosting-secret-place' | 'hosting-draft-secret-save' }>['body'];
type DraftTarget = Omit<Extract<CustomerHostingCommand, { action: 'hosting-draft-secret-presence' }>['body'], 'secrets'>;
type Destination = { target: AppSecretTarget | DraftTarget; secrets: Declaration[] };
export type AppSecretWorker = {
  read(input: ReadCommand): Promise<{ name: string; status: Presence['status'] }[] | undefined>;
  place(input: PlaceCommand): Promise<'set' | 'invalid' | 'unverified' | 'unplaced'>;
};
export type SecretStore = Pick<Store, 'listAppWork' | 'readAppDeploymentEvidence' | 'latestAppDeployment' |
  'withAppDeploymentExecution' | 'listAppEnvironments' | 'writeAppEnvironment'>;
type Placement = NonNullable<AppEnvironmentDraft['secretPlacements']>[number];
type Outcome = { status: 204 } | { status: 409 | 422 | 503; reason: string };
const digest = (record: unknown) => createHash('sha256').update(JSON.stringify(record)).digest('hex');
const revision = () => '"' + randomUUID() + '"';

export function secretDeclarations(inputs: readonly { name: string; service: string }[]) {
  const groups = new Map<string, Set<string>>();
  for (const { name, service } of inputs) {
    if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/.test(name)) continue;
    const present = groups.get(name) ?? new Set<string>();
    present.add(service);
    groups.set(name, present);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b)).slice(0, 100)
    .map(([name, services]) => ({ name, services: [...services].sort() }));
}

export function appSecrets(store: SecretStore, worker?: AppSecretWorker) {
  async function destination(address: DeploymentAddress, appName: string, declared: Declaration[]): Promise<Destination | undefined> {
    const { teamId, appId, environment } = address;
    if (environment !== 'production' && environment !== 'staging') return;
    const draft: Destination = { target: { target: { id: appId, name: appName, teamId, provider: 'railway' }, environment }, secrets: declared };
    let before: Parameters<Store['listAppWork']>[0]['before'];
    while (true) {
      const work = await store.listAppWork({ ...address, limit: 32, ...(before ? { before } : {}) });
      for (const item of work) {
        if (item.kind !== 'deployment') continue;
        const evidence = await store.readAppDeploymentEvidence({ ...address, id: item.id });
        if (!evidence || evidence.record.state === 'cancelled') continue;
        if (!evidence.record.attempts || !['failed', 'succeeded'].includes(evidence.record.state)) return;
        const review = evidence.review as DeploymentReview;
        const plan = review.providerPlan;
        const selected = plan?.environments.find(({ name }) => name === environment);
        if (review.kind !== 'deployment' || !review.providerTarget || plan?.instanceId !== appId ||
          plan.teamId !== teamId || plan.provider !== 'railway' || !selected) return;
        const secrets = declared.filter((secret) => secret.services.every((service) =>
          selected.services.some((item) => item.name === service &&
            item.secrets.some(({ name, source }) => name === secret.name && (source === 'customer-held' || source === 'preserve')))));
        const target: AppSecretTarget = { target: { id: appId, name: appName, teamId, provider: 'railway', workspaceId: review.providerTarget },
          environment, planHash: plan.planHash, ...(evidence.record.projectId ? { projectId: evidence.record.projectId } : {}) };
        if (evidence.record.reason === 'secret_required' && !evidence.record.projectId &&
            !await store.latestAppDeployment(address)) return draft;
        return { target, secrets };
      }
      const last = work.at(-1);
      if (!last || work.length < 32) return draft;
      before = { createdAt: last.createdAt, id: last.id };
    }
  }

  async function persist(address: DeploymentAddress, draft: AppEnvironmentDraft, receipt: Placement, key: string) {
    const others = (draft.secretPlacements ?? []).filter(({ name }) => name !== receipt.name);
    return store.writeAppEnvironment({
      draft: { ...draft, revision: revision(), secretPlacements: [...others, receipt] },
      actorId: address.personId, previousRevision: draft.revision, key, requestHash: receipt.requestHash,
    });
  }

  async function latest(address: DeploymentAddress) {
    return (await store.listAppEnvironments(address.teamId, address.appId)).find(({ name }) => name === address.environment);
  }

  return {
    async presence(address: DeploymentAddress, appName: string, draft: AppEnvironmentDraft, declared: Declaration[]): Promise<Presence[]> {
      if (!declared.length) return [];
      const placement = worker && await destination(address, appName, declared).catch(() => undefined);
      const observed = placement?.secrets.length ? await worker?.read({ ...placement.target, secrets: placement.secrets }).catch(() => undefined) : undefined;
      const vault = placement && !('planHash' in placement.target);
      const running = observed && await store.latestAppDeployment(address);
      const observedAt = new Date().toISOString();
      return declared.map(({ name, services }) => {
        const saved = draft.secretPlacements?.find((entry) => entry.name === name);
        const status = saved && !saved.confirmedAt ? 'unverifiable' :
          observed?.find((entry) => entry.name === name)?.status ?? 'unverifiable';
        const restartRequired = saved?.confirmedAt && saved.previousDeployments.some(({ service, deploymentId }) =>
          running?.observed?.find((entry) => entry.service === service)?.deploymentId === deploymentId);
        return {
          name, status, destination: (vault ? 'Vault' : 'Railway') + ' · ' +
            (services.length === 1 ? services[0] : services.length + ' services'),
          ...(status === 'set' ? { evidence: { source: vault ? 'worker' : 'provider', freshness: 'current', result: 'verified', observedAt },
            ...(restartRequired ? { restartRequired: true } : {}) } : {}),
        };
      });
    },
    async place(address: DeploymentAddress, name: string, envelope: string, requestKey: string,
      resolve: () => Promise<{ appName: string; draft: AppEnvironmentDraft; declared: Declaration[] } | { status: 403 | 404 | 503; reason?: string }>) {
      const result = await store.withAppDeploymentExecution(address.appId, async () => {
        const resolved = await resolve();
        if ('status' in resolved) return resolved;
        const { draft, appName, declared } = resolved;
        const requested = declared.find((item) => item.name === name);
        if (!requested) return { status: 422, reason: 'Choose a declared secret for this environment.' } as const;
        const key = digest(['place-app-secret', address.personId, address.environment, name, requestKey]);
        const requestHash = digest(envelope);
        const prior = draft.secretPlacements?.find((receipt) => receipt.name === name && receipt.key === key);
        if (prior?.confirmedAt) return prior.requestHash === requestHash ? { status: 204 } as const :
          { status: 409, reason: 'This request was already used with different input.' } as const;
        if (!worker) return { status: 503, reason: 'The workspace worker is unavailable. Reconnect it and try again.' } as const;
        const placement = await destination(address, appName, [requested]);
        if (!placement?.secrets.length) return { status: 409, reason: 'Check the current deployment and its declared secret names before retrying.' } as const;
        const running = prior ? undefined : await store.latestAppDeployment(address);
        const previousDeployments = (running?.observed ?? []).filter(({ service }) => requested.services.includes(service))
          .map(({ service, deploymentId }) => ({ service, deploymentId }));
        const receipt: Placement = prior ?? { key, requestHash, name, previousDeployments, requestedAt: new Date().toISOString() };
        if (receipt.requestHash !== requestHash) return { status: 409, reason: 'This request was already used with different input.' } as const;
        if (!prior) {
          const started = await persist(address, draft, receipt, key);
          if (started.status !== 'saved') return { status: 409, reason: 'Configuration changed. Reload and try again.' } as const;
          const current = await latest(address);
          if (!current?.secretPlacements?.some((value) => value.name === name && value.key === key)) {
            return { status: 409, reason: 'A newer secret request replaced this one.' } as const;
          }
        }
        const placed = await worker.place({ ...placement.target, secret: requested, envelope, requestKey });
        if (placed === 'invalid') return { status: 422, reason: 'Refresh Configuration and enter the value again. Use a literal value without Railway interpolation.' } as const;
        if (placed === 'unplaced') return { status: 409, reason: 'The Railway destination changed. Review the deployment and try again.' } as const;
        if (placed === 'set') {
          const current = await latest(address);
          if (current?.secretPlacements?.some((value) => value.name === name && value.key === key)) {
            const saved = await persist(address, current, { ...receipt, confirmedAt: new Date().toISOString() }, digest(['confirmed', key]));
            if (saved.status === 'saved') return { status: 204 } as const;
          }
        }
        return { status: 503, reason: 'The worker could not verify the secret. Check Vault and Railway access before retrying.' } as const;
      });
      return result ?? { status: 409, reason: 'Wait for the current app operation to finish, then try again.' } satisfies Outcome;
    },
  };
}
