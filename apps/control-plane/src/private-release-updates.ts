import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  InfraPlanSchema, MarketplacePlatformAcquisitionInputSchema, MarketplacePromoteReleaseInputSchema, MarketplaceReleasePinSchema,
  MarketplaceRestoreReleaseInputSchema, MarketplaceStageReleaseInputSchema, StateSnapshotSchema, VerifiedMarketplaceInstallSchema,
  MarketplaceRecoveryPreparedSchema, MarketplaceRecoveryResultSchema, matchesMarketplaceRelease, physicalServiceName, recoveryBlockers,
  releaseSwitchBlockers, type Instance, type MarketplaceReleasePin, type MarketplaceReleaseUpdateRecord,
  type StateSnapshot, type Store, type VerifiedMarketplaceInstall,
} from '@platfolio/contracts';
import type { ExtensionDescriptor } from '@platfolio/kernel';
import { marketplaceBundleManifest } from '@platfolio/manifest';
import type { scoped as scopedRoute } from './capabilities.ts';
import type { customerLaunch } from './customer-launch.ts';
import { privateOperationTimeoutMs } from './customer-launch.ts';
import { badRequest, notFound, send } from './respond.ts';

const path = '/api/v1/instances/{instanceId}/release-updates';
const conflict = (message: string) => ({ status: 409, body: { error: 'conflict', message } });
const unavailable = () => ({ status: 503, body: { error: 'release-update-unavailable', message: 'Check the private worker, provider connection, and store, then retry.' } });
const select = MarketplacePlatformAcquisitionInputSchema.strip();

function recoveryDeclaration({ receipt: { variant, release } }: VerifiedMarketplaceInstall) {
  if (variant !== 'starter-template' && release.bundle) {
    return marketplaceBundleManifest(release.bundle, release.images, variant, release.version).manifest.spec.dataRecovery;
  }
}

function recoveryBlocked(outcome: { status?: number | undefined; detail?: unknown }) {
  const code = (outcome.detail as { code?: unknown } | undefined)?.code;
  return outcome.status === 409 && typeof code === 'string' && Object.hasOwn(recoveryBlockers, code)
    ? conflict(recoveryBlockers[code as keyof typeof recoveryBlockers]) : unavailable();
}

async function recoveryTransition(store: Pick<Store, 'getMarketplaceRecoveryCheckpoint'>, instanceId: string,
  current: VerifiedMarketplaceInstall, candidate: VerifiedMarketplaceInstall, pin: MarketplaceReleasePin, allowMigration: boolean) {
  const from = recoveryDeclaration(current);
  const to = recoveryDeclaration(candidate);
  if (from?.schema === to?.schema) return { allowed: true } as const;
  if (pin.environment === 'production') return { allowed: false,
    message: 'A production schema change requires a reviewed production recovery checkpoint.' } as const;
  if (!allowMigration || !to || to.previousSchema !== from?.schema) return { allowed: false,
    message: 'Use a release that declares this predecessor schema, or restore the previous schema with a checkpoint.' } as const;
  if (!from) return { allowed: true } as const;
  const checkpoint = pin.recovery && await store.getMarketplaceRecoveryCheckpoint(instanceId, pin.recovery.checkpointId);
  if (!checkpoint?.data || checkpoint.data.schema !== from.schema || !matchesMarketplaceRelease(checkpoint.pin.release, pin.release) ||
      checkpoint.backup.expiresAt && Date.parse(checkpoint.backup.expiresAt) <= Date.now()) return { allowed: false,
    message: 'Rehearse a restore of the verified staging release before applying the schema change.' } as const;
  return { allowed: true, recovery: { probe: to, checkpoint } } as const;
}

const mutations = {
  stage: { operation: 'stageMarketplaceRelease', schema: MarketplaceStageReleaseInputSchema.transform((input) =>
    ({ ...input, action: 'stage' as const, environment: 'staging' as const })) },
  rollback: { operation: 'rollbackStagingMarketplaceRelease', schema: MarketplaceStageReleaseInputSchema.transform((input) =>
    ({ ...input, action: 'rollback' as const, environment: 'staging' as const })) },
  promote: { operation: 'promoteMarketplaceRelease', schema: MarketplacePromoteReleaseInputSchema.transform((input) =>
    ({ ...input, action: 'promote' as const, environment: 'production' as const })) },
  restore: { operation: 'restoreMarketplaceRelease', schema: MarketplaceRestoreReleaseInputSchema.transform((input) =>
    ({ ...input, action: 'restore' as const })) },
} as const;

function planMatchesBundle({ plan, receipt }: VerifiedMarketplaceInstall): boolean {
  if (!plan || !receipt.release.bundle || receipt.release.source) return false;
  const images = new Set(plan.environments.flatMap(({ services }) => services.map(({ image, digest }) => image + '@' + digest)));
  return images.size === receipt.release.images.length && receipt.release.images.every((image) => images.has(image));
}

function imageOnlyRecipe(install: VerifiedMarketplaceInstall, environment: MarketplaceReleasePin['environment']) {
  const recipe = install.plan?.environments.find(({ name }) => name === environment);
  if (!recipe || recipe.services.some(({ preDeployCommand }) => preDeployCommand)) return;
  return { ...recipe, services: recipe.services.map(({ image, digest, ...configuration }) => configuration) };
}

function compatibleImageRelease(current: VerifiedMarketplaceInstall | undefined, candidate: VerifiedMarketplaceInstall,
  previous: MarketplaceReleasePin) {
  if (!current || current.plan?.planHash !== previous.planHash) return false;
  const recipe = imageOnlyRecipe(current, previous.environment);
  return recipe && isDeepStrictEqual(recipe, imageOnlyRecipe(candidate, previous.environment));
}

function rollbackRelease(latest: MarketplaceReleaseUpdateRecord | undefined, active: MarketplaceReleasePin | undefined) {
  if (latest?.operation.action === 'stage' && latest.operation.state === 'verified' && active &&
    matchesMarketplaceRelease(active.release, latest.operation.release)) return latest.previous.release;
}

async function stagingEvidence(store: Pick<Store, 'latestStagingMarketplaceReleaseUpdate' | 'getMarketplaceReleasePin'>, instanceId: string, operationId: string) {
  const [latest, active] = await Promise.all([
    store.latestStagingMarketplaceReleaseUpdate(instanceId), store.getMarketplaceReleasePin(instanceId, 'staging'),
  ]);
  if (latest?.operation.id === operationId && latest.operation.action === 'stage' &&
      latest.operation.state === 'verified' && latest.operation.evidence && isDeepStrictEqual(active, latest.operation.evidence)) return latest;
}

async function releaseBindings(store: Pick<Store, 'getBinding' | 'getInstance' | 'getCapabilityOffer' | 'getIdentityClient'>,
  customer: NonNullable<ReturnType<typeof customerLaunch>>, instance: Instance, candidate: VerifiedMarketplaceInstall,
  issuer: string, environment: MarketplaceReleasePin['environment']) {
  const { variant, release } = candidate.receipt;
  if (variant === 'starter-template' || !release.bundle) return;
  const { manifest, inventory } = marketplaceBundleManifest(release.bundle, release.images, variant, release.version);
  const variables: Record<string, string[]> = Object.create(null);
  for (const declaration of manifest.spec.capabilities) {
    if (!declaration.required) continue;
    const binding = await store.getBinding(instance.id, declaration.capability);
    if (!binding.ok || binding.value.state !== 'bound') return;
    const provider = await store.getInstance(binding.value.providerInstanceId);
    if (!provider.ok || provider.value.teamId !== instance.teamId || provider.value.state !== 'live') return;
    const offer = await store.getCapabilityOffer(provider.value.id, declaration.capability);
    if (!offer.ok || offer.value.teamId !== instance.teamId) return;
    if (declaration.capability === 'identity') {
      const target = await store.getIdentityClient(instance.id, environment);
      if (target?.teamId !== instance.teamId || target.boundAt !== binding.value.boundAt ||
          target.providerInstanceId !== provider.value.id) return;
      const placement = await customer.identity({ action: 'status', target, controlPlaneIssuer: issuer });
      if (placement.placement?.state !== 'placed') return;
    }
    for (const entry of inventory) {
      if (entry.kind !== 'output' || !entry.from.startsWith(declaration.capability + '#') ||
          entry.environments && !entry.environments.includes(environment)) continue;
      const output = entry.from.slice(declaration.capability.length + 1);
      if (!offer.value.outputs.some((item) => item.output === output) ||
          !binding.value.destinations.some((item) => item.output === output && item.into.includes(entry.name))) return;
      const services = entry.service ? [entry.service] :
        candidate.plan?.environments.find(({ name }) => name === environment)?.services.map(({ name }) => name) ?? [];
      for (const service of services) (variables[service] ??= []).push(entry.name);
    }
  }
  return variables;
}

/** A previous apply is insufficient on its own. Adopt only the actually running deployment and digest set. */
function observedPin(
  instance: Instance,
  original: VerifiedMarketplaceInstall,
  environment: MarketplaceReleasePin['environment'],
  snapshot: StateSnapshot,
) {
  const services = original.plan?.environments.find(({ name }) => name === environment)?.services;
  if (snapshot.instanceId !== instance.id || !original.plan || !services?.length) return;
  const observed = services.map(({ name, digest }) => {
    const physical = physicalServiceName(name, environment);
    const deployed = snapshot.services.find((service) => service.environment === environment && service.name === physical);
    return deployed?.status === 'live' && deployed.deploymentId && deployed.deployedDigest === digest
      ? { name, digest, deploymentId: deployed.deploymentId } : undefined;
  });
  if (observed.some((service) => !service)) return;
  const result = MarketplaceReleasePinSchema.safeParse({
    environment, release: select.parse(original.receipt.release), receiptId: original.receipt.id, planHash: original.plan.planHash,
    projectId: snapshot.projectExternalId, verifiedAt: snapshot.capturedAt, services: observed,
  });
  return result.success ? result.data : undefined;
}

export function privateReleaseUpdates(scoped: typeof scopedRoute, customer: ReturnType<typeof customerLaunch> | undefined): ExtensionDescriptor {
  async function executeRelease(store: Pick<Store, 'withMarketplaceReleaseExecution'>, instanceId: string,
    execute: () => Promise<ReturnType<typeof send> | ReturnType<typeof conflict> | ReturnType<typeof notFound> | ReturnType<typeof unavailable>>) {
    try {
      return await store.withMarketplaceReleaseExecution(instanceId, execute) ??
        conflict('A release is already applying for this app. Refresh its deployment status.');
    } catch { return unavailable(); }
  }
  return {
    id: 'private-release-updates',
    requires: ['store', 'identity', 'infra'],
    routes: [
      scoped('GET', path, 'readStagingMarketplaceRelease', 'instance.read', async ({ teamId, context: { store } }, _request, params) => {
        const id = params.instanceId ?? '';
        if (customer?.teamId !== teamId) return notFound('marketplace instance', id);
        try {
          const instance = await store.getInstance(id);
          if (!instance.ok) return notFound('marketplace instance', id);
          const install = await store.getMarketplaceInstall(teamId, instance.value.name);
          if (install?.instance.id !== id || !install.receipt.release.bundle) return notFound('marketplace instance', id);
          const active = await store.getMarketplaceReleasePin(id, 'staging');
          const latest = await store.latestStagingMarketplaceReleaseUpdate(id);
          const rollback = rollbackRelease(latest, active);
          const recovery = await store.latestStagingMarketplaceRecovery(id);
          const stored = await store.getPlan(id);
          const plan = stored.ok && InfraPlanSchema.safeParse(stored.value.plan);
          const production = plan && plan.success && plan.data.environments.some(({ name }) => name === 'production')
            ? {
                active: await store.getMarketplaceReleasePin(id, 'production'),
                operation: (await store.latestProductionMarketplacePromotion(id))?.operation,
              } : undefined;
          return send('readStagingMarketplaceRelease', 200, {
            installed: select.parse(install.receipt.release), ...(active ? { active } : {}),
            ...(latest ? { operation: latest.operation } : {}), ...(rollback ? { rollback } : {}),
            ...(recovery ? { recovery: recovery.operation } : {}),
            ...(production ? { production } : {}),
          });
        } catch { return unavailable(); }
      }),
      ...([
        ['staging', '/apply', 'applyStagingMarketplaceRelease'],
        ['production', '/apply-production', 'applyProductionMarketplaceRelease'],
      ] as const).map(([environment, suffix, operation]) =>
        scoped('POST', path + '/{operationId}' + suffix, operation, 'marketplace.manage',
        async ({ teamId, context: { store, identity } }, request, params) => {
          const id = params.instanceId ?? '';
          const operationId = params.operationId ?? '';
          if (customer?.teamId !== teamId) return notFound('marketplace instance', id);
          request.raw?.setTimeout?.(privateOperationTimeoutMs + 5_000);
          return executeRelease(store, id, async () => {
            const record = await store.getMarketplaceReleaseUpdate(id, operationId);
            if (!record || record.operation.checkpointId || record.operation.environment !== environment ||
                (record.operation.action === 'promote') !== (environment === 'production')) {
              return notFound('image release operation', operationId);
            }
            const instance = await store.getInstance(id);
            if (!instance.ok) return notFound('marketplace instance', id);
            const active = await store.getMarketplaceReleasePin(id, environment);
            if (record.operation.state === 'verified') return send(operation, 200, {
              operation: record.operation, ...(active ? { active } : {}),
            });
            if (record.operation.cancelledAt) return conflict('This promotion was cancelled. Prepare a new promotion.');
            if (instance.value.state !== 'live' || !active || !isDeepStrictEqual(active, record.previous)) {
              return conflict('Refresh the last verified environment pin and check that this installation is running.');
            }
            const { receipt, plan } = record.candidate;
            if (!plan) return conflict('The recorded release is missing its deployment plan.');
            const { name, provider } = instance.value;
            const command = { target: { id, name, teamId, provider,
              artifact: { selection: record.operation.release, receiptId: receipt.id, images: receipt.release.images },
            }, plan, previous: record.previous };
            const installed = await store.getMarketplaceInstall(teamId, name);
            const storedPlan = await store.getPlan(id);
            const originalPlan = storedPlan.ok && InfraPlanSchema.safeParse(storedPlan.value.plan);
            const current = installed?.instance.id === id && installed.receipt.id === active.receiptId
              ? { receipt: installed.receipt, ...(originalPlan && originalPlan.success ? { plan: originalPlan.data } : {}) }
              : await store.findRetainedMarketplaceRelease(id, active.release);
            if (!current || !compatibleImageRelease(current, record.candidate, active)) {
              return conflict(`Use an image-only release with the same ${environment} configuration and no pre-deploy command.`);
            }
            const transition = await recoveryTransition(store, id, current, record.candidate, active, record.operation.action === 'stage');
            if (!transition.allowed) return conflict(transition.message);
            const bindingVariables = await releaseBindings(store, customer, instance.value, record.candidate, identity.config.issuer, environment);
            if (!bindingVariables) return conflict(`A required service binding is missing or unavailable. Check the app’s Connections in ${environment}, then retry.`);
            let outcome;
            if (environment === 'production') {
              const staged = await stagingEvidence(store, id, record.operation.stagingOperationId ?? '');
              if (!staged?.operation.evidence || !isDeepStrictEqual(staged.candidate, record.candidate)) return conflict(releaseSwitchBlockers['staging-changed']);
              const stagedBindingVariables = await releaseBindings(store, customer, instance.value, record.candidate, identity.config.issuer, 'staging');
              if (!stagedBindingVariables) return conflict('A required staging service binding is missing or unavailable. Check the app’s Connections in staging, then retry.');
              outcome = await customer.call('hosting-promote-release', { ...command, staged: staged.operation.evidence, bindingVariables, stagedBindingVariables });
              if (!outcome.ok && outcome.status === 409) {
                const detail = outcome.detail as { code?: unknown } | undefined;
                const code = detail?.code;
                if (typeof code === 'string' && Object.hasOwn(releaseSwitchBlockers, code)) {
                  return conflict(releaseSwitchBlockers[code as keyof typeof releaseSwitchBlockers]);
                }
              }
            } else {
              outcome = await customer.call('hosting-staging-release', { ...command, bindingVariables,
                ...('recovery' in transition ? { recovery: transition.recovery } : {}) });
            }
            if (!outcome.ok) return recoveryBlocked(outcome);
            const observed = outcome.ok && StateSnapshotSchema.safeParse(outcome.body);
            const evidence = observed && observed.success && observedPin(instance.value, record.candidate, environment, observed.data);
            if (!evidence || evidence.projectId !== record.previous.projectId) return unavailable();
            const verified = await store.verifyMarketplaceReleaseUpdate(id, operationId, evidence);
            if (!verified.ok) return conflict('The observed deployment no longer matches the recorded release.');
            return send(operation, 200, { operation: verified.value.operation, active: evidence });
          });
        }, true)),
      scoped('POST', path + '/{operationId}/apply-restore', 'applyMarketplaceRecoveryRestore', 'marketplace.manage',
        async ({ teamId, context: { store, identity } }, request, params) => {
          const id = params.instanceId ?? '';
          const operationId = params.operationId ?? '';
          const operation = 'applyMarketplaceRecoveryRestore';
          if (customer?.teamId !== teamId) return notFound('restore operation', operationId);
          request.raw?.setTimeout?.(privateOperationTimeoutMs + 5_000);
          return executeRelease(store, id, async () => {
            const record = await store.getMarketplaceReleaseUpdate(id, operationId);
            if (!record?.operation.checkpointId || !record.operation.restoreVolumeInstanceId || record.operation.environment !== 'staging') {
              return notFound('restore operation', operationId);
            }
            const active = await store.getMarketplaceReleasePin(id, 'staging');
            if (record.operation.state === 'verified') return send(operation, 200, { operation: record.operation, ...(active ? { active } : {}) });
            const instance = await store.getInstance(id);
            const checkpoint = await store.getMarketplaceRecoveryCheckpoint(id, record.operation.checkpointId);
            const probe = recoveryDeclaration(record.candidate);
            const { plan, receipt } = record.candidate;
            if (!instance.ok || ['removed', 'deprovisioning'].includes(instance.value.state) || !isDeepStrictEqual(active, record.previous) ||
                !checkpoint?.data || !probe || !plan || checkpoint.data.schema !== probe.schema ||
                checkpoint.pin.planHash !== plan.planHash || checkpoint.pin.receiptId !== receipt.id) {
              return conflict('Check the current staging pin and the saved recovery checkpoint.');
            }
            const bindingVariables = await releaseBindings(store, customer, instance.value, record.candidate, identity.config.issuer, 'staging');
            if (!bindingVariables) return conflict('A required staging service binding is missing or unavailable.');
            const { name, provider } = instance.value;
            const outcome = await customer.call('hosting-recovery-apply', { target: { id, name, teamId, provider,
              artifact: { selection: record.operation.release, receiptId: receipt.id, images: receipt.release.images } },
            plan, checkpoint, previous: record.previous, probe, bindingVariables, sourceVolumeInstanceId: record.operation.restoreVolumeInstanceId });
            if (!outcome.ok) return recoveryBlocked(outcome);
            const restored = MarketplaceRecoveryResultSchema.safeParse(outcome.body);
            if (!restored.success || restored.data.volumeInstanceId === record.operation.restoreVolumeInstanceId) return unavailable();
            const pin = observedPin(instance.value, record.candidate, 'staging', restored.data.snapshot);
            if (!pin || pin.projectId !== checkpoint.target.projectId) return unavailable();
            const evidence = { ...pin, recovery: { checkpointId: checkpoint.id, volumeInstanceId: restored.data.volumeInstanceId } };
            const verified = await store.verifyMarketplaceReleaseUpdate(id, operationId, evidence);
            return verified.ok ? send(operation, 200, { operation: verified.value.operation, active: evidence }) :
              conflict('The restored deployment no longer matches the checkpoint.');
          });
        }, true),
      scoped('POST', path + '/{operationId}/cancel-promotion', 'cancelMarketplacePromotion', 'marketplace.manage',
        async ({ teamId, personId, context: { store } }, _request, params) => {
          const id = params.instanceId ?? '';
          const operationId = params.operationId ?? '';
          if (customer?.teamId !== teamId) return notFound('promotion', operationId);
          return executeRelease(store, id, async () => {
            const [record, instance] = await Promise.all([store.getMarketplaceReleaseUpdate(id, operationId), store.getInstance(id)]);
            if (!instance.ok || record?.operation.action !== 'promote') return notFound('promotion', operationId);
            const active = await store.getMarketplaceReleasePin(id, 'production');
            const sendCancelled = (promotion: MarketplaceReleaseUpdateRecord) =>
              send('cancelMarketplacePromotion', 200, { operation: promotion.operation, ...(active ? { active } : {}) });
            if (record.operation.cancelledAt) return sendCancelled(record);
            if (record.operation.state !== 'recorded' || !isDeepStrictEqual(active, record.previous)) {
              return conflict('The verified production pin changed. Review the production deployment.');
            }
            const { name, provider } = instance.value;
            const observed = await customer.call('hosting-observe', { id, teamId, name, provider, settledOnly: true });
            const parsed = observed.ok && StateSnapshotSchema.safeParse(observed.body);
            if (!parsed || !parsed.success) return unavailable();
            const state = parsed.data;
            if (state.projectExternalId !== record.previous.projectId || !record.previous.services.every(({ name, digest, deploymentId }) =>
              state.services.some((service) => service.environment === 'production' && service.name === physicalServiceName(name, 'production') &&
                service.status === 'live' && service.deploymentId === deploymentId && service.deployedDigest === digest &&
                service.image.endsWith('@' + digest)))) {
              return conflict('Production images have changed. Review the deployment and finish verification before starting another promotion.');
            }
            const cancelled = await store.cancelMarketplacePromotion(id, operationId);
            if (!cancelled.ok) return conflict('The promotion changed. Refresh the production deployment.');
            await store.appendAudit({ actorKind: 'user', actorRef: personId, action: 'marketplace.release-update.cancelled',
              target: id, detail: { operationId, environment: 'production' } });
            return sendCancelled(cancelled.value);
          });
        }, true),
      scoped('GET', path + '/{operationId}', 'getMarketplaceReleaseUpdate', 'instance.read', async ({ teamId, context: { store } }, _request, params) => {
        const id = params.operationId ?? '';
        if (customer?.teamId !== teamId) return notFound('release operation', id);
        try {
          const record = await store.getMarketplaceReleaseUpdate(params.instanceId ?? '', id);
          if (!record) return notFound('release operation', id);
          const { operation } = record;
          const active = await store.getMarketplaceReleasePin(operation.instanceId, operation.environment);
          return send('getMarketplaceReleaseUpdate', 200, { operation, ...(active ? { active } : {}) });
        } catch { return unavailable(); }
      }),
      ...(['stage', 'rollback', 'promote', 'restore'] as const).map((action) => {
        const { operation, schema } = mutations[action];
        return scoped('POST', path + '/' + action, operation, 'marketplace.manage', async ({ teamId, personId, context: { store, infra } }, request, params) => {
          const instanceId = params.instanceId ?? '';
          if (customer?.teamId !== teamId) return notFound('marketplace instance', instanceId);
          const input = schema.safeParse(request.body);
          if (request.bodyError || !input.success) return badRequest('Supply an exact release and a valid idempotency key for this operation.');
          const command = input.data;
          const { idempotencyKey, expectedRelease, environment } = command;
          const requestHash = createHash('sha256').update(JSON.stringify(command)).digest('hex');
          try {
            const replay = await store.findMarketplaceReleaseUpdate(instanceId, idempotencyKey);
            if (replay) return replay.requestHash === requestHash
              ? send(operation, 202, replay.operation) : conflict('This idempotency key is already in use.');

            const instance = await store.getInstance(instanceId);
            if (!instance.ok) return notFound('marketplace instance', instanceId);
            const install = await store.getMarketplaceInstall(teamId, instance.value.name);
            if (!install || install.instance.id !== instanceId || !install.receipt.release.bundle) {
              return conflict('Select an installed OCI marketplace platform to manage its releases.');
            }
            if (['removed', 'deprovisioning'].includes(instance.value.state)) {
              return conflict('Restore the installation before requesting a release update.');
            }
            const { receipt } = install;
            const desired = await store.getPlan(instanceId);
            const parsedPlan = InfraPlanSchema.safeParse(desired.ok ? desired.value.plan : undefined);
            const original = { receipt, ...(parsedPlan.success ? { plan: parsedPlan.data } : {}) };
            let previous = await store.getMarketplaceReleasePin(instanceId, environment);
            if (!previous) {
              const recorded = await store.getInstanceEnvironment(instanceId, environment);
              const appliedHash = (recorded.ok ? recorded.value.appliedPlanHash : undefined) ?? instance.value.lastAppliedPlanHash;
              if (!original.plan || !desired.ok || original.plan.planHash !== desired.value.planHash ||
                  original.plan.planHash !== appliedHash || original.plan.instanceId !== instanceId ||
                  original.plan.teamId !== teamId || original.plan.provider !== instance.value.provider || !planMatchesBundle(original)) {
                return conflict('Verify the installed release in this environment before requesting an update.');
              }
              const provider = infra.forInstance(instance.value);
              if (!provider?.describe().operations.includes('readState')) return unavailable();
              previous = observedPin(instance.value, original, environment, await provider.readState(instanceId));
            }
            if (!previous || !matchesMarketplaceRelease(previous.release, expectedRelease)) {
              return conflict('Refresh the verified environment pin before requesting an update.');
            }

            let candidate: VerifiedMarketplaceInstall | undefined;
            if (command.action === 'promote') {
              const staged = await stagingEvidence(store, instanceId, command.stagingOperationId);
              const stagePin = staged?.operation.evidence;
              if (!staged || !stagePin || stagePin.projectId !== previous.projectId) {
                return conflict('Verify the staging deployment before requesting promotion.');
              }
              candidate = staged.candidate;
              if (matchesMarketplaceRelease(previous.release, stagePin.release)) return conflict('Production already runs this release.');
              const production = candidate.plan?.environments.find(({ name }) => name === 'production')?.services;
              if (!production || production.length !== stagePin.services.length || !production.every(({ name, digest }) =>
                stagePin.services.some((service) => service.name === name && service.digest === digest))) {
                return conflict('Stage and verify the exact image set intended for production.');
              }
            } else {
              if (command.release.platformId !== receipt.release.platformId) return conflict('Select a release of the installed platform.');
              if (command.action === 'restore' || command.action === 'rollback') {
                if (command.action === 'rollback') {
                  const prior = rollbackRelease(await store.latestStagingMarketplaceReleaseUpdate(instanceId), previous);
                  if (!prior || !matchesMarketplaceRelease(prior, command.release)) {
                    return conflict('Choose the previous verified staging release to roll back.');
                  }
                }
                candidate = await store.findRetainedMarketplaceRelease(instanceId, command.release);
                if (!candidate && matchesMarketplaceRelease(receipt.release, command.release)) candidate = original;
              } else {
                if (matchesMarketplaceRelease(previous.release, command.release)) return conflict('Select a different acquired release to stage an update.');
                const { name, provider } = instance.value;
                const checked = await customer.call('marketplace-verify-install', { target: { id: instanceId, teamId, name, provider }, release: command.release });
                if (!checked.ok) return checked.status === 409
                  ? conflict('Confirm maintenance eligibility and acquire the exact release before requesting an update.') : unavailable();
                candidate = VerifiedMarketplaceInstallSchema.parse(checked.body);
                if (!matchesMarketplaceRelease(candidate.receipt.release, command.release)) return unavailable();
              }
            }
            if (!candidate || !planMatchesBundle(candidate) || candidate.receipt.variant !== receipt.variant || !candidate.plan ||
                candidate.plan.instanceId !== instanceId || candidate.plan.teamId !== teamId || candidate.plan.provider !== instance.value.provider ||
                !candidate.plan.environments.some(({ name }) => name === environment)) {
              return conflict('Select a retained OCI release with a deployment plan for this environment.');
            }
            const current = matchesMarketplaceRelease(original.receipt.release, previous.release)
              ? original : await store.findRetainedMarketplaceRelease(instanceId, previous.release);
            if (!current || !compatibleImageRelease(current, candidate, previous)) {
              return conflict(`Use a release with the same ${environment} hosting configuration and no pre-deploy command.`);
            }
            let restoreVolumeInstanceId: string | undefined;
            if (command.action === 'restore') {
              const checkpoint = await store.getMarketplaceRecoveryCheckpoint(instanceId, command.checkpointId);
              const probe = recoveryDeclaration(candidate);
              if (environment !== 'staging' || !checkpoint?.data || !probe || checkpoint.data.schema !== probe.schema ||
                  checkpoint.pin.projectId !== previous.projectId || checkpoint.pin.planHash !== candidate.plan.planHash ||
                  checkpoint.pin.receiptId !== candidate.receipt.id || !matchesMarketplaceRelease(checkpoint.pin.release, command.release)) {
                return conflict('Select a staging checkpoint with verified application data for the exact retained release.');
              }
              request.raw?.setTimeout?.(privateOperationTimeoutMs + 5_000);
              const { name, provider } = instance.value;
              const outcome = await customer.call('hosting-recovery-apply', { target: { id: instanceId, name, teamId, provider,
                artifact: { selection: command.release, receiptId: candidate.receipt.id, images: candidate.receipt.release.images } },
              plan: candidate.plan, previous, checkpoint, probe, bindingVariables: {} });
              if (!outcome.ok) return recoveryBlocked(outcome);
              const prepared = MarketplaceRecoveryPreparedSchema.safeParse(outcome.body);
              if (!prepared.success) return unavailable();
              restoreVolumeInstanceId = prepared.data.volumeInstanceId;
            } else {
              const transition = await recoveryTransition(store, instanceId, current, candidate, previous, command.action === 'stage');
              if (!transition.allowed) return conflict(transition.message);
            }
            const record: MarketplaceReleaseUpdateRecord = {
              operation: {
                id: randomUUID(), instanceId, environment, action: action === 'rollback' ? 'restore' : action,
                state: 'recorded', requestedBy: personId,
                requestedAt: new Date().toISOString(), release: select.parse(candidate.receipt.release), receiptId: candidate.receipt.id,
                ...(command.action === 'promote' ? { stagingOperationId: command.stagingOperationId } : {}),
                ...(command.action === 'restore' ? { checkpointId: command.checkpointId } : {}),
                ...(restoreVolumeInstanceId ? { restoreVolumeInstanceId } : {}),
              },
              idempotencyKey, requestHash, previous, candidate,
            };
            const saved = await store.recordMarketplaceReleaseUpdate(record);
            if (!saved.ok) return saved.code === 'conflict' ? conflict(saved.reason)
              : saved.code === 'not-found' ? notFound('marketplace instance', instanceId) : unavailable();
            return send(operation, 202, saved.value.operation);
          } catch { return unavailable(); }
        }, true);
      }),
    ],
  };
}
