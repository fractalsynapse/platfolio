import { ownerInventoryReader, publishRecoveryInventory, recoverUnpublishedPoint } from './recovery-inventory.ts';
import { spokeRecoveryPolicies } from './recovery-policy.ts';

interface Schedule {
  workspace: string;
  directory: string;
  policyDirectory: string;
  archiveKey: Buffer;
  signingKey: string;
  output: string;
}

async function planner({ workspace, policyDirectory, signingKey, output }: Omit<Schedule, 'directory' | 'archiveKey'>) {
  const policies = spokeRecoveryPolicies(policyDirectory, workspace);
  const readInventory = await ownerInventoryReader(workspace, output, signingKey);
  return {
    policies,
    async due(now: Date) {
      const current = await policies.current();
      if (!current?.policy.enabled) return;
      const inventory = await readInventory(now).catch(() => undefined);
      const latest = inventory?.points[0];
      if (latest && now.getTime() - Date.parse(latest.capturedAt) < current.policy.cadenceMinutes * 60_000) return;
      return current;
    },
  };
}

export async function recoveryScheduleDue(config: Omit<Schedule, 'directory' | 'archiveKey'>, now = new Date()) {
  const plan = await planner(config);
  return { scheduled: await plan.due(now) ? 'due' as const : 'not_due' as const };
}

export async function runSpokeRecoverySchedule(config: Schedule, capture: () => Promise<{ id: string }>,
  reserve: () => Promise<() => Promise<void>>, clock = () => new Date()) {
  const { workspace, directory, policyDirectory, archiveKey, signingKey, output } = config;
  const { policies, due } = await planner({ workspace, policyDirectory, signingKey, output });
  if (!await due(clock())) return { scheduled: 'not_due' as const };
  const release = await reserve();
  try {
    const now = clock();
    const current = await due(now);
    if (!current) return { scheduled: 'not_due' as const };
    const point = await recoverUnpublishedPoint(directory, workspace, archiveKey, now, current.policy.cadenceMinutes) ?? await capture();
    return { scheduled: 'captured' as const, point: point.id,
      ...await publishRecoveryInventory(directory, workspace, archiveKey, signingKey, output, {
        verifiedPoint: point.id,
        async expiry() {
          const active = await policies.current();
          // Recheck the policy after verifying all copies. Keep the new copy when an owner edits the schedule.
          if (active?.revision === current.revision && active.policy.enabled) return now.getTime() - active.policy.retentionDays * 86_400_000;
        },
      }) };
  } finally { await release(); }
}
