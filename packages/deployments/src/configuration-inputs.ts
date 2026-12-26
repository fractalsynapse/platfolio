import { StarterBrandChangeSchema } from '@platfolio/contracts';
import { enabledEnvironments, inspectComposeSource, inventoryValueLooksSensitive, serviceEnvironments } from '@platfolio/manifest';
import { appDraftDefinitionDigest, composeRuntimeSource, type AppDraft } from '../../contracts/src/app-draft.ts';
import type { AppEnvironmentDraft } from '../../contracts/src/app-environment.ts';
import type { acquiredDeployment } from './acquired-release.ts';
import { sharedCredentialProvisionerInput } from '../../contracts/src/deployment-dependency.ts';
import { composeDependencies } from '../../manifest/src/deployment-dependencies.ts';

type Release = ReturnType<typeof acquiredDeployment>;
type Input = { name: string; service: string; kind: 'variable' | 'secret' | 'managed' };

export function withDiscoveredInputs(draft: AppEnvironmentDraft, app: AppDraft,
  missing?: ReturnType<typeof inspectComposeSource>['missingInputs']): AppEnvironmentDraft {
  if (!app.compose || app.acquisition || draft.mappings.definitionDigest !== appDraftDefinitionDigest(app)) return draft;
  const discovered = missing ?? inspectComposeSource(composeRuntimeSource(app.compose)).missingInputs;
  const dependencyInputs = new Set<string>();
  try {
    for (const { inputs } of composeDependencies(composeRuntimeSource(app.compose))) {
      for (const { service, input } of inputs) dependencyInputs.add(JSON.stringify([service, input]));
    }
  } catch {
    // Compose inspection reports malformed declarations and review blocks them.
  }
  const services = draft.mappings.services.map((mapping) => {
    if (mapping.runtime !== 'container' || mapping.placement) return mapping;
    const assigned = new Set(mapping.inputs.map(({ input }) => input));
    const inferred = (discovered.get(mapping.service) ?? []).flatMap(({ name, reference }) => {
      if (name === 'DATABASE_URL' || assigned.has(name) || dependencyInputs.has(JSON.stringify([mapping.service, name]))) return [];
      const credential = inventoryValueLooksSensitive(name) || Boolean(reference && inventoryValueLooksSensitive(reference));
      return [{ input: name, name, source: credential ? 'secret' as const : 'variable' as const }];
    });
    return inferred.length ? { ...mapping, inputs: [...mapping.inputs, ...inferred] } : mapping;
  });
  return { ...draft, mappings: { ...draft.mappings, services } };
}

export function configurationInputs(draft: AppEnvironmentDraft, release?: Release) {
  const inputs: Input[] = [];
  if (release) {
    const services = Object.keys(release.manifest.spec.services);
    const enabled = enabledEnvironments(release.manifest);
    const placed = Object.entries(release.manifest.spec.services).filter(([, service]) =>
      serviceEnvironments(service, enabled).some((environment) => environment === draft.name));
    const placedNames = new Set(placed.map(([name]) => name));
    for (const entry of release.inventory) {
      if (entry.environments && !entry.environments.some((environment) => environment === draft.name)) continue;
      if (entry.kind === 'value') {
        const service = entry.service ?? (services.length === 1 ? services[0] : undefined);
        if (service && placedNames.has(service)) inputs.push({ name: entry.name, service, kind: 'variable' });
      } else {
        for (const service of entry.service ? (placedNames.has(entry.service) ? [entry.service] : []) : placedNames) {
          inputs.push({ name: entry.name, service, kind: entry.kind === 'secret' ? 'secret' : 'managed' });
        }
      }
    }
    for (const [service, spec] of placed) {
      for (const { name } of spec.secrets) inputs.push({ name, service, kind: 'secret' });
      for (const { variable: name } of spec.references) inputs.push({ name, service, kind: 'managed' });
    }
  } else {
    for (const { service, inputs: mapped } of draft.mappings.services) {
      for (const input of mapped) {
        if (input.source === 'resource') inputs.push({ name: input.input, service, kind: 'managed' });
        else if (input.source === 'secret' && input.name !== input.input) {
          inputs.push({ name: input.name, service, kind: 'managed' });
        } else {
          const kind = input.source === 'secret' || inventoryValueLooksSensitive(input.input) ? 'secret' : 'variable';
          inputs.push({ name: input.name, service, kind });
        }
      }
    }
  }
  const restricted = new Set(inputs.filter(({ kind }) => kind !== 'variable').map(({ name }) => name));
  const variables = new Map<string, Set<string>>();
  for (const { name, service, kind } of inputs) {
    if (kind !== 'variable' || restricted.has(name)) continue;
    const targets = variables.get(name) ?? new Set<string>();
    targets.add(service);
    variables.set(name, targets);
  }
  return {
    variables,
    secrets: inputs.filter(({ kind, name, service }) => kind === 'secret' && name !== sharedCredentialProvisionerInput &&
      !inputs.some((entry) => entry.kind === 'managed' && entry.name === name && entry.service === service)),
  };
}

export function safeConfigurationValue(name: string, value: string) {
  return /^[A-Za-z_][A-Za-z0-9_.-]*$/.test(name) && value.trim() !== '' &&
    !value.includes('${') && !inventoryValueLooksSensitive(name, value) &&
    (name !== 'UI_BRAND' || StarterBrandChangeSchema.safeParse({ value }).success);
}
