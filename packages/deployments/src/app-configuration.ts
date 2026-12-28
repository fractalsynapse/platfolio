import { createHash, randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import { appDraftDefinitionDigest } from '../../contracts/src/app-draft.ts';
import type { AppEnvironmentDraft } from '../../contracts/src/app-environment.ts';
import { acquiredDeployment } from './acquired-release.ts';
import type { DeploymentReview } from './deployment-reviews.ts';
import { configurationInputs, safeConfigurationValue, withDiscoveredInputs } from './configuration-inputs.ts';
import { maintainerHosting } from './maintainer-hosting.ts';
import { appSecrets, secretDeclarations, type AppSecretWorker, type SecretStore } from './app-secrets.ts';
export type { AppSecretWorker } from './app-secrets.ts';

type Address = { personId: string; teamId: string; appId: string; environment: string };
type Configuration = components['schemas']['Configuration'];
type ConfigurationStore = Pick<Store, 'getTeamMember' | 'findAppDraft' | 'listAppEnvironments' | 'readSpokeAcquisition' |
  'writeAppEnvironment'> & SecretStore;
type LoadedConfiguration = { draft: AppEnvironmentDraft; appName: string; inputs: ReturnType<typeof configurationInputs>; defaults: Map<string, string> } |
  { status: 403 | 404 | 503; reason?: string };

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function appConfiguration(store: ConfigurationStore, worker?: AppSecretWorker) {
  const secrets = appSecrets(store, worker);
  async function view(address: Address, appName: string, draft: AppEnvironmentDraft, inputs: ReturnType<typeof configurationInputs>,
    defaults: Map<string, string>) {
    const values = new Map(defaults);
    for (const { name, value } of draft.nonsecretValues ?? []) if (inputs.variables.has(name) && safeConfigurationValue(name, value)) {
      values.set(name, value);
    }
    const body: Configuration = {
      nonsecretValues: [...values].map(([name, value]) => ({ name, value })),
      secrets: await secrets.presence(address, appName, draft, secretDeclarations(inputs.secrets)),
    };
    return { status: 200, etag: draft.revision, body } as const;
  }
  async function load(address: Address, editing: boolean): Promise<LoadedConfiguration> {
    const { teamId, appId, personId, environment } = address;
    const member = await store.getTeamMember(teamId, personId);
    if (!member.ok) return { status: 404 } as const;
    if (editing && member.value.role !== 'owner') return { status: 403 } as const;
    const [app, environments] = await Promise.all([store.findAppDraft(teamId, { id: appId }), store.listAppEnvironments(teamId, appId)]);
    const draft = environments.find(({ name }) => name === environment);
    if (!app || !draft) return { status: 404 } as const;
    if (draft.mappings.definitionDigest !== appDraftDefinitionDigest(app)) {
      return { status: 503, reason: 'Review the hosting mappings for the current deployment definition' } as const;
    }
    const record = app.acquisition && await store.readSpokeAcquisition(teamId, app.acquisition.receiptId);
    let release = record ? acquiredDeployment(record) : undefined;
    if (app.acquisition && (!release || release.definition.definitionDigest !== app.acquisition.recipeDigest ||
      release.definition.releaseId !== app.acquisition.releaseId)) {
      return { status: 503, reason: 'The saved release inventory could not be verified' } as const;
    }
    if (release && app.acquisition) {
      const installed = await store.latestAppDeployment(address);
      const evidence = installed?.state === 'succeeded' && installed.observed?.length
        ? await store.readAppDeploymentEvidence({ ...address, id: installed.id }) : undefined;
      const review = evidence?.review as DeploymentReview | undefined;
      if (review?.kind === 'deployment' && review.artifactReceiptId && review.artifactReceiptId !== app.acquisition.receiptId) {
        const applied = await store.readSpokeAcquisition(teamId, review.artifactReceiptId);
        const definition = applied && acquiredDeployment(applied);
        if (!definition || definition.definition.listingId !== release.definition.listingId || definition.kind !== release.kind ||
            definition.source.digest !== review.plan.proposed?.digest || definition.source.releaseId !== review.plan.proposed?.releaseId ||
            definition.source.recipeDigest !== review.plan.proposed?.recipeDigest) {
          return { status: 503, reason: 'The applied release inventory could not be verified' } as const;
        }
        release = definition;
      }
    }
    const settings = withDiscoveredInputs(draft, app);
    const inputs = configurationInputs(settings, release);
    const literals = maintainerHosting(app, draft.name)?.literals;
    const defaults = new Map<string, string>();
    if (literals) for (const [name, services] of inputs.variables) {
      const entries = [...services].map((service) => {
        const target = settings.mappings.services.find((mapping) => mapping.service === service)?.inputs
          .filter((mapping) => mapping.source === 'variable' && mapping.name === name) ?? [];
        return target.length === 1 ? literals.get(service)?.get(target[0]!.input) : undefined;
      });
      const [value] = entries;
      if (value !== undefined && entries.every((entry) => entry === value)) defaults.set(name, value);
    }
    return { draft, appName: app.slug, inputs, defaults };
  }

  return {
    async read(address: Address) {
      const loaded = await load(address, false);
      return 'status' in loaded ? loaded : view(address, loaded.appName, loaded.draft, loaded.inputs, loaded.defaults);
    },
    async save(address: Address, input: components['schemas']['ConfigWrite'], revision: string, key: string) {
      const loaded = await load(address, true);
      if ('status' in loaded) return loaded;
      const { draft, inputs, defaults } = loaded;
      if (input.identityBindingId) return { status: 422, reason: 'Use the app access settings to configure identity' } as const;
      const values = [...input.nonsecretValues].sort((a, b) => a.name.localeCompare(b.name));
      if (new Set(values.map(({ name }) => name)).size !== values.length ||
        values.some(({ name, value }) => !inputs.variables.has(name) || !safeConfigurationValue(name, value))) {
        return { status: 422, reason: 'Use a declared nonsensitive variable name and a plain value. Send credentials through secret placement.' } as const;
      }
      const result = await store.writeAppEnvironment({
        draft: { ...draft, nonsecretValues: values.filter(({ name, value }) => defaults.get(name) !== value), revision: '"' + randomUUID() + '"' },
        actorId: address.personId, previousRevision: revision,
        key: hash(['configuration', key]), requestHash: hash([draft.name, revision, values]),
      });
      if (result.status === 'saved') return view(address, loaded.appName, result.draft, inputs, defaults);
      if (result.status === 'stale') return { status: 412, reason: 'Configuration changed. Reload before saving again.' } as const;
      if (result.status === 'conflict') return { status: 409, reason: 'This request already saved different settings.' } as const;
      return { status: result.status === 'missing' ? 404 : result.status === 'forbidden' ? 403 : 422 } as const;
    },
    placeSecret(address: Address, name: string, envelope: string, requestKey: string) {
      return secrets.place(address, name, envelope, requestKey, async () => {
        const loaded = await load(address, true);
        return 'status' in loaded ? loaded : { ...loaded, declared: secretDeclarations(loaded.inputs.secrets) };
      });
    },
  };
}
