import type { ProductContract } from '@platfolio/api-contract/product';
import type { KernelContext } from '@platfolio/kernel';
import { spokeRecoveryStatus } from '@platfolio/workspaces/recovery-status';
import { bindProtectedOperation, type OperatorInput } from './protected-operation.ts';

export function bindSpokeRecovery(contract: ProductContract, context: KernelContext, workspace: string,
  owner: { issuer: string; subject: string; teamId: string }, env: NodeJS.ProcessEnv) {
  const recovery = spokeRecoveryStatus(workspace, env.PLATFOLIO_RECOVERY_INVENTORY_PATH, env.PLATFOLIO_RECOVERY_INVENTORY_PUBLIC_KEY);
  async function localOwner({ operator }: OperatorInput) {
    if (operator.claims.issuer !== owner.issuer || operator.claims.subject !== owner.subject) return false;
    const member = await context.store.getTeamMember(owner.teamId, operator.person.id);
    return member.ok && member.value.role === 'owner';
  }
  return [
    bindProtectedOperation(contract, context, 'getSpokeBackupStatus', async (input) =>
      await localOwner(input) ? recovery.status() : { status: 404 }),
    bindProtectedOperation(contract, context, 'listSpokeRestorePoints', async (input) =>
      await localOwner(input) ? recovery.list(input.query.cursor as string | undefined, Number(input.query.limit ?? 30)) : { status: 404 }),
  ];
}
