import { createHash, randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import { setupExecutionScope, type SetupAction, type SetupOperation } from '../../../packages/contracts/src/setup-operation.ts';

const reports = {
  verify_mail: { reference: 'Installation mail relay', failure: 'The relay did not send the verification email. Check the SMTP settings and try again.',
    uncertain: 'Check the active relay before entering its password again.' },
  initialize_vault: { reference: 'Vault initialization', failure: 'The vault could not prepare the recovery file. If initialization already started, retry with the same owner key.',
    uncertain: 'Check secret storage. Use the original owner key to resume preparation.' },
  unlock_vault: { reference: 'Vault worker access', failure: 'The vault could not verify worker access. Check the recovery file and owner key.',
    uncertain: 'Check secret storage before submitting the recovery file again.' },
  migrate_vault_seal: { reference: 'Vault seal migration', failure: 'The vault could not verify the new seal. Check the recovery file and the seal configuration.',
    uncertain: 'Check the seal status before trying the migration again.' },
  enroll_marketplace: { reference: 'Hub marketplace connection', failure: 'The hub did not authorize this workspace. Check the original hub team and retry from setup.',
    uncertain: 'Platfolio could not verify the marketplace. Retry from setup or connect later.' },
  provision_registry: { reference: 'Spoke registry endpoint', failure: 'The included registry could not be reached from the spoke worker.',
    uncertain: 'Check the registry connection and retry from your workspace.' },
  attach_registry: { reference: 'Exact OCI image at the upstream registry',
    failure: 'The workspace could not verify that image or save the connection. Check the registry, scoped credential, exact digest, and Vault.',
    uncertain: 'Check the registry connection before submitting a new credential.' },
  enable_hub_sign_in: { reference: 'Dedicated hub sign-in client',
    failure: 'The hub did not confirm this workspace’s client. Local sign-in is available. Check the hub connection and retry.',
    uncertain: 'Open Sign-in to check registration before retrying. Local sign-in is available.' },
  disable_hub_sign_in: { reference: 'Workspace hub sign-in',
    failure: 'The workspace could not confirm the change. Open Sign-in and check the current setting.',
    uncertain: 'Open Sign-in to check whether the workspace stopped accepting hub sign-in.' },
};
export const setupDigest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function setupOperations({ store }: KernelContext, installationId: string, siteOrigin: string, teamId?: string) {
  function present(row: SetupOperation) {
    const state = row.state === 'applying' && Date.parse(row.expiresAt) <= Date.now() ? 'uncertain' : row.state;
    const href = new URL('/dashboard/operations/' + encodeURIComponent(row.id), siteOrigin).href;
    const report = reports[row.action];
    const scope = { installationId, ...(setupExecutionScope(row.action) === 'registry' && teamId ? { teamId } : {}) };
    const body: components['schemas']['Operation'] = { id: row.id, scope, action: row.action,
      state, createdAt: row.createdAt, ...(row.finishedAt ? { updatedAt: row.finishedAt } : {}),
      evidence: [{ source: 'provider', freshness: 'current', observedAt: row.finishedAt ?? row.createdAt,
        result: state === 'succeeded' ? 'verified' : state === 'failed' ? 'failed' : state === 'uncertain' ? 'unknown' : 'pending',
        reference: report.reference }],
      blockers: state === 'failed' || state === 'uncertain' ? [{ code: 'temporarily_unavailable',
        message: state === 'failed' ? report.failure : report.uncertain }] : [],
      link: { rel: 'operation', href },
    };
    return { status: 202, body, location: href } as const;
  }
  return {
    async submit(actorId: string, action: SetupAction, key: string, intent: unknown, execute: () => Promise<'succeeded' | 'failed' | 'uncertain'>) {
      const now = Date.now();
      const lease = action === 'verify_mail' ? 45_000 : 180_000;
      const reserved = await store.reserveSetupOperation({ id: randomUUID(), actorId, action,
        requestKey: setupDigest(key), inputDigest: setupDigest(intent), createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + lease).toISOString() });
      if (!reserved) return { status: 409, reason: 'Another setup change is in progress or this request key was already used' } as const;
      if (reserved.created) {
        void execute().catch(() => 'uncertain' as const).then((state) =>
          store.finishSetupOperation(reserved.operation.id, state, new Date().toISOString())).catch(() => undefined);
      }
      return present(reserved.operation);
    },
    async read(actorId: string, id: string) {
      const row = await store.readSetupOperation(id, actorId);
      return row ? present(row) : undefined;
    },
  };
}
