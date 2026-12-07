import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import { spokeRecoveryStatus } from '@platfolio/workspaces/recovery-status';
import { spokeRecoveryPolicies } from '@platfolio/workspaces/recovery-policy';
import type { SpokeRecoveryPolicyEntry } from '../../../packages/contracts/src/spoke-recovery-policy.ts';
import { bindProtectedOperation, type OperatorInput } from './protected-operation.ts';

export function bindSpokeRecovery(contract: ProductContract, context: KernelContext, workspace: string,
  owner: { issuer: string; subject: string; teamId: string }, env: NodeJS.ProcessEnv, siteOrigin: string) {
  const directory = env.PLATFOLIO_RECOVERY_POLICY_DIR;
  const policies = directory ? spokeRecoveryPolicies(directory, workspace) : undefined;
  const recovery = spokeRecoveryStatus(workspace, env.PLATFOLIO_RECOVERY_INVENTORY_PATH, env.PLATFOLIO_RECOVERY_INVENTORY_PUBLIC_KEY,
    undefined, policies);
  async function localOwner({ operator }: OperatorInput) {
    if (operator.claims.issuer !== owner.issuer || operator.claims.subject !== owner.subject) return false;
    const member = await context.store.getTeamMember(owner.teamId, operator.person.id);
    return member.ok && member.value.role === 'owner';
  }
  function operation(row: SpokeRecoveryPolicyEntry) {
    const location = new URL('/dashboard/operations/' + row.id, siteOrigin).href;
    const body: components['schemas']['Operation'] = { id: row.id, scope: { installationId: workspace }, action: 'set_backup_policy',
      createdAt: row.savedAt, state: 'succeeded', blockers: [], evidence: [{ source: 'platfolio', freshness: 'current',
        result: 'verified', observedAt: row.savedAt, reference: 'Saved workspace backup policy' }], link: { rel: 'operation', href: location } };
    return { body, location };
  }
  return {
    routes: [
      bindProtectedOperation(contract, context, 'getSpokeBackupStatus', async (input) =>
        await localOwner(input) ? recovery.status() : { status: 404 }),
      bindProtectedOperation(contract, context, 'listSpokeRestorePoints', async (input) =>
        await localOwner(input) ? recovery.list(input.query.cursor as string | undefined, Number(input.query.limit ?? 30)) : { status: 404 }),
      bindProtectedOperation(contract, context, 'setSpokeBackupPolicy', async (input) => {
        if (!await localOwner(input)) return { status: 404 };
        if (!policies) return { status: 422, reason: 'Connect an owner recovery runner before changing the schedule.' };
        const saved = await policies.save(input.operator.person.id, input.body as components['schemas']['BackupPolicy'],
          input.headers.get('Idempotency-Key')!, input.headers.get('If-Match')!, recovery.storeVerified);
        return 'row' in saved ? { status: 202, ...operation(saved.row) } : saved;
      }),
    ],
    async readOperation(personId: string, id: string) {
      const row = await policies?.read(id).catch(() => undefined);
      if (row?.actorId !== personId || !(await context.store.getTeamMember(owner.teamId, personId)).ok) return;
      return { status: 202 as const, ...operation(row) };
    },
  };
}
