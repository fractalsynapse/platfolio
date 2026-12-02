import { useOperation } from '../sdk/use-operation.ts';
import { TeamFeedback } from './team-feedback.tsx';

const params = {};
export function SupportSpokePanel({ teamId }: { teamId: string }) {
  const { state } = useOperation('getSupportProject', { params, anonymous: true });
  if (state.status !== 'loaded' || state.data.role !== 'private') return null;
  return <TeamFeedback teamId={teamId} />;
}
