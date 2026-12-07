import { createHash } from 'node:crypto';
import { paginateById } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import { recoveryInventoryReader, type RecoveryInventory } from './recovery-inventory.ts';

type Types = components['schemas'];
const scopes = ['Workspace configuration', 'Local identity', 'Secret storage', 'Retained images', 'Private worker configuration'];
const backupStatus = { enabled: false, cadenceMinutes: 1440, retentionDays: 30, coverage: [] };
const storageConnectionId = 'owner-recovery-storage';

export function spokeRecoveryStatus(workspace: string, file: string | undefined, key: string | undefined, clock = () => new Date()) {
  const configured = Boolean(file || key);
  let read: ReturnType<typeof recoveryInventoryReader> | undefined;
  try { if (file && key) read = recoveryInventoryReader(workspace, file, key); } catch { /* Report unavailable evidence to the owner. */ }

  async function observe() {
    const now = clock();
    const inventory = await read?.(now).catch(() => undefined);
    const last = inventory?.points[0];
    const stale = Boolean(last && inventory && now.getTime() - Date.parse(inventory.observedAt) > backupStatus.cadenceMinutes * 60_000);
    return { inventory, last, stale };
  }

  return {
    async status() {
      const { inventory, last, stale } = await observe();
      const gaps: Types['Issue'][] = [];
      if (configured && !inventory) gaps.push({ code: 'integration_unverified', message: 'The owner’s recovery inventory could not be verified. Check the storage mount, installation ID and public key.' });
      if (!last) gaps.push({ code: 'integration_unverified', message: 'No workspace recovery point has been verified. Save and verify a recovery copy from the owner’s recovery runner.' });
      if (stale) gaps.push({ code: 'provider_state_uncertain', message: 'The latest inventory check is more than a day old. Verify the owner’s recovery storage again.' });
      if (inventory?.unverifiedCount) gaps.push({ code: 'integration_unverified', message: `${inventory.unverifiedCount} recovery copies could not be verified for this workspace.` });
      if (last) gaps.push({ code: 'unsupported_capability', message: 'Application projects and external storage need their own recovery points.' });
      if (last?.uncoveredCount) gaps.push({ code: 'unsupported_capability', message: `${last.uncoveredCount} additional workspace mounts need their own recovery points.` });
      const body: Types['BackupStatus'] = {
        policy: { ...backupStatus, ...(configured ? { storageConnectionId } : {}) },
        coverage: last ? scopes : [], gaps,
        ...(last && inventory ? { lastVerifiedAt: inventory.observedAt, potentialDataLossSince: last.capturedAt } : {}),
      };
      return { status: 200 as const, body, etag: '"' + createHash('sha256').update(JSON.stringify(body)).digest('base64url') + '"' };
    },
    async list(cursor: string | undefined, limit: number) {
      const { inventory, stale } = await observe();
      const points = (inventory?.points ?? []).map((point) => restorePoint(workspace, point, inventory!.observedAt, stale));
      return { status: 200 as const, body: paginateById(points, limit, cursor, ['spoke-recovery', workspace]) };
    },
  };
}

function restorePoint(workspace: string, point: RecoveryInventory['points'][number], observedAt: string, stale: boolean): Types['RestorePoint'] {
  return {
    id: point.id, scope: { installationId: workspace }, capturedAt: point.capturedAt, status: 'verified',
    dataScopes: scopes, evidence: [{
      source: 'worker', result: 'verified', freshness: stale ? 'stale' : 'current', observedAt, reference: 'Owner recovery inventory',
    }],
  };
}
