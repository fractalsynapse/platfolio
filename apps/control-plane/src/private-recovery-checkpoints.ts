import { portablePublicationInstaller } from '../../../packages/contracts/src/marketplace-publication.ts';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  InfraPlanSchema, MarketplaceRecoveryInputSchema, MarketplaceRecoveryInventorySchema, matchesMarketplaceRelease,
  recoveryBlockers,
} from '@platfolio/contracts';
import type { ExtensionDescriptor } from '@platfolio/kernel';
import { marketplaceBundleManifest } from '@platfolio/manifest';
import type { scoped as scopedRoute } from './capabilities.ts';
import { privateOperationTimeoutMs, type customerLaunch } from './customer-launch.ts';
import { badRequest, notFound, send } from './respond.ts';

export function privateRecoveryCheckpoints(scoped: typeof scopedRoute, customer: ReturnType<typeof customerLaunch> | undefined): ExtensionDescriptor {
  const path = '/api/v1/instances/{instanceId}/recovery-checkpoints/staging';
  const conflict = (message: string) => ({ status: 409, body: { error: 'conflict', message } });
  const unavailable = () => ({ status: 503, body: { error: 'recovery-unavailable',
    message: 'Check the private spoke worker, Railway connection, and spoke registry. Then retry.' } });

  return {
    id: 'private-recovery-checkpoints',
    requires: ['store', 'identity', 'infra'],
    routes: ([
      ['GET', 'readStagingRecoveryCheckpoints'],
      ['POST', 'recordStagingRecoveryCheckpoint'],
    ] as const).map(([method, operation]) => scoped(method, path, operation, 'marketplace.manage',
      async ({ teamId, personId, context: { store } }, request, params) => {
        const id = params.instanceId ?? '';
        const absent = () => notFound('OCI installation', id);
        const launch = customer;
        if (!launch || launch.teamId !== teamId) return absent();
        const input = method === 'POST' ? MarketplaceRecoveryInputSchema.safeParse(request.body) : undefined;
        if (method === 'POST' && (request.bodyError || !input?.success)) {
          return badRequest('Select a backup and enter the time that writes stopped.');
        }
        const check = async () => {
          const instance = await store.getInstance(id);
          if (!instance.ok || instance.value.teamId !== teamId) return absent();
          const { name, provider, state } = instance.value;
          const installed = await store.getMarketplaceInstall(teamId, name);
          if (installed?.instance.id !== id || !installed.receipt.release.bundle || provider !== 'railway') return absent();
          const pin = await store.getMarketplaceReleasePin(id, 'staging');
          if (!pin || state !== 'live') return conflict('Verify a running staging release before checking its backups.');
          if (input?.success && !isDeepStrictEqual(input.data.expectedPin, pin)) {
            return conflict('Staging has changed. Refresh the verified release before selecting a backup.');
          }

          const original = installed.receipt.id === pin.receiptId;
          const desired = original ? await store.getPlan(id) : undefined;
          const candidate = original ? undefined : await store.findRetainedMarketplaceRelease(id, pin.release);
          const receipt = original ? installed.receipt : candidate?.receipt;
          const plan = InfraPlanSchema.safeParse(original ? (desired?.ok ? desired.value.plan : undefined) : candidate?.plan);
          if (!receipt?.release.bundle || receipt.id !== pin.receiptId || !matchesMarketplaceRelease(receipt.release, pin.release) ||
              !plan.success || plan.data.planHash !== pin.planHash || plan.data.instanceId !== id || plan.data.teamId !== teamId) {
            return conflict('The staging release does not have a matching local receipt and plan.');
          }
          const probe = receipt.variant === 'starter-template' ? undefined :
            marketplaceBundleManifest(receipt.release.bundle, receipt.release.images, receipt.variant, receipt.release.version, portablePublicationInstaller(receipt.release.installer)).manifest.spec.dataRecovery;
          const checkpoints = await store.listMarketplaceRecoveryCheckpoints(id);
          if (input?.success) {
            const replay = checkpoints.find(({ backup }) => backup.id === input.data.backupId);
            if (replay) return isDeepStrictEqual(replay.pin, pin) && replay.writeCutoff === input.data.writeCutoff
              ? send(operation, 200, replay) : conflict('This backup already has a different checkpoint.');
            const cutoff = Date.parse(input.data.writeCutoff);
            if (cutoff < Date.parse(pin.verifiedAt) || cutoff > Date.now()) {
              return conflict('The write cutoff must be after staging verification and at or before the current time.');
            }
            request.raw?.setTimeout?.(privateOperationTimeoutMs + 5_000);
          }

          const worker = await launch.call('hosting-recovery-inventory', { target: { id, name, teamId, provider,
            artifact: { selection: pin.release, receiptId: receipt.id, images: receipt.release.images } },
          pin, plan: plan.data, verifyImages: method === 'POST', ...(probe ? { probe } : {}) });
          if (!worker.ok) {
            const code = (worker.detail as { code?: unknown } | undefined)?.code;
            if (worker.status === 409 && typeof code === 'string' && Object.hasOwn(recoveryBlockers, code)) {
              return conflict(recoveryBlockers[code as keyof typeof recoveryBlockers]);
            }
            return unavailable();
          }
          const inventory = MarketplaceRecoveryInventorySchema.safeParse(worker.body);
          if (!inventory.success || inventory.data.target.projectId !== pin.projectId) return unavailable();
          const { target, backups, data } = inventory.data;
          if (!input?.success) return send(operation, 200, { target, backups, pin, checkpoints, ...(data ? { data } : {}) });
          if (probe && data?.schema !== probe.schema) return conflict(recoveryBlockers['recovery-data-mismatch']);
          const now = new Date();
          const backup = backups.find(({ id }) => id === input.data.backupId);
          if (!backup || Date.parse(backup.createdAt) < Date.parse(input.data.writeCutoff) || Date.parse(backup.createdAt) > now.getTime() ||
              backup.expiresAt && Date.parse(backup.expiresAt) <= now.getTime()) {
            return conflict('Choose an available backup from this staging volume taken after writes stopped.');
          }
          if (pin.environment !== 'staging') return unavailable();
          const saved = await store.recordMarketplaceRecoveryCheckpoint(id, {
            id: randomUUID(), target, pin: { ...pin, environment: pin.environment }, backup,
            writeCutoff: input.data.writeCutoff, recordedAt: now.toISOString(), recordedBy: personId,
            ...(data ? { data } : {}),
          });
          return saved.ok ? send(operation, 200, saved.value) : saved.code === 'conflict' ? conflict(saved.reason) : unavailable();
        };
        try {
          return method === 'GET' ? await check() : await store.withMarketplaceReleaseExecution(id, check) ??
            conflict('A release or checkpoint operation is already in progress for this app.');
        } catch { return unavailable(); }
      }, true)),
  };
}
