import { createHash, randomUUID } from 'node:crypto';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import { spokeRecoveryStatus } from '@platfolio/workspaces/recovery-status';
import { spokeRecoveryPolicies } from '@platfolio/workspaces/recovery-policy';
import type { SpokeRecoveryPolicyEntry } from '../../../packages/contracts/src/spoke-recovery-policy.ts';
import { bindProtectedOperation, type OperatorInput } from './protected-operation.ts';
import type { Operator } from './operator.ts';

type RestorePlan = components['schemas']['SpokeRestorePlan'];
type Plan = components['schemas']['Plan'];
export type SpokeRestoreReview = { kind: 'spoke-restore'; plan: Plan; input: RestorePlan; targetDigest: string };
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function bindSpokeRecovery(contract: ProductContract, context: KernelContext, workspace: string,
  owner: { issuer: string; subject: string; teamId: string }, env: NodeJS.ProcessEnv, siteOrigin: string) {
  const directory = env.PLATFOLIO_RECOVERY_POLICY_DIR;
  const policies = directory ? spokeRecoveryPolicies(directory, workspace) : undefined;
  const recovery = spokeRecoveryStatus(workspace, env.PLATFOLIO_RECOVERY_INVENTORY_PATH, env.PLATFOLIO_RECOVERY_INVENTORY_PUBLIC_KEY,
    undefined, policies);
  async function isOwner(operator: Operator) {
    if (operator.claims.clientId !== 'platfolio-web' || operator.claims.issuer !== owner.issuer || operator.claims.subject !== owner.subject) return false;
    const member = await context.store.getTeamMember(owner.teamId, operator.person.id);
    return member.ok && member.value.role === 'owner';
  }
  const localOwner = ({ operator }: OperatorInput) => isOwner(operator);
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
      bindProtectedOperation(contract, context, 'planSpokeRestore', async (input) => {
        if (!await localOwner(input)) return { status: 404 };
        const intent = input.body as RestorePlan;
        const viewed = await recovery.handoff(intent.restorePointId, intent.recoveryTargetId);
        if (!viewed) return { status: 422, reason: 'Start the owner recovery runner and publish a fresh preflight for this point.' };
        const { point, target, observedAt } = viewed;
        const actorId = input.operator.person.id;
        const id = randomUUID();
        const link = new URL('/dashboard/administration/recovery', siteOrigin);
        link.searchParams.set('review', id);
        const intentDigest = digest([workspace, point, target]);
        const plan: Plan = { id, digest: 'sha256:' + digest([id, actorId, intentDigest]),
          action: 'restore_private_workspace', approval: 'human', expiresAt: target.expiresAt, scope: { installationId: workspace },
          restorePointId: point.id, blockers: [], evidence: [
            { source: 'worker', freshness: 'current', result: 'verified', reference: point.id, observedAt: point.capturedAt },
            { source: 'worker', freshness: 'current', result: 'verified', reference: target.digest, observedAt,
              link: { rel: 'owner-recovery-runner', href: target.origin, label: target.project } },
          ],
          changes: ['Restore to the verified fresh Compose project with the archived images.',
            'Supply the original Vault seal material at startup. Restore separate app projects and external data independently.',
            'Verify sign-in, Vault and retained images before changing traffic.',
            ...(point.uncoveredCount ? [`${point.uncoveredCount} additional workspace mounts need separate recovery.`] : [])],
          review: { rel: 'review', href: link.href } };
        const document: SpokeRestoreReview = { kind: 'spoke-restore', plan, input: intent, targetDigest: intentDigest };
        const saved = await context.store.reserveWorkspaceReview({ id, actorId, teamId: owner.teamId,
          requestKey: digest(input.headers.get('Idempotency-Key')), intentDigest, digest: plan.digest, expiresAt: plan.expiresAt, document });
        if (!saved) return { status: 409, reason: 'This request key already refers to another recovery review.' };
        const reviewed = (saved.document as SpokeRestoreReview).plan;
        return { status: 201, body: reviewed, location: reviewed.review!.href };
      }),
      bindProtectedOperation(contract, context, 'setSpokeBackupPolicy', async (input) => {
        if (!await localOwner(input)) return { status: 404 };
        if (!policies) return { status: 422, reason: 'Connect an owner recovery runner before changing the schedule.' };
        const saved = await policies.save(input.operator.person.id, input.body as components['schemas']['BackupPolicy'],
          input.headers.get('Idempotency-Key')!, input.headers.get('If-Match')!, recovery.storeVerified);
        return 'row' in saved ? { status: 202, ...operation(saved.row) } : saved;
      }),
    ],
    async readPlan(operator: Operator | undefined, review: SpokeRestoreReview) {
      if (!operator || !await isOwner(operator) || review.plan.scope.installationId !== workspace) return { status: 404 } as const;
      const viewed = await recovery.handoff(review.input.restorePointId, review.input.recoveryTargetId);
      if (!viewed || digest([workspace, viewed.point, viewed.target]) !== review.targetDigest) {
        return { status: 409, reason: 'The recovery runner preflight changed or expired. Start the runner again and reopen the point.' } as const;
      }
      return { status: 200, body: review.plan } as const;
    },
    async readOperation(personId: string, id: string) {
      const row = await policies?.read(id).catch(() => undefined);
      if (row?.actorId !== personId || !(await context.store.getTeamMember(owner.teamId, personId)).ok) return;
      return { status: 202 as const, ...operation(row) };
    },
  };
}
