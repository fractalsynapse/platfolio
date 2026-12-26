import type { components } from '@platfolio/api-contract/product-types';
import { deploymentLabels } from '@platfolio/ui/regions/app-overview.ts';

type Deployment = components['schemas']['Deployment'];
type HistoryState = components['schemas']['DeploymentHistoryState'];
type Change = components['schemas']['DeploymentHistorySummary']['change'];
const changes: Record<Change, string> = {
  build_source: 'Source build', deploy: 'Deploy', redeploy: 'Pinned redeploy', apply_configuration: 'Apply configuration',
  stage_release: 'Stage release', promote_release: 'Promote release', rollback_images: 'Roll back images',
  restore: 'Restore', stop_keep_data: 'Stop and keep data', resume: 'Resume', remove: 'Remove environment',
};
const reviewLabels = {
  awaiting_approval: { label: 'Awaiting approval', tone: 'attention' },
  approved: { label: 'Ready to apply', tone: 'info' },
  blocked: { label: 'Blocked', tone: 'attention' },
} as const;
export const historyStates: { value: HistoryState; label: string }[] = [
  { value: 'needs_attention', label: 'Needs attention' },
  ...Object.entries(deploymentLabels).map(([value, { label }]) => ({ value: value as Deployment['state'], label })),
];

export function historyState(query: URLSearchParams) {
  return historyStates.find(({ value }) => value === query.get('state'))?.value;
}

export function describeHistoryRow({ review, summary, state, evidence }: Deployment) {
  const build = summary?.change === 'build_source' || evidence.some(({ source }) => source === 'ci');
  const change = summary ? changes[summary.change] : build ? 'Source build' : 'Deployment';
  const actor = summary?.actorName;
  const origin = summary?.origin === 'github_actions' ? 'GitHub Actions' : undefined;
  const at = summary?.updatedAt ?? evidence.find(({ observedAt }) => observedAt)?.observedAt;
  return { change, attribution: [change, actor, origin].filter(Boolean).join(' · '), at, build,
    status: review ? reviewLabels[review.status] : state === 'failed' ? reviewLabels.blocked : deploymentLabels[state],
    action: review ? 'Review plan' : state === 'failed' || state === 'uncertain' ? 'Open blocker' : 'View evidence' };
}

export function withDeploymentReturn(path: string, href?: string) {
  return href ? path + '?' + new URLSearchParams({ from: href }) : path;
}
