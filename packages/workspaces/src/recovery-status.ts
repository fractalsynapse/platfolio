import { createHash } from 'node:crypto';
import { paginateById } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import { recoveryInventoryReader, type RecoveryInventory, type RecoveryTarget } from './recovery-inventory.ts';
import type { spokeRecoveryPolicies } from './recovery-policy.ts';
import { spokeRecoveryStorage } from '../../contracts/src/spoke-recovery-policy.ts';

type Types = components['schemas'];
const scopes = ['Workspace configuration', 'Local identity', 'Secret storage', 'Retained images', 'Private worker configuration'];
const backupStatus = { enabled: false, cadenceMinutes: 1440, retentionDays: 30, coverage: [] };

export function spokeRecoveryStatus(workspace: string, file: string | undefined, key: string | undefined, clock = () => new Date(),
  policies?: ReturnType<typeof spokeRecoveryPolicies>) {
  const configured = Boolean(file || key);
  let read: ReturnType<typeof recoveryInventoryReader> | undefined;
  try { if (file && key) read = recoveryInventoryReader(workspace, file, key); } catch { /* Report unavailable evidence to the owner. */ }

  async function observe() {
    const now = clock();
    const [inventory, policy] = await Promise.all([
      read?.(now).catch(() => undefined),
      policies?.current().then((current) => ({ current, unavailable: false }))
        .catch(() => ({ current: undefined, unavailable: true })),
    ]);
    const current = policy?.current;
    const last = inventory?.points[0];
    const stale = Boolean(last && inventory && now.getTime() - Date.parse(inventory.observedAt) > backupStatus.cadenceMinutes * 60_000);
    const overdue = Boolean(current?.policy.enabled && now.getTime() - Date.parse(last?.capturedAt ?? current.savedAt) >= current.policy.cadenceMinutes * 60_000);
    const target = inventory?.target && Date.parse(inventory.target.expiresAt) > now.getTime() ? inventory.target : undefined;
    return { inventory, last, stale, overdue, target, current, policyUnavailable: policy?.unavailable };
  }

  return {
    async storeVerified() { return Boolean(await read?.(clock()).catch(() => undefined)); },
    async status() {
      const { inventory, last, stale, overdue, current, policyUnavailable } = await observe();
      const gaps: Types['Issue'][] = [];
      if (policyUnavailable) gaps.push({ code: 'provider_unavailable', field: 'policy', message: 'The backup policy cannot be read. Check the owner’s policy directory.' });
      if (configured && !inventory) gaps.push({ code: 'integration_unverified', field: 'storageConnectionId', message: 'The owner’s recovery inventory could not be verified. Check the storage mount, installation ID and public key.' });
      if (!last) gaps.push({ code: 'integration_unverified', field: 'restorePoints',
        message: 'No workspace recovery point has been verified. Save and verify a recovery copy from the owner’s recovery runner.' });
      if (stale) gaps.push({ code: 'provider_state_uncertain', field: 'inventory', message: 'The latest inventory check is more than a day old. Verify the owner’s recovery storage again.' });
      if (overdue) gaps.push({ code: 'provider_state_uncertain', field: 'schedule', message: 'The scheduled backup is overdue. Check the owner recovery runner and its latest capture.' });
      if (inventory?.unverifiedCount) gaps.push({ code: 'integration_unverified', field: 'restorePoints',
        message: `${inventory.unverifiedCount} recovery copies could not be verified for this workspace.` });
      if (last) gaps.push({ code: 'unsupported_capability', message: 'Application projects and external storage need their own recovery points.' });
      if (last?.uncoveredCount) gaps.push({ code: 'unsupported_capability', message: `${last.uncoveredCount} additional workspace mounts need their own recovery points.` });
      const body: Types['BackupStatus'] = {
        policy: current?.policy ?? { ...backupStatus, ...(configured ? { storageConnectionId: spokeRecoveryStorage } : {}) },
        coverage: last ? scopes : [], gaps,
        ...(last && inventory ? { lastVerifiedAt: inventory.observedAt, potentialDataLossSince: last.capturedAt } : {}),
      };
      return { status: 200 as const, body,
        etag: policies?.etag(current) ?? '"' + createHash('sha256').update(JSON.stringify(body)).digest('base64url') + '"' };
    },
    async list(cursor: string | undefined, limit: number) {
      const { inventory, stale, target } = await observe();
      const points = (inventory?.points ?? []).map((point) => restorePoint(workspace, point, inventory!.observedAt, stale, target));
      return { status: 200 as const, body: paginateById(points, limit, cursor, ['spoke-recovery', workspace]) };
    },
    async handoff(pointId: string, targetId: string) {
      const { target, inventory } = await observe();
      const point = inventory?.points.find(({ id }) => id === pointId);
      if (!point || target?.pointId !== pointId || target.id !== targetId) return;
      return { point, target, observedAt: inventory!.observedAt };
    },
  };
}

function restorePoint(workspace: string, point: RecoveryInventory['points'][number], observedAt: string, stale: boolean,
  target: RecoveryTarget | undefined): Types['RestorePoint'] {
  return {
    id: point.id, scope: { installationId: workspace }, capturedAt: point.capturedAt, status: 'verified',
    dataScopes: scopes, evidence: [{
      source: 'worker', result: 'verified', freshness: stale ? 'stale' : 'current', observedAt, reference: 'Owner recovery inventory',
    }, ...(target?.pointId === point.id ? [{ source: 'worker', freshness: 'current', result: 'verified', observedAt,
      reference: target.id, link: { rel: 'owner-recovery-runner', label: target.project, href: target.origin },
    } as const] : [])],
  };
}
