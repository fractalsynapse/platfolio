import { physicalServiceName, type HostingTarget, type InfraPlan } from '@platfolio/contracts';
import { appAccessKeyOutput } from '../../../contracts/src/app-access-authority.ts';
import type { DependencyPlacement } from '../../../contracts/src/deployment-dependency-placement.ts';
import type { DeploymentDependencyService } from '../../../kernel/src/deployment-dependencies.ts';
import { teamIdentityIssuer, teamIdentityManager } from '../../../contracts/src/team-identity.ts';
import type { customerOpenBao } from './customer-openbao.ts';
import { applicationRealm, identityResponse, realmClientManager, verifyRealmManagerGrant } from './keycloak-application-realm.ts';
import { realmManagerSlot, type SavedManager } from './customer-identity-provider.ts';
import { retainManagedRecovery, type RecoveryGrant } from './customer-app-recovery.ts';
import { publicHttpsRequest } from './public-https.ts';
import { provisionSharedServiceCredentials } from './shared-service-credentials.ts';

export interface PreparedDependencies {
  plan: InfraPlan;
  values: Map<string, Map<string, string>>;
  prerequisites: Map<string, Set<string>>;
  omittedImages: Set<string>;
  refresh: boolean;
  complete(): Promise<void>;
}

export function dependencyProvisioning(bao: Pick<ReturnType<typeof customerOpenBao>, 'dependency'> &
  { appSecrets?: Pick<ReturnType<typeof customerOpenBao>['appSecrets'], 'read'> } &
  { identity?: Pick<ReturnType<typeof customerOpenBao>['identity'], 'read'> & Partial<Pick<ReturnType<typeof customerOpenBao>['identity'], 'write'>> },
  registry: Pick<DeploymentDependencyService, 'adapter' | 'inputs'>, teamIdentity?: { origin: string; secret: string }) {
  const sharedRealmRequest = publicHttpsRequest(['GET', 'POST']);
  return async (target: HostingTarget, plan: InfraPlan, placements: readonly DependencyPlacement[],
    options: { operatorIssuer?: string; renewal?: string } = {}): Promise<PreparedDependencies> => {
    if (plan.provider !== target.provider || !target.workspaceId || plan.teamId !== target.teamId ||
        plan.instanceId !== target.id || plan.environments.length !== 1) {
      throw new Error('Use the exact reviewed deployment environment.');
    }
    const environment = structuredClone(plan.environments[0]!);
    const services = new Map(environment.services.map(service => [service.name, service]));
    const values = new Map<string, Map<string, string>>();
    const prerequisites = new Map<string, Set<string>>();
    const omittedImages = new Set<string>();
    const completions: (() => Promise<void>)[] = [];
    const slots = new Map<string, Set<string>>();
    let refresh = false;
    function reserve(service: string, name: string) {
      const runtime = services.get(service);
      const used = slots.get(service) ?? new Set<string>();
      if (!runtime || !/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(name) || used.has(name) ||
          runtime.env.some(entry => entry.name === name) || runtime.secrets.some(entry => entry.name === name) ||
          runtime.references?.some(entry => entry.variable === name)) {
        throw new Error('Each dependency output needs a distinct input in the target service.');
      }
      used.add(name);
      slots.set(service, used);
    }
    function attach(service: string, name: string, value: string) {
      if (typeof value !== 'string' || !value.length) throw new Error('A declared dependency output is missing.');
      services.get(service)!.secrets.push({ name, source: 'customer-held' });
      const scoped = values.get(service) ?? new Map<string, string>();
      scoped.set(name, value);
      values.set(service, scoped);
    }
    const ids = new Set<string>();
    const companions = new Set<string>();
    const approved = placements.map(dependency => {
      const { capability, adapterDigest, id, inputs, placement, callback, renewable, credentialOutputs } = dependency;
      const mode = placement.mode === 'team-identity' ? 'shared' : placement.mode;
      const selected = registry.adapter(capability, target.provider, mode, credentialOutputs);
      if (placement.mode === 'team-identity' && (capability !== 'oidc@1' || !selected?.adapter.defaultShared ||
          !teamIdentity || !options.operatorIssuer ||
          teamIdentity.origin !== new URL(options.operatorIssuer).origin)) {
        throw new Error('Configure the spoke team identity realm before deploying this application.');
      }
      if (!selected || selected.digest !== adapterDigest || ids.has(id) || Boolean(callback) !== Boolean(selected.adapter.callback) ||
          Boolean(renewable) !== Boolean(selected.adapter.renewable) || options.renewal && !renewable) {
        throw new Error('Load the exact reviewed Cordis deployment dependency adapter.');
      }
      ids.add(id);
      for (const { service, input } of inputs) reserve(service, input);
      registry.inputs(capability, mode, inputs, slots, credentialOutputs);
      if (placement.mode === 'bundled') {
        if (!services.has(placement.service) || companions.has(placement.service) ||
            environment.domains.some(domain => domain.service === placement.service)) {
          throw new Error('Use a dedicated private bundled dependency service.');
        }
        companions.add(placement.service);
      } else if (placement.mode === 'shared' && placement.omittedImage) omittedImages.add(placement.omittedImage);
      return { dependency, adapter: selected.adapter };
    });

    if (placements.some(({ inputs }) => inputs.some(({ service }) => companions.has(service)))) {
      throw new Error('Bundled companions cannot consume dependency outputs.');
    }
    for (const { dependency, adapter } of approved) {
      const { id, capability, placement, inputs } = dependency;
      const receipt = bao.dependency(capability, { appId: target.id, environment: environment.name, id },
        placement.mode === 'shared' ? placement : undefined);
      const localIdentity = capability === 'oidc@1' && placement.mode === 'shared' ? placement.local : undefined;
      let recovery: RecoveryGrant | undefined;
      const store = placement.mode === 'team-identity' ? { ...receipt, async authority() {
        const { definitionDigest, consumerOrigin, paths } = dependency.callback!;
        return { issuer: teamIdentityIssuer(options.operatorIssuer!), clientId: teamIdentityManager,
          clientSecret: teamIdentity!.secret, definitionDigest, consumerOrigin, callbackPaths: paths };
      } } : localIdentity?.identityProvider ? { ...receipt, async authority() {
        const { appId, environment } = localIdentity.identityProvider!;
        const saved = await bao.identity?.read<SavedManager>('state', realmManagerSlot(appId), environment);
        const manager = saved?.grant;
        const callback = dependency.callback;
        if (!manager || !callback || !options.operatorIssuer ||
            applicationRealm(manager.issuer, options.operatorIssuer)?.origin !== localIdentity.origin) return;
        if (manager.recovery?.issuer === manager.issuer && inputs.some(({ output }) => output === appAccessKeyOutput)) {
          recovery = manager.recovery;
        }
        return { issuer: manager.issuer, clientId: manager.clientId, clientSecret: manager.clientSecret,
          definitionDigest: callback.definitionDigest, consumerOrigin: callback.consumerOrigin, callbackPaths: callback.paths };
      } } : receipt;
      const prepared = dependency.credentialOutputs
        ? await provisionSharedServiceCredentials(target, environment.name, dependency, bao.appSecrets, receipt)
        : await adapter.prepare({
        target: structuredClone(target), plan: structuredClone(plan), dependency: structuredClone(dependency), store,
        ...(options.renewal ? { renewal: options.renewal } : {}),
        ...(placement.mode === 'bundled' && target.provider === 'railway'
          ? { companionHostname: physicalServiceName(placement.service, environment.name) + '.railway.internal' } : {}),
        ...(dependency.callback && options.operatorIssuer ? {
          async identityManager(grant) {
            const localFixture = new URL(grant.issuer).hostname === '127.0.0.1';
            const request = localIdentity?.identityProvider && !localFixture ? sharedRealmRequest : fetch;
            const session = await realmClientManager(grant, options.operatorIssuer!, request);
            if (!await verifyRealmManagerGrant(session, grant)) {
              throw new Error('The delegated application realm manager could not be verified.');
            }
            const { issuer, origin, clients, admin } = session;
            return { issuer, origin, clients, admin, read: identityResponse };
          },
        } : {}),
      });
      for (const { service, input, output } of inputs) {
        if (!Object.hasOwn(prepared.outputs, output)) throw new Error('A declared dependency output is missing.');
        attach(service, input, prepared.outputs[output]!);
        if (placement.mode === 'bundled') {
          const prior = prerequisites.get(service) ?? new Set<string>();
          prior.add(placement.service);
          prerequisites.set(service, prior);
        }
      }
      if (prepared.companionInputs) {
        if (placement.mode !== 'bundled') throw new Error('Companion inputs require a reviewed bundled service.');
        for (const [name, value] of Object.entries(prepared.companionInputs)) {
          reserve(placement.service, name);
          attach(placement.service, name, value);
        }
      }
      refresh ||= Boolean(prepared.refresh);
      if (prepared.complete) completions.push(prepared.complete);
      const identity = bao.identity;
      if (recovery && identity?.write) {
        const grant: RecoveryGrant = recovery;
        const vault = { read: identity.read, write: identity.write };
        completions.push(() => retainManagedRecovery(vault, target.id, environment.name, grant));
      }
    }
    return { plan: { ...plan, environments: [environment] }, values, prerequisites, omittedImages, refresh, async complete() {
      for (const complete of completions) await complete();
    } };
  };
}
