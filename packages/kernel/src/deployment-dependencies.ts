import { createHash } from 'node:crypto';
import { Context, Service } from 'cordis';
import { deploymentDependencyCapability, type DependencyInput, type DependencyInputPlacement,
  type DependencyMode, type DeploymentDependencyCapability, type SharedCredentialOutputs } from '../../contracts/src/deployment-dependency.ts';
import type { DeploymentDependencyAdapter } from '../../plugin-sdk/src/deployment-dependency.ts';

export type DeploymentDependencyRegistration = DeploymentDependencyCapability | {
  dependency: DeploymentDependencyCapability | DeploymentDependencyAdapter;
  moduleDigest: string;
};

const variable = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

const workspaceEndpointOutputs = { origin: 'value' } as const;
export const workspaceEndpointDigest = 'sha256:' + createHash('sha256').update('platfolio/workspace-endpoint@1').digest('hex');

export const sharedCredentialDigest = 'sha256:' + createHash('sha256').update('platfolio/shared-service-credentials@1').digest('hex');

function workspaceEndpoint(capability: string, credentials?: SharedCredentialOutputs): DeploymentDependencyAdapter {
  return {
    capability, modes: ['shared'], providers: ['railway'], outputs: { ...workspaceEndpointOutputs, ...credentials },
    async prepare({ dependency: { placement } }) {
      if (credentials) throw new Error('Use the installation worker to request shared-service credentials.');
      if (placement.mode !== 'shared' || !placement.local) {
        throw new Error('Use an approved running service from this workspace.');
      }
      const url = new URL(placement.local.origin);
      if (url.protocol !== 'https:' || url.origin !== placement.local.origin) {
        throw new Error('Select a service with a verified HTTPS origin.');
      }
      return { outputs: { origin: url.origin } };
    },
  };
}

const nativePostgres: DeploymentDependencyCapability = {
  capability: 'postgresql@1',
  modes: ['managed'],
  outputs: { 'connection-url': 'secret', host: 'value', port: 'value', database: 'value', username: 'value', password: 'secret' },
};
/** Validate mappings against the capabilities selected for this process. */
export class DeploymentDependencyService extends Service<readonly DeploymentDependencyRegistration[]> {
  static provide = 'deploymentDependencies' as const;

  private readonly capabilities = new Map<string, DeploymentDependencyCapability>();

  private readonly adapters = new Map<string, { adapter: DeploymentDependencyAdapter; digest: string }>();

  constructor(context: Context, registered: readonly DeploymentDependencyRegistration[]) {
    super(context, 'deploymentDependencies');
    for (const registration of [nativePostgres, ...registered]) {
      const candidate: DeploymentDependencyCapability | DeploymentDependencyAdapter =
        'dependency' in registration ? registration.dependency : registration;
      const capability = deploymentDependencyCapability.parse({
        capability: candidate.capability, modes: candidate.modes, outputs: candidate.outputs,
      });
      if ('prepare' in candidate) {
        const { prepare, providers, callback, renewable, defaultShared } = candidate as Partial<DeploymentDependencyAdapter>;
        if (!('moduleDigest' in registration) || typeof prepare !== 'function' ||
            !Array.isArray(providers) || !providers.length || providers.some(provider => typeof provider !== 'string') ||
            callback !== undefined && callback !== true || renewable !== undefined && renewable !== true || defaultShared !== undefined &&
              (defaultShared !== true || !capability.modes.includes('shared'))) {
          throw new Error('Invalid deployment dependency adapter ' + capability.capability);
        }
        this.adapters.set(capability.capability, { digest: registration.moduleDigest,
          adapter: { ...capability, prepare, providers, ...(callback ? { callback } : {}), ...(renewable ? { renewable } : {}), ...(defaultShared ? { defaultShared } : {}) } });
      }
      if (this.capabilities.has(capability.capability)) {
        throw new Error('Duplicate deployment dependency capability ' + capability.capability);
      }
      this.capabilities.set(capability.capability, capability);
    }
  }

  adapter(capabilityId: string, provider: string | undefined, mode: DependencyMode, credentials?: SharedCredentialOutputs) {
    if (credentials) {
      if (!this.capabilities.has(capabilityId) && provider === 'railway' && mode === 'shared') {
        return { adapter: workspaceEndpoint(capabilityId, credentials), digest: sharedCredentialDigest };
      }
      return;
    }
    const selected = this.adapters.get(capabilityId);
    if (provider && selected?.adapter.providers.includes(provider) && selected.adapter.modes.includes(mode)) return selected;
    if (!this.capabilities.has(capabilityId) && provider === 'railway' && mode === 'shared') {
      return { adapter: workspaceEndpoint(capabilityId), digest: workspaceEndpointDigest };
    }
  }

  inputs(capabilityId: string, mode: DependencyMode, mappings: readonly DependencyInput[],
    declared: ReadonlyMap<string, ReadonlySet<string>>, credentials?: SharedCredentialOutputs): DependencyInputPlacement[] {
    const capability = this.capabilities.get(capabilityId) ??
      (mode === 'shared' ? workspaceEndpoint(capabilityId, credentials) : undefined);
    if (!capability?.modes.includes(mode)) {
      throw new Error('Unavailable deployment dependency ' + capabilityId + ' in mode ' + mode);
    }
    const used = new Set<string>();
    return mappings.map(mapping => {
      const { service, input, output } = mapping;
      const key = JSON.stringify([service, input]);
      if (!variable.test(input) || !declared.get(service)?.has(input) || used.has(key)) {
        throw new Error('Map each declared dependency input once for ' + service + '.' + input);
      }
      if (!Object.hasOwn(capability.outputs, output)) {
        throw new Error('Unsupported dependency output ' + capabilityId + '.' + output);
      }
      used.add(key);
      return { ...mapping, kind: capability.outputs[output]! };
    });
  }
}

declare module 'cordis' {
  interface Context { deploymentDependencies: DeploymentDependencyService }
}
