import { Context, Service } from 'cordis';
import { z } from 'zod';
import { CONTRACT_VERSION, HostingProviderIdSchema, ProviderUnsupported, type DeleteOptions, type InfraPlan, type InfraProvider } from '../../contracts/src/infra.ts';
import { hostingProviders } from '../../contracts/src/hosting-providers.ts';
import { installationProviders, type InstallationDeploymentPlugins } from './installation-deployment.ts';
import type { HostingTarget } from '../../contracts/src/customer-hosting-commands.ts';

export const ProviderConfigSchema = z.object({
  provider: HostingProviderIdSchema,
  contract: z.string().min(1).default(`^${CONTRACT_VERSION}`),
  features: z.array(z.string()).default([]),
}).strict();

export type HostingPlugin = InfraProvider & {
  bindInstance?(instance: HostingTarget): InfraProvider | undefined;
  capabilities?: ReadonlyMap<symbol, unknown>;
};

/** Additional provider operations that belong to a scoped entry point, such as a private worker. */
export function hostingCapability<T>(name: string) {
  const key = Symbol(name);
  return {
    bind: (value: T): readonly [symbol, T] => [key, value],
    require(infra: InfraService, provider?: string): T {
      const value = infra.providerCapability(key, provider);
      if (value === undefined) throw new Error('The selected hosting provider does not offer ' + name);
      return value as T;
    },
  };
}

type Config = z.infer<typeof ProviderConfigSchema> & { providers: readonly HostingPlugin[]; aliases?: Readonly<Record<string, string>>; installationDeployment?: InstallationDeploymentPlugins };

export class InfraService extends Service<Config> {
  static inject = [] as const;
  static provide = 'infra' as const;

  private readonly registered: ReturnType<typeof hostingProviders>;
  private readonly config: Config;
  private readonly installations: ReturnType<typeof installationProviders>;

  constructor(ctx: Context, config: Config) {
    super(ctx, 'infra');
    this.config = config;
    this.registered = hostingProviders(config.providers, config.contract);
    this.installations = installationProviders(config.installationDeployment);
  }

  /** Resolve a provider after the caller has authenticated and loaded the instance binding. */
  forProvider(id: string): InfraProvider | undefined {
    const alias = this.config.aliases && Object.hasOwn(this.config.aliases, id) ? this.config.aliases[id] : undefined;
    return this.registered.get(id) ?? (alias ? this.registered.get(alias) : undefined);
  }

  installation(provider: string) {
    return this.installations.get(provider);
  }

  providerCapability(key: symbol, id = this.config.provider): unknown {
    const provider: HostingPlugin | undefined = this.registered.get(id);
    return provider?.capabilities?.get(key);
  }

  forInstance(instance: HostingTarget): InfraProvider | undefined {
    const plugin = this.forProvider(instance.provider) as HostingPlugin | undefined;
    return plugin?.bindInstance ? plugin.bindInstance(instance) : plugin;
  }

  get impl(): InfraProvider { return this.registered.require(this.config.provider); }
  describe() { return this.impl.describe(); }
  validatePlan(plan: InfraPlan) { return this.impl.validatePlan(plan); }
  applyPlan(plan: InfraPlan) {
    if (plan.provider === 'unbound') throw new Error('Select a hosting provider before deploying this placement');
    return this.impl.applyPlan(plan);
  }
  readState(instanceId: string) { return this.impl.readState(instanceId); }
  deleteInstance(instanceId: string, options?: DeleteOptions) {
    return options ? this.impl.deleteInstance(instanceId, options) : this.impl.deleteInstance(instanceId);
  }
  putSecretValue(input: Parameters<NonNullable<InfraProvider['putSecretValue']>>[0]) {
    if (!this.impl.putSecretValue || !this.canDeliverSecrets) throw new ProviderUnsupported('putSecretValue');
    return this.impl.putSecretValue(input);
  }
  secretPresence(input: Parameters<NonNullable<InfraProvider['secretPresence']>>[0]) {
    if (!this.impl.secretPresence || !this.impl.describe().operations.includes('secretPresence')) throw new ProviderUnsupported('secretPresence');
    return this.impl.secretPresence(input);
  }
  get canDeliverSecrets(): boolean { return this.impl.describe().operations.includes('putSecretValue'); }
  redeploy(input: Parameters<NonNullable<InfraProvider['redeploy']>>[0]) {
    if (!this.impl.redeploy || !this.canRedeploy) throw new ProviderUnsupported('redeploy');
    return this.impl.redeploy(input);
  }
  get canRedeploy(): boolean { return this.impl.describe().operations.includes('redeploy'); }
}

declare module 'cordis' {
  interface Context { infra: InfraService }
}
