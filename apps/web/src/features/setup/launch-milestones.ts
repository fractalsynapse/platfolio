import type { components } from '@platfolio/api-contract/product-types';
import type { ProgressMilestone } from '@platfolio/ui/regions/progress-milestones.ts';

type Operation = components['schemas']['Operation'];

export function launchMilestones(operation: Operation, workspace: string, railway: string, installer: string, working: boolean) {
  const ready = operation.state === 'succeeded';
  const verified = (reference: string) => operation.evidence.some((event) => event.reference === reference && event.result === 'verified');
  const project = ready || verified('Verify the hosting project');
  const accepted = ready || verified('Deploy production services');
  const last = operation.evidence.at(-1);
  const reconciling = project && (operation.state === 'uncertain' ||
    (working && last?.reference === 'Check the earlier deployment of production' && last.result === 'pending'));
  const current = project ? accepted && !reconciling ? 3 : 2 : 1;
  const rows: ProgressMilestone[] = [
    { title: 'Approved launch', description: workspace + ' · ' + installer, status: 'Verified', tone: 'success' },
    { title: 'Railway project created', description: railway + ' / ' + workspace,
      status: project ? 'Verified' : 'Waiting', tone: project ? 'success' : 'neutral' },
    { title: 'Deploy workspace services', description: reconciling ? 'Railway has an earlier submission for this workspace.'
        : accepted ? 'Railway accepted deployment in the reviewed project.' : 'Platfolio deploys the services in the reviewed project.',
      status: ready ? 'Verified' : accepted ? 'Submitted' : 'Waiting', tone: ready ? 'success' : 'neutral' },
    { title: 'Verify HTTPS and owner sign-in', description: 'Site, API, and identity endpoint checks',
      status: ready ? 'Verified' : 'Waiting', tone: ready ? 'success' : 'neutral' },
  ];
  if (!ready) {
    rows[current] = { ...rows[current]!, active: true,
      status: !working ? 'Needs attention' : reconciling ? 'Checking prior submission' : current === 3 ? 'Verifying' : 'Applying',
      tone: reconciling || !working ? 'attention' : 'neutral' };
  }
  return { rows, ready, reconciling };
}
