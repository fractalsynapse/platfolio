import { createHash } from 'node:crypto';
import { z } from 'zod';
import { physicalServiceName, type RailwayInfraProvider } from '@platfolio/contracts';
import type { ReviewedRedeploy, ReviewedRedeployResult } from '../../../contracts/src/customer-hosting-commands.ts';
import type { customerOpenBao } from './customer-openbao.ts';
import type { dependencyProvisioning } from './dependency-provisioning.ts';
import { renewalServices } from '../reviewed-redeploy.ts';

const journal = z.strictObject({
  intent: z.string(),
  deployments: z.record(z.string(), z.string().nullable()),
  complete: z.boolean(),
});
type Provision = ReturnType<typeof dependencyProvisioning>;
type Bao = Pick<ReturnType<typeof customerOpenBao>, 'dependency'>;
type Driver = Pick<RailwayInfraProvider, 'readState' | 'redeploy'>;
type Renewal = ReviewedRedeploy & { dependencyRenewal: NonNullable<ReviewedRedeploy['dependencyRenewal']> };
type Authorize = (pins: (ReviewedRedeploy['previous'][number] & { image: string })[], checkOnly?: true) =>
  Promise<'ready' | 'registry' | 'stale'>;

export function dependencyRenewal(bao: Bao, provision: Provision) {
  return async (driver: Driver, command: Renewal, authorize: Authorize): Promise<ReviewedRedeployResult> => {
    const { target, previous, plan, environment, checkOnly, dependencyRenewal: options } = command;
    const declared = plan?.environments[0]?.services;
    if (!plan || !declared || plan.provider !== 'railway' || target.provider !== 'railway' || !target.workspaceId ||
        plan.instanceId !== target.id || plan.teamId !== target.teamId || plan.environments.length !== 1 ||
        plan.environments[0]?.name !== environment || previous.length !== declared.length ||
        new Set(previous.map(({ service }) => service)).size !== previous.length ||
        previous.some(pin => !declared.some(({ name, digest }) => pin.service === name && pin.digest === digest))) return 'stale';

    const store = bao.dependency('_host', { appId: target.id, environment, id: options.operationId });
    const intent = createHash('sha256').update(JSON.stringify(
      [target.teamId, target.workspaceId, plan.planHash, environment, options, previous])).digest('hex');
    const saved = await store.read();
    const state = saved.grant === undefined ? { intent, deployments: {}, complete: false } : journal.parse(saved.grant);
    if (state.intent !== intent) return 'stale';
    let version = saved.version;
    const snapshot = await driver.readState(target.id);
    if (snapshot.projectExternalId !== options.projectId) return 'stale';
    const pins = previous.map(pin => {
      const current = snapshot.services.find(({ name, environment: actual }) =>
        actual === environment && name === physicalServiceName(pin.service, environment));
      if (!current?.image.endsWith('@' + pin.digest)) return;
      return { ...pin, image: current.image, current };
    });
    if (pins.some(pin => !pin)) return 'stale';
    const workloads = pins.filter(pin => pin !== undefined);
    for (const { service, current, deploymentId, digest } of workloads) {
      const witness = Object.hasOwn(state.deployments, service) ? state.deployments[service] : undefined;
      if (['pending', 'building', 'deploying'].includes(current.status) ||
          typeof witness === 'string' && current.deploymentId === deploymentId) return checkOnly ? 'stale' : 'pending';
      if (witness === undefined && current.deploymentId !== deploymentId ||
          typeof witness === 'string' && current.deploymentId !== witness) return 'stale';
      if (current.status !== 'live' || !current.deploymentId || current.deployedDigest !== digest) return 'stale';
    }
    const access = await authorize(workloads, checkOnly);
    if (access !== 'ready' || checkOnly) return access;
    if (state.complete) return 'submitted';

    // Reuse the same replacement credential while any provider deployment is pending.
    const prepared = await provision(target, plan, options.placements, { renewal: options.operationId });
    const companions = new Set([...prepared.prerequisites.values()].flatMap(services => [...services]));
    const affected = options.onlyPlacement ? renewalServices(options.placements) : new Set(workloads.map(({ service }) => service));
    const selected = workloads.filter(({ service }) => affected.has(service));
    if (!selected.length || selected.length !== affected.size) return 'stale';
    const order = [...selected.filter(pin => companions.has(pin.service)), ...selected.filter(pin => !companions.has(pin.service))];
    const persist = async () => { await store.write(state, version++); };
    for (const { service, image, current } of order) {
      if (Object.hasOwn(state.deployments, service) && typeof state.deployments[service] === 'string') continue;
      if (!Object.hasOwn(state.deployments, service)) {
        state.deployments[service] = null;
        await persist();
      }
      const attached = [...(prepared.values.get(service) ?? [])].map(([name, value]) => ({ name, value }));
      const result = await driver.redeploy({ instanceId: target.id, environment, service }, image, current.deploymentId, undefined, attached);
      if (result.verified && result.configurationDeploymentId) {
        state.deployments[service] = result.configurationDeploymentId;
        await persist();
      }
      // A prior live deployment is not evidence for the new credential. Read
      // the new deployment's health on the next pass before restarting a consumer.
      return 'pending';
    }
    await prepared.complete();
    state.complete = true;
    await persist();
    return 'submitted';
  };
}
