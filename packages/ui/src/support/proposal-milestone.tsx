import type { ProposalMilestone as Milestone } from '@platfolio/api-contract/generated/types';

export function ProposalMilestone({ milestone }: { milestone: Milestone }) {
  if (milestone.state === 'in-progress') return <p>Implementation started.</p>;
  const release = milestone.release;
  if (!release) return null;
  return <p>{release.kind === 'rehearsal' ? 'Staging rehearsal delivered in ' : 'Delivered in '}{release.version}.{' '}
    <a href={release.notesUrl} target="_blank" rel="noopener noreferrer">Release notes</a>
  </p>;
}
