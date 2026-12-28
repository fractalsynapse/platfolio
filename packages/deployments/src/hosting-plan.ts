import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { components } from '@platfolio/api-contract/product-types';
import { planIssues, type InfraPlan } from '@platfolio/contracts';
import { managedPostgresOutputs as outputs, type GeneratedDomainNamer } from '../../contracts/src/infra.ts';
import { buildPlan, composeHostMounts, enabledEnvironments, inspectComposeSource, literalComposeDefault, parseCompose, sameImageReleaseRecipe, validateManifest, type Manifest } from '@platfolio/manifest';
import { composeRuntimeSource, hashComposeDefinition, type AppDraft } from '../../contracts/src/app-draft.ts';
import type { AppEnvironmentDraft } from '../../contracts/src/app-environment.ts';
import { activeIdentityInputs, successorIdentityInputs } from '../../contracts/src/service-binding-peer.ts';
import type { acquiredDeployment } from './acquired-release.ts';
import { configurationInputs, safeConfigurationValue, withDiscoveredInputs } from './configuration-inputs.ts';
import { connectBundledPostgres } from './bundled-postgres.ts';
import { maintainerHosting } from './maintainer-hosting.ts';
import { placementMappingIssue, resolveComposePlacement } from './compose-placement.ts';
import { sharedCredentialProvisionerInput } from '../../contracts/src/deployment-dependency.ts';
import { composeDependencies } from '../../manifest/src/deployment-dependencies.ts';
import { optionalSecretReference } from '../../manifest/src/compose-inputs.ts';
import { applyDeploymentDependencies, type DependencyCapabilities } from './deployment-dependencies.ts';
import type { DependencyPlacementDraft } from '../../contracts/src/deployment-dependency-placement.ts';

type Issue = components['schemas']['Issue'];
type DatabasePreview = components['schemas']['HostingManagedDatabase'];
type Compilation = { issues: Issue[]; plan?: InfraPlan; managedDatabases?: DatabasePreview[]; dependencyChanges?: string[];
  dependencyPlacements?: DependencyPlacementDraft[] };
type Mapping = AppEnvironmentDraft['mappings']['services'][number];
type ManifestService = Manifest['spec']['services'][string];
type HostOptions = NonNullable<Parameters<typeof parseCompose>[1]>;
type HostingConfiguration = NonNullable<HostOptions['configuration']>;

function mappedDatabaseInput(input: Extract<Mapping['inputs'][number], { source: 'resource' }>) {
  return { variable: input.input, database: input.service, output: outputs[input.output] };
}

function previewDatabases(placement: Placement, origin: (name: string) => DatabasePreview['origin']): DatabasePreview[] {
  return placement.databases.flatMap(({ name, kind }) => kind !== 'postgres' ? [] : [{
    name, kind, origin: origin(name),
    consumers: placement.services.flatMap((service) => (service.references ?? []).flatMap((reference) =>
      reference.database === name ? [{ service: service.name, input: reference.variable, output: reference.output ?? 'DATABASE_URL' }] : [])),
  }]);
}

const hostedName = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const issue = (message: string, field: string, code: Issue['code'] = 'invalid_request'): Issue =>
  ({ code, message, field: field.slice(0, 160) });

type Placement = InfraPlan['environments'][number];
type Definition = components['schemas']['AppDeploymentDefinition'];
const managedIdentityInputs = new Set<string>([...activeIdentityInputs, ...successorIdentityInputs]);

export function declaredHostingInput(mapping: Mapping, inputs: readonly string[], input: Mapping['inputs'][number]) {
  return inputs.includes(input.input) || (mapping.runtime === 'container' && !mapping.placement &&
    input.source !== 'resource' && input.input === input.name && /^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(input.input) &&
    !managedIdentityInputs.has(input.input));
}

export function readinessMappingIssue({ healthPath, exposure, runtime, containerPort }: Mapping): string | undefined {
  if (healthPath !== undefined && (exposure !== 'https' || runtime !== 'container' || containerPort === undefined)) {
    return 'Set a readiness path on a public HTTPS container with a selected port.';
  }
}

export function sharedIdentityMappingIssue(mappings: Mapping[], services: Pick<Definition['services'][number], 'name' | 'inputs'>[], acquired = false) {
  const enabled = mappings.find(({ sharedIdentity }) => sharedIdentity);
  if (!enabled) return;
  const field = 'services.' + enabled.service + '.sharedIdentity';
  if (acquired) return issue('Use the shared-service inputs declared by this exact release.', field, 'unsupported_capability');
  if (enabled.exposure !== 'https' || enabled.runtime !== 'container' || !enabled.containerPort ||
      mappings.some((mapping) => mapping !== enabled && (mapping.exposure === 'https' || mapping.sharedIdentity))) {
    return issue('Choose one public HTTPS container for Shared Identity in this environment.', field);
  }
  if (services.find(({ name }) => name === enabled.service)?.inputs.some((name) => managedIdentityInputs.has(name))) {
    return issue('The service already owns an identity input. Review its existing configuration before enabling managed identity.', field);
  }
}

/** An initial explicit pin can confirm the disk already mounted by the old recipe. */
export function sameDeploymentRecipe(current: Placement | undefined, candidate: Placement | undefined) {
  if (!current || !candidate) return false;
  const volumes = current.volumes?.map((mount) => {
    if (mount.existingVolumeId) return mount;
    const selected = candidate.volumes?.find(({ service, name, mountPath }) =>
      service === mount.service && name === mount.name && mountPath === mount.mountPath);
    return selected?.existingVolumeId ? { ...mount, existingVolumeId: selected.existingVolumeId } : mount;
  });
  return sameImageReleaseRecipe(volumes ? { ...current, volumes } : current, candidate);
}

export function credentialProviderUpgrade(current: Placement | undefined, candidate: Placement | undefined): string | undefined {
  if (!current || !candidate || current.services.some(service =>
    service.secrets.some(secret => secret.name === sharedCredentialProvisionerInput) ||
    service.env.some(input => input.name === sharedCredentialProvisionerInput) ||
    service.references?.some(input => input.variable === sharedCredentialProvisionerInput))) return;
  const declaring = candidate.services.filter(service =>
    service.secrets.some(secret => secret.name === sharedCredentialProvisionerInput && secret.source === 'customer-held'));
  if (declaring.length !== 1) return;
  const [service] = declaring;
  const publicServices = new Set(candidate.domains.map(domain => domain.service));
  if (!service || publicServices.size !== 1 || !publicServices.has(service.name) ||
      current.services.find(existing => existing.name === service.name)?.digest === service.digest) return;
  const comparable = { ...candidate, services: candidate.services.map(entry => entry === service
    ? { ...entry, secrets: entry.secrets.filter(secret => secret.name !== sharedCredentialProvisionerInput) } : entry) };
  if (sameDeploymentRecipe(current, comparable)) return service.name;
}

export function optionalSecretUpgrade(current: Placement | undefined, candidate: Placement | undefined) {
  if (!current || !candidate) return;
  const additions: { service: string; name: string }[] = [];
  const services = candidate.services.map(service => {
    const installed = current.services.find(({ name }) => name === service.name);
    if (!installed) return service;
    const secrets = service.secrets.filter(({ name, required, source }) => {
      if (required !== false || source !== 'preserve' || name === sharedCredentialProvisionerInput ||
          installed.secrets.some(secret => secret.name === name) || installed.env.some(input => input.name === name) ||
          installed.references?.some(input => input.variable === name)) return true;
      additions.push({ service: service.name, name });
      return false;
    });
    return { ...service, secrets };
  });
  if (additions.length && sameDeploymentRecipe(current, { ...candidate, services })) return additions;
}

export function matchesApprovedPlan(current: InfraPlan | undefined, approved: InfraPlan) {
  // The compiler stamps its own provider version. The saved plan keeps the stamp it was reviewed with.
  return Boolean(current && isDeepStrictEqual({ ...current, contract: approved.contract }, approved));
}

export function nameDeploymentDomains(plan: InfraPlan | undefined, team: string, app: string,
  previous?: Placement, name?: GeneratedDomainNamer): InfraPlan | undefined {
  if (!plan) return;
  let unavailable = false;
  const environments = plan.environments.map((environment) => {
    const services = environment.domains.filter(({ host, service, port }) => host.endsWith('.generated.invalid') &&
      !previous?.domains.some((domain) => domain.service === service && domain.port === port)).map(({ service }) => service);
    const primary = services.find((service) => service === 'web' || service === 'site') ?? services[0];
    const names = services.length ? name?.(team, app, environment.name, services, primary) : undefined;
    if (name && services.length && !names) unavailable = true;
    const domains = environment.domains.map((domain) => {
      const retained = previous?.domains.find(({ service, port }) => service === domain.service && port === domain.port);
      return { ...domain, host: retained?.host ?? names?.[domain.service] ?? domain.host };
    });
    return { ...environment, domains };
  });
  if (unavailable) return;
  const { template: platform, version } = plan.manifestRef;
  return { ...plan, environments,
    planHash: createHash('sha256').update(JSON.stringify({ platform, version, environments })).digest('hex') };
}

function providerPlan(manifest: Manifest, app: AppDraft, draft: AppEnvironmentDraft, provider: string | undefined, inventory?: NonNullable<ReturnType<typeof acquiredDeployment>>['inventory']): Compilation {
  for (const mapping of draft.mappings.services) {
    if (mapping.healthPath === undefined) continue;
    const service = Object.hasOwn(manifest.spec.services, mapping.service) ? manifest.spec.services[mapping.service] : undefined;
    const problem = readinessMappingIssue(mapping);
    if (problem || !service?.public || service.port !== mapping.containerPort) {
      return { issues: [issue(problem ?? 'Choose a declared port for this readiness path.', 'services.' + mapping.service + '.healthPath')] };
    }
    service.healthPath = mapping.healthPath;
  }
  try {
    const existingVolumes = draft.mappings.services.flatMap(({ service, volumes }) => volumes.flatMap((volume) =>
      volume.storage === 'existing' ? [{ name: volume.volume, service, resourceId: volume.resourceId }] : []));
    const sharedIdentityService = draft.mappings.services.find(({ sharedIdentity }) => sharedIdentity)?.service;
    const plan = buildPlan(manifest, { instanceId: app.id, teamId: app.teamId, ...(provider ? { provider } : {}),
      ...(sharedIdentityService ? { sharedIdentityService } : {}),
      environment: draft.name, domains: 'generated-public', existingVolumes, ...(inventory ? { inventory } : {}) });
    const targets = plan.environments.flatMap(placement => placement.services.filter(service =>
      service.secrets.some(secret => secret.name === sharedCredentialProvisionerInput)).map(service => ({ placement, service })));
    if (targets.some(({ placement, service }) => plan.provider !== 'railway' ||
        !placement.domains.length || placement.domains.some(domain => domain.service !== service.name) ||
        !service.secrets.some(secret => secret.name === sharedCredentialProvisionerInput && secret.source === 'customer-held'))) {
      return { issues: [issue('Declare the provisioner credential only on the verified public service.', 'services', 'unsupported_capability')] };
    }
    const problems = planIssues(plan);
    return problems.length ? { issues: problems.slice(0, 100).map(({ path }) =>
      issue('Check this provider resource before deployment.', path.join('.'), 'unsupported_capability')) } : {
      plan, issues: [], managedDatabases: previewDatabases(plan.environments[0]!, (name) => app.acquisition ? 'release' :
        draft.mappings.services.some((mapping) => mapping.service === name && mapping.runtime === 'managed_postgres') ? 'hosting_mapping' : 'compose'),
    };
  } catch {
    return { issues: [issue('Check the supported services and verified image digests for this environment.', 'services', 'artifact_verification_failed')] };
  }
}

export function compileAcquiredPlan(app: AppDraft, environment: AppEnvironmentDraft, release: ReturnType<typeof acquiredDeployment>, provider?: string,
  capabilities?: DependencyCapabilities): Compilation {
  if (!release || !app.acquisition || app.teamId !== environment.teamId || app.id !== environment.appId ||
    app.acquisition.recipeDigest !== release.definition.definitionDigest ||
    app.acquisition.releaseId !== release.definition.releaseId || environment.mappings.definitionDigest !== app.acquisition.recipeDigest) {
    return { issues: [issue('Open the saved receipt and confirm the release recipe before deployment.', 'definitionDigest', 'precondition_failed')] };
  }
  const name = enabledEnvironments(release.manifest).find((item) => item === environment.name);
  if (!name) {
    return { issues: [issue('Choose an environment enabled in the acquired release recipe.', 'environment', 'unsupported_capability')] };
  }
  const manifest = structuredClone(release.manifest);
  const issues: Issue[] = [];
  const identityIssue = sharedIdentityMappingIssue(environment.mappings.services, release.definition.services, true);
  if (identityIssue) return { issues: [identityIssue] };
  for (const input of release.inventory) {
    if (input.name !== sharedCredentialProvisionerInput || input.environments && !input.environments.includes(name)) continue;
    if (input.kind !== 'secret' || !input.service || !Object.hasOwn(manifest.spec.services, input.service)) {
      return { issues: [issue('Declare a service-scoped secret for the provisioner credential.', 'services', 'unsupported_capability')] };
    }
    // The portable inventory declares the slot. The worker generates this reserved input in the spoke Vault.
    const service = manifest.spec.services[input.service]!;
    service.secrets = service.secrets.filter(secret => secret.name !== sharedCredentialProvisionerInput);
    service.secrets.push({ name: sharedCredentialProvisionerInput, source: 'customer-held' });
  }
  const selected = new Map(environment.mappings.services.map((mapping) => [mapping.service, mapping]));
  for (const mapping of selected.values()) {
    const problem = placementMappingIssue(mapping, selected, true);
    if (problem) return { issues: [issue(problem, 'services.' + mapping.service + '.placement', 'unsupported_capability')] };
  }
  const seen = new Set<string>();
  for (const mapping of environment.mappings.services) {
    const field = 'services.' + mapping.service;
    const service = Object.hasOwn(manifest.spec.services, mapping.service) ? manifest.spec.services[mapping.service] : undefined;
    const volumes = new Set(manifest.spec.resources.volumes.filter(({ service }) => service === mapping.service).map(({ name }) => name));
    if (!service || seen.has(mapping.service) || mapping.runtime !== 'container' ||
      mapping.containerPort !== undefined && mapping.containerPort !== service.port ||
      new Set(mapping.volumes.map(({ volume }) => volume)).size !== mapping.volumes.length ||
      mapping.volumes.some(({ volume }) => !volumes.has(volume))) {
      issues.push(issue('Preserve this release’s container image, declared port, and storage layout.', field, 'unsupported_capability'));
      continue;
    }
    seen.add(mapping.service);
    if (mapping.inputs.length) {
      issues.push(issue('Use the release inventory for runtime inputs on this exact-release deployment.', field + '.inputs',
        'unsupported_capability'));
    }
    service.public = mapping.exposure === 'https';
  }
  if (issues.length) return { issues: issues.slice(0, 100) };
  const { variables } = configurationInputs(environment, release);
  for (const { name: variable, value } of environment.nonsecretValues ?? []) {
    if (!safeConfigurationValue(variable, value)) continue;
    for (const target of variables.get(variable) ?? []) {
      const service = manifest.spec.services[target]!;
      service.environmentValues = { ...service.environmentValues, [name]: { ...service.environmentValues?.[name], [variable]: value } };
    }
  }
  const dependencies = applyDeploymentDependencies(manifest, environment.mappings, release.definition.dependencies ?? [], capabilities, provider);
  const compiled = providerPlan(manifest, app, environment, provider, release.inventory);
  return { ...compiled, issues: [...dependencies.issues, ...compiled.issues], dependencyChanges: dependencies.changes, dependencyPlacements: dependencies.placements };
}

function configuredValues(environment: AppEnvironmentDraft) {
  const { variables } = configurationInputs(environment);
  return new Map((environment.nonsecretValues ?? []).filter(({ name, value }) =>
    variables.has(name) && safeConfigurationValue(name, value)).map(({ name, value }) => [name, value]));
}

function serviceConfiguration(mapping: Mapping, preDeploy: string | undefined, dependsOn: unknown): NonNullable<HostingConfiguration['services']>[string] {
  if (mapping.runtime === 'managed_postgres') return { hosting: { managed: 'postgres' }, unset: mapping.omitDevelopmentSettings ?? [] };
  return { hosting: { public: mapping.exposure === 'https', ...(preDeploy ? { preDeploy } : {}) },
    compose: { ...(mapping.containerPort ? { ports: [], expose: [mapping.containerPort] } : {}),
      ...(dependsOn === undefined ? {} : { depends_on: dependsOn }) },
    unset: [...(mapping.omitDevelopmentSettings ?? []), ...(mapping.useImageStartup ? ['command', 'entrypoint'] : [])] };
}

function mapInputs(name: string, service: ManifestService, mapping: Mapping, values: Map<string, string>, issues: Issue[], defaults?: Map<string, string>) {
  const prefix = 'services.' + name + '.environment.';
  const selected = new Map(mapping.inputs.map((input) => [input.input, input]));
  // Each preserved name is resolved through the provider's scoped service configuration.
  // Wiring aliases require a worker that can resolve the selected name at apply time.
  const inputs = new Map(Object.entries(service.env));
  for (const { input } of mapping.inputs) if (!inputs.has(input)) inputs.set(input, '');
  for (const [input, value] of inputs) {
    const fallback = literalComposeDefault(value);
    const configured = fallback !== undefined && safeConfigurationValue(input, fallback)
      ? fallback : value;
    const mapped = selected.get(input);
    if (!mapped) {
      if (input === 'DATABASE_URL') continue;
      if (configured.includes('$')) issues.push(issue('Choose a value source for this Compose input.', prefix + input));
      else service.env[input] = configured;
      continue;
    }
    delete service.env[input];
    if (mapped.source === 'resource') {
      service.references.push(mappedDatabaseInput(mapped));
    } else if (mapped.source === 'variable') {
      const literal = values.get(mapped.name) ?? defaults?.get(input) ?? configured;
      if (!safeConfigurationValue(input, literal) || literal.startsWith('$')) {
        issues.push(issue('Save the declared variable in this environment before reviewing deployment.', prefix + input));
      } else service.env[input] = literal;
    } else if (mapped.name === input) {
      service.secrets.push({ name: input, source: 'customer-held', ...(optionalSecretReference(input, value) ? { required: false } : {}) });
    } else {
      issues.push(issue('Use a hosted input with the same name until worker-side aliases are available.', prefix + input,
        'unsupported_capability'));
    }
  }
}

export function compileHostingPlan(app: AppDraft, environment: AppEnvironmentDraft, sourceImages?: HostOptions['resolveArtifact'], prepared = false, provider?: string,
  capabilities?: DependencyCapabilities): Compilation {
  const { compose } = app;
  const { name } = environment;
  if (!compose || environment.appId !== app.id || environment.teamId !== app.teamId ||
    environment.mappings.definitionDigest !== compose.digest ||
    hashComposeDefinition(compose) !== compose.digest) {
    return { issues: [issue('Open the current app and review its Compose definition again.', 'definitionDigest', 'precondition_failed')] };
  }
  if (name !== 'production' && name !== 'staging') {
    return { issues: [issue('Railway supports the production and staging targets here.', 'environment', 'unsupported_capability')] };
  }
  const transformed = composeHostMounts(composeRuntimeSource(compose), environment.mappings.services);
  if (transformed.issues.length) return { issues: transformed.issues.map(({ path, message }) => issue(message, path)) };
  const source = transformed.text;
  let declared: ReturnType<typeof composeDependencies>;
  try { declared = composeDependencies(source); }
  catch { return { issues: [issue('Review the deployment dependency declarations and their runtime inputs.', 'dependencies')] }; }
  const inspected = inspectComposeSource(source);
  const effective = withDiscoveredInputs(environment, app, inspected.missingInputs);
  const { mappings } = effective;
  const selected = new Map(mappings.services.map((mapping) => [mapping.service, mapping]));
  const ignored = new Set(mappings.services.flatMap(({ service, omitDevelopmentSettings }) =>
    (omitDevelopmentSettings ?? []).map((setting) => `services.${service}.${setting}`)));
  const omitted = mappings.services.filter(({ placement }) => placement).map(({ service }) => 'services.' + service + '.');
  const issues: Issue[] = inspected.issues.filter(({ code, path }) => code === 'compose-inline-credential' ||
    !ignored.has(path) && !omitted.some((prefix) => path.startsWith(prefix)))
    .map(({ path, message }) => issue(message, path, 'unsupported_capability'));
  const identityIssue = sharedIdentityMappingIssue(mappings.services, inspected.services);
  if (identityIssue) issues.push(identityIssue);
  const known = new Set(inspected.services.map((service) => service.name));
  if (selected.size !== mappings.services.length || [...selected.keys()].some((name) => !known.has(name))) {
    issues.push(issue('Choose one mapping per service in this Compose file.', 'services'));
  }
  if (mappings.services.filter(({ runtime }) => runtime === 'managed_postgres').length > 1) {
    issues.push(issue('This deployment supports one managed PostgreSQL database. Use a container for additional databases.', 'services',
      'unsupported_capability'));
  }
  for (const service of inspected.services) {
    const mapping = selected.get(service.name);
    const field = 'services.' + service.name;
    if (!hostedName.test(service.name)) issues.push(issue('Use lowercase letters, digits, and hyphens for hosted service names.', field));
    if (!mapping) {
      issues.push(issue('Save hosting settings for this Compose service.', field));
      continue;
    }
    const placementIssue = placementMappingIssue(mapping, selected, false);
    if (placementIssue) issues.push(issue(placementIssue, field + '.placement'));
    if (mapping.placement) continue;
    if (mapping.runtime === 'managed_redis') {
      issues.push(issue('This Compose mapping cannot prepare a managed Redis plan. Use a digest-pinned Redis container.', field,
        'unsupported_capability'));
    }
    if (mapping.containerPort !== undefined && !service.containerPorts.includes(mapping.containerPort) ||
      mapping.exposure === 'https' && (mapping.runtime !== 'container' || !mapping.containerPort)) {
      issues.push(issue('Choose a declared TCP container port for the hosted service.', field + '.port'));
    }
    const volumes = new Map(mapping.volumes.map((volume) => [volume.volume, volume]));
    if (volumes.size !== mapping.volumes.length || service.volumes.length !== volumes.size ||
      service.volumes.some((name) => !volumes.has(name))) {
      issues.push(issue('Confirm a hosting storage mapping for each declared volume.', field + '.volumes'));
    } else if (mapping.runtime !== 'container' && mapping.volumes.some(({ storage }) => storage === 'existing')) {
      issues.push(issue('Choose a container mount for an existing disk. The managed database uses its own storage.', field + '.volumes',
        'unsupported_capability'));
    }
    if (mapping.runtime !== 'container' && (mapping.inputs.length > 0 || service.volumes.length > 1)) {
      issues.push(issue('Managed PostgreSQL supplies its own configuration and disk. Use a container for custom inputs or multiple mounts.',
        field, 'unsupported_capability'));
    }
    if (mapping.inputs.some((input) => !declaredHostingInput(mapping, service.inputs, input) ||
      input.source === 'resource' && selected.get(input.service)?.runtime !== 'managed_postgres') ||
      new Set(mapping.inputs.map(({ input }) => input)).size !== mapping.inputs.length) {
      issues.push(issue('Map each declared input once to a named value or the selected managed PostgreSQL database.', field + '.environment'));
    }
  }
  if (issues.length) return { issues: issues.slice(0, 100) };
  const placement = resolveComposePlacement(source, selected, inspected.dependencies);
  if (placement.issues.length) return { issues: placement.issues.map(({ field, message }) => issue(message, field, 'unsupported_capability')) };

  const publicService = mappings.services.some(({ exposure }) => exposure === 'https');
  const configuration: HostingConfiguration = {
    platform: {
      metadata: { name: app.slug, version: '0.1.0', title: app.displayName, summary: app.displayName,
        kind: publicService ? 'web' : 'worker', mode: 'development' },
      environments: { production: { enabled: true }, staging: { enabled: true, branch: 'staging' }, preview: { enabled: false } },
    },
    omitServices: placement.omitServices,
    services: Object.fromEntries(mappings.services.filter(({ placement: choice }) => !choice).map((mapping) =>
      [mapping.service, serviceConfiguration(mapping, placement.preDeploy.get(mapping.service), placement.dependsOn.get(mapping.service))])),
  };
  const parsed = parseCompose(source, { configuration,
    ...(sourceImages ? { resolveArtifact: sourceImages, ...(prepared ? { resolvePreparedImage: sourceImages } : {}) } : {}) });
  if (!parsed.manifest) {
    const needsImage = ({ code }: { code: string }) => code === 'no-artifact' || code === 'compose-image-unpinned';
    const awaitingImages = parsed.issues.length > 0 && parsed.issues.every(needsImage);
    const database = mappings.services.find(({ runtime, placement }) => runtime === 'managed_postgres' && !placement);
    // A valid database mapping does not need an application image to describe its references.
    const managedDatabases: DatabasePreview[] | undefined = awaitingImages ? database ? [{
      name: database.service, kind: 'postgres', origin: 'hosting_mapping',
      consumers: mappings.services.filter(({ placement }) => !placement).flatMap(({ service, inputs }) =>
        inputs.flatMap((input) => {
          if (input.source !== 'resource' || input.service !== database.service) return [];
          const { variable, output } = mappedDatabaseInput(input);
          return [{ service, input: variable, output }];
        })),
    }] : [] : undefined;
    return { issues: parsed.issues.slice(0, 100).map((problem) => needsImage(problem)
      ? issue('Provide the verified image digest for this Compose service.', problem.path, 'artifact_verification_failed')
      : issue('This Compose setting could not be mapped to the hosted environment.', problem.path, 'unsupported_capability')),
      ...(managedDatabases ? { managedDatabases } : {}) };
  }
  const { manifest } = parsed;
  const dependencies = applyDeploymentDependencies(manifest, mappings, declared, capabilities, provider);
  const values = configuredValues(effective);
  const defaults = maintainerHosting(app, name);
  for (const [serviceName, service] of Object.entries(manifest.spec.services)) {
    const database = manifest.spec.resources.database?.name;
    if (database && service.dependencyConditions?.[database] === 'service_completed_successfully') {
      issues.push(issue('A persistent managed database cannot satisfy a job-completion dependency.', 'services.' + serviceName + '.depends_on',
        'unsupported_capability'));
    }
    service.dependsOn = service.dependsOn.filter((dependency) => dependency !== database);
    mapInputs(serviceName, service, selected.get(serviceName)!, values, issues, defaults?.literals.get(serviceName));
    const expected = selected.get(serviceName)!.volumes;
    const actual = manifest.spec.resources.volumes.filter(({ service }) => service === serviceName);
    if (expected.some(({ volume }) => !actual.some(({ name }) => name === volume))) {
      issues.push(issue('Use a supported named volume mount with an explicit target path.', 'services.' + serviceName + '.volumes',
        'unsupported_capability'));
    }
  }
  connectBundledPostgres(manifest.spec.services, selected, inspected);
  issues.push(...validateManifest(manifest).filter(({ code }) => code !== 'kind-web-unreachable' || !publicService)
    .map(({ path }) => issue('Check this setting before deployment.', path, 'unsupported_capability')));
  if (issues.length) return { issues: [...dependencies.issues, ...issues].slice(0, 100), dependencyChanges: dependencies.changes };
  const compiled = providerPlan(manifest, app, environment, provider);
  return { ...compiled, issues: [...dependencies.issues, ...compiled.issues], dependencyChanges: dependencies.changes, dependencyPlacements: dependencies.placements };
}
