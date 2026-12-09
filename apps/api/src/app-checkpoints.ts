import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { appCheckpoints } from '@platfolio/deployments/checkpoints';
import type { KernelContext } from '@platfolio/kernel';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import type { Groups } from './public-operations.ts';
import type { AppCheckpointAddress } from '../../../packages/contracts/src/app-checkpoint-journal.ts';

export function bindAppCheckpoints(contract: ProductContract, context: KernelContext, checkpoints: ReturnType<typeof appCheckpoints>) {
  function scope({ path }: Groups): AppCheckpointAddress | undefined {
    const environment = path.environment;
    if (environment === 'staging' || environment === 'production') {
      return { teamId: String(path.teamId), appId: String(path.appId), environment };
    }
  }
  return {
    readers: [
      bindOperatorReader(contract, context, 'listRestorePoints', async (personId, input) => {
        const target = scope(input);
        if (!target) return { status: 404 };
        return checkpoints.list(personId, target, Number(input.query.limit ?? 30),
          typeof input.query.cursor === 'string' ? input.query.cursor : undefined);
      }),
      bindOperatorReader(contract, context, 'getRestorePoint', async (personId, input) => {
        const target = scope(input);
        return target ? checkpoints.read(personId, target, String(input.path.restorePointId)) : { status: 404 };
      }),
    ],
    request: bindProtectedOperation(contract, context, 'requestCheckpoint', async (input) => {
      const target = scope(input);
      return target ? checkpoints.request(input.operator.person.id, target, input.headers.get('Idempotency-Key')!,
        input.body as components['schemas']['CheckpointRequest']) : { status: 404 };
    }),
  };
}
