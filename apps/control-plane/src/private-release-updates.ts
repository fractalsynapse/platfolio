import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  InfraPlanSchema, MarketplacePlatformAcquisitionInputSchema, MarketplacePromoteReleaseInputSchema, MarketplaceReleasePinSchema,
  MarketplaceRestoreReleaseInputSchema, MarketplaceStageReleaseInputSchema, StateSnapshotSchema, VerifiedMarketplaceInstallSchema,
  matchesMarketplaceRelease, physicalServiceName, type Instance, type MarketplaceReleasePin, type MarketplaceReleaseUpdateRecord,
  type StateSnapshot, type VerifiedMarketplaceInstall,
} from '@platfolio/contracts';
import type { ExtensionDescriptor } from '@platfolio/kernel';
import type { scoped as scopedRoute } from './capabilities.ts';
import type { customerLaunch } from './customer-launch.ts';
import { privateOperationTimeoutMs } from './customer-launch.ts';
import { badRequest, notFound, send } from './respond.ts';

const path = '/api/v1/instances/{instanceId}/release-updates';
const conflict = (message: string) => ({ status: 409, body: { error: 'conflict', message } });
const unavailable = () => ({ status: 503, body: { error: 'release-update-unavailable', message: 'Check the private worker, provider connection, and store, then retry.' } });
const select = MarketplacePlatformAcquisitionInputSchema.strip();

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

function stagingRecipe(install: VerifiedMarketplaceInstall) {
  const staging = install.plan?.environments.find(({ name }) => name === 'staging');
  if (!staging || staging.services.some(({ preDeployCommand }) => preDeployCommand)) return;
  return { ...staging, services: staging.services.map(({ image, digest, ...configuration }) => configuration) };
}

function rollbackRelease(latest: MarketplaceReleaseUpdateRecord | undefined, active: MarketplaceReleasePin | undefined) {
  if (latest?.operation.action === 'stage' && latest.operation.state === 'verified' && active &&
    matchesMarketplaceRelease(active.release, latest.operation.release)) return latest.previous.release;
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
  const applying = new Set<string>();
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
          return send('readStagingMarketplaceRelease', 200, {
            installed: select.parse(install.receipt.release), ...(active ? { active } : {}),
            ...(latest ? { operation: latest.operation } : {}), ...(rollback ? { rollback } : {}),
          });
        } catch { return unavailable(); }
      }),
      scoped('POST', path + '/{operationId}/apply', 'applyStagingMarketplaceRelease', 'marketplace.manage',
        async ({ teamId, context: { store } }, request, params) => {
          const id = params.instanceId ?? '';
          const operationId = params.operationId ?? '';
          if (customer?.teamId !== teamId) return notFound('marketplace instance', id);
          if (applying.has(id)) return conflict('A staging release is already applying. Refresh its status.');
          applying.add(id);
          try {
            const record = await store.getMarketplaceReleaseUpdate(id, operationId);
            if (!record || record.operation.action === 'promote' || record.operation.checkpointId || record.operation.environment !== 'staging') {
              return notFound('staging release operation', operationId);
            }
            const instance = await store.getInstance(id);
            if (!instance.ok) return notFound('marketplace instance', id);
            const active = await store.getMarketplaceReleasePin(id, 'staging');
            if (record.operation.state === 'verified') return send('applyStagingMarketplaceRelease', 200, {
              operation: record.operation, ...(active ? { active } : {}),
            });
            if (instance.value.state !== 'live' || !active || !isDeepStrictEqual(active, record.previous)) {
              return conflict('Refresh the last verified staging pin and check that this installation is running.');
            }
            const { receipt, plan } = record.candidate;
            if (!plan) return conflict('The recorded release is missing its deployment plan.');
            request.raw?.setTimeout?.(privateOperationTimeoutMs + 5_000);
            const { name, provider } = instance.value;
            const outcome = await customer.call('hosting-staging-release', { target: { id, name, teamId, provider,
              artifact: { selection: record.operation.release, receiptId: receipt.id, images: receipt.release.images },
            }, plan, previous: record.previous });
            const observed = outcome.ok && StateSnapshotSchema.safeParse(outcome.body);
            const evidence = observed && observed.success && observedPin(instance.value, record.candidate, 'staging', observed.data);
            if (!evidence || evidence.projectId !== record.previous.projectId) return unavailable();
            const verified = await store.verifyMarketplaceReleaseUpdate(id, operationId, evidence);
            if (!verified.ok) return conflict('The observed deployment no longer matches the recorded release.');
            return send('applyStagingMarketplaceRelease', 200, { operation: verified.value.operation, active: evidence });
          } catch { return unavailable(); }
          finally { applying.delete(id); }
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
              const staged = await store.getMarketplaceReleaseUpdate(instanceId, command.stagingOperationId);
              const stagePin = await store.getMarketplaceReleasePin(instanceId, 'staging');
              if (staged?.operation.action !== 'stage' || staged.operation.state !== 'verified' ||
                  !staged.operation.evidence || !stagePin || !matchesMarketplaceRelease(stagePin.release, staged.operation.release) ||
                  stagePin.planHash !== staged.operation.evidence.planHash) {
                return conflict('Verify the staging deployment before requesting promotion.');
              }
              candidate = staged.candidate;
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
            if (command.action === 'stage' || command.action === 'rollback') {
              const current = matchesMarketplaceRelease(original.receipt.release, previous.release)
                ? original : await store.findRetainedMarketplaceRelease(instanceId, previous.release);
              const recipe = current && stagingRecipe(current);
              if (!recipe || !isDeepStrictEqual(recipe, stagingRecipe(candidate))) {
                return conflict('Use an image-only release with the same staging configuration and no pre-deploy command.');
              }
            }
            const record: MarketplaceReleaseUpdateRecord = {
              operation: {
                id: randomUUID(), instanceId, environment, action: action === 'rollback' ? 'restore' : action,
                state: 'recorded', requestedBy: personId,
                requestedAt: new Date().toISOString(), release: select.parse(candidate.receipt.release), receiptId: candidate.receipt.id,
                ...(command.action === 'promote' ? { stagingOperationId: command.stagingOperationId } : {}),
                ...(command.action === 'restore' ? { checkpointId: command.checkpointId } : {}),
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
