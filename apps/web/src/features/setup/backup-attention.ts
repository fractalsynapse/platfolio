import type { components } from '@platfolio/api-contract/product-types';

export const recoveryHref = '/dashboard/administration/recovery';

const attentionTitles = {
  policy: 'Backup policy unavailable',
  storageConnectionId: 'Workspace backup storage could not be verified',
  schedule: 'Workspace backup overdue',
  inventory: 'Workspace backup verification overdue',
  restorePoints: 'Workspace recovery copies could not be verified',
} as const;

export function backupAttention(status: components['schemas']['BackupStatus'] | undefined) {
  if (!status) return;
  for (const field of Object.keys(attentionTitles) as Array<keyof typeof attentionTitles>) {
    if (field === 'restorePoints' && !status.policy.storageConnectionId) continue;
    const issue = status.gaps.find((gap) => gap.field === field);
    if (!issue) continue;
    const hasRestorePoint = Boolean(status.lastVerifiedAt);
    return {
      issue, hasRestorePoint,
      title: field === 'restorePoints' && !hasRestorePoint ? 'No verified workspace backup' : attentionTitles[field],
    };
  }
}
