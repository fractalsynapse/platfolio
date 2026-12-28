import type { components } from '@platfolio/api-contract/product-types';
import type { Manifest } from '@platfolio/manifest';
import type { AppEnvironmentDraft } from '../../contracts/src/app-environment.ts';
import type { AppDependency } from '../../contracts/src/deployment-dependency.ts';
import { managedPostgresOutputs } from '../../contracts/src/infra.ts';
import type { DeploymentDependencyService } from '../../kernel/src/deployment-dependencies.ts';
import type { DependencyPlacementDraft } from '../../contracts/src/deployment-dependency-placement.ts';

export type DependencyCapabilities = Pick<DeploymentDependencyService, 'inputs' | 'adapter'>;
type Issue = components['schemas']['Issue'];
type Mappings = AppEnvironmentDraft['mappings'];

export function applyDeploymentDependencies(manifest: Manifest, mappings: Mappings, dependencies: readonly AppDependency[],
  capabilities?: DependencyCapabilities, provider?: string) {
  const issues: Issue[] = [];
  const changes: string[] = [];
  const placements: DependencyPlacementDraft[] = [];
  const selected = new Map(mappings.dependencies?.map(selection => [selection.id, selection]));
  const declared = new Map<string, Set<string>>();
  for (const { inputs } of dependencies) {
    for (const { service, input } of inputs) {
      if (!declared.has(service)) declared.set(service, new Set());
      declared.get(service)!.add(input);
    }
  }
  if ([...selected.keys()].some(id => !dependencies.some(dependency => dependency.id === id))) {
    issues.push({ code: 'invalid_request', field: 'dependencies', message: 'Select only dependencies declared by this recipe.' });
  }

  for (const dependency of dependencies) {
    const { id, capability, bundledService, credentialOutputs, inputs } = dependency;
    const field = 'dependencies.' + id;
    const explicit = selected.get(id);
    const defaults = capability === 'oidc@1' && capabilities?.adapter(capability, provider, 'shared')?.adapter.defaultShared;
    const teamIdentity = !explicit && defaults && dependency.modes.includes('shared');
    const selection = explicit ?? (teamIdentity ? { mode: 'shared' as const }
      : dependency.modes.length === 1 && dependency.modes[0] === 'managed' ? { mode: 'managed' as const } : undefined);
    const unplaced = inputs.some(({ service, input }) =>
      !Object.hasOwn(manifest.spec.services, service) ||
      mappings.services.find(mapping => mapping.service === service)?.inputs.some(mapping => mapping.input === input) ||
      manifest.spec.services[service]!.references.some(reference => reference.variable === input) ||
      manifest.spec.services[service]!.secrets.some(secret => secret.name === input));
    if (unplaced) {
      issues.push({ code: 'invalid_request', field, message: 'Each dependency input needs its declared application service and one value source.' });
      continue;
    }
    if (!selection || !dependency.modes.includes(selection.mode)) {
      issues.push({ code: 'precondition_failed', field, message: 'Select an available placement for ' + id + '.' });
      continue;
    }

    const { mode } = selection;
    let omittedImage: string | undefined;
    const requestId = explicit?.serviceRequestId;
    changes.push(teamIdentity ? 'Use the workspace team identity for ' + id + '.'
      : 'Place ' + id + ' using ' + mode + ' ' + capability + (requestId ? ' with service request ' + requestId : '') + '.');
    if (mode === 'bundled' && bundledService && !Object.hasOwn(manifest.spec.services, bundledService)) {
      issues.push({ code: 'invalid_request', field, message: 'Keep the exact companion service in the bundled placement.' });
      continue;
    }
    if (bundledService && mode !== 'bundled') {
      if (Object.values(manifest.spec.services).some(({ dependsOn }) => dependsOn.includes(bundledService))) {
        issues.push({ code: 'invalid_request', field, message: 'Remove unconditional service startup dependencies on this optional companion.' });
        continue;
      }
      const omitted = Object.hasOwn(manifest.spec.services, bundledService) ? manifest.spec.services[bundledService] : undefined;
      if (omitted) omittedImage = omitted.image + '@' + omitted.digest;
      delete manifest.spec.services[bundledService];
      manifest.spec.resources.volumes = manifest.spec.resources.volumes.filter(({ service }) => service !== bundledService);
    }

    const registered = capabilities?.adapter(capability, provider, mode, credentialOutputs);
    if (registered && mode !== 'managed') {
      try {
        const resolved = capabilities!.inputs(capability, mode, inputs, declared, credentialOutputs);
        const service = resolved[0]?.service;
        const callbackPaths = dependency.callbackPaths;
        if (Boolean(callbackPaths) !== Boolean(registered.adapter.callback) ||
            callbackPaths && (!service || resolved.some(input => input.service !== service) ||
              !manifest.spec.services[service]?.public || mappings.services.find(mapping => mapping.service === service)?.sharedIdentity)) {
          throw new Error('Invalid public callback service');
        }
        const placement = mode === 'bundled' && bundledService && !resolved.some(({ service }) => service === bundledService)
          ? { mode, service: bundledService } as const
          : teamIdentity ? { mode: 'team-identity' } as const
          : mode === 'shared' && requestId ? { mode, requestId, ...(omittedImage ? { omittedImage } : {}) } as const : undefined;
        if (!placement) throw new Error('Invalid placement');
        placements.push({ id, capability, adapterDigest: registered.digest, inputs, placement,
          ...(credentialOutputs ? { credentialOutputs } : {}), ...(callbackPaths ? { callbackPaths } : {}), ...(registered.adapter.renewable ? { renewable: true } : {}) });
      } catch {
        issues.push({ code: 'unsupported_capability', field, message: 'Check the dependency placement and its declared inputs and callbacks.' });
      }
      continue;
    }
    if (capability !== 'postgresql@1' || mode !== 'managed' || !capabilities) {
      issues.push({ code: 'unsupported_capability', field, message: 'No installation worker adapter is available for ' + capability + ' in ' + mode + ' mode.' });
      continue;
    }
    try {
      const placements = capabilities.inputs(capability, mode, inputs, declared);
      const database = manifest.spec.resources.database;
      if ((database && (database.name !== id || database.kind !== 'postgres')) || Object.hasOwn(manifest.spec.services, id)) {
        throw new Error('Database name conflicts with an existing resource');
      }
      const references = placements.map(({ service, input, output }) => {
        const key = output.replaceAll('-', '_');
        if (!Object.hasOwn(managedPostgresOutputs, key)) throw new Error('Unsupported database output');
        return { service, variable: input, database: id, output: managedPostgresOutputs[key as keyof typeof managedPostgresOutputs] };
      });
      manifest.spec.resources.database = { name: id, kind: 'postgres' };
      for (const { service, ...reference } of references) {
        manifest.spec.services[service]!.references.push(reference);
      }
    } catch {
      issues.push({ code: 'unsupported_capability', field, message: 'Check the registered capability outputs and available PostgreSQL resources.' });
    }
  }

  for (const [service, names] of declared) {
    const runtime = manifest.spec.services[service];
    if (runtime) for (const name of names) delete runtime.env[name];
  }
  return { issues, changes, placements };
}
