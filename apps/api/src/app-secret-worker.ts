import type { customerLaunch } from '@platfolio/control-plane';
import type { AppSecretWorker } from '@platfolio/deployments/configuration';
import { AppSecretPresenceSchema } from '../../../packages/contracts/src/customer-hosting-commands.ts';

export function appSecretWorker(worker: ReturnType<typeof customerLaunch>): AppSecretWorker {
  return {
    async read(input) {
      if (input.target.teamId !== worker.teamId) return;
      const response = await worker.call('planHash' in input ? 'hosting-secret-presence' : 'hosting-draft-secret-presence', input);
      return response.ok ? AppSecretPresenceSchema.safeParse(response.body).data : undefined;
    },
    async place(input) {
      if (input.target.teamId !== worker.teamId) return 'unplaced';
      const response = await worker.call('planHash' in input ? 'hosting-secret-place' : 'hosting-draft-secret-save', input);
      if (!response.ok) return response.status === 422 ? 'invalid' : response.status === 404 ? 'unplaced' : 'unverified';
      const result = AppSecretPresenceSchema.safeParse(response.body).data;
      return result?.length === 1 && result[0]?.name === input.secret.name && result[0].status === 'set' ? 'set' : 'unverified';
    },
  };
}
