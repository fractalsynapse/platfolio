import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { teamBackups } from '@platfolio/deployments/backups';
import type { KernelContext } from '@platfolio/kernel';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';

export function bindTeamBackups(contract: ProductContract, context: KernelContext, backups: ReturnType<typeof teamBackups>) {
  return {
    reader: bindOperatorReader(contract, context, 'getBackupStatus', (personId, { path }) =>
      backups.read(personId, String(path.teamId))),
    route: bindProtectedOperation(contract, context, 'setBackupPolicy', ({ operator, path, body, headers }) =>
      backups.request(operator.person.id, String(path.teamId), body as components['schemas']['BackupPolicy'],
        headers.get('Idempotency-Key')!, headers.get('If-Match')!)),
  };
}
