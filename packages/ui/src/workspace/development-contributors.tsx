import { ageLabel, useClock } from '../components/freshness.ts';
import { useOperation } from '../sdk/use-operation.ts';
import { OperationState } from './operation-state.tsx';

import { DevelopmentContributor } from './development-contributor.tsx';

const params = {};
export function DevelopmentContributors() {
  const { state, reload } = useOperation('listDevelopmentContributors', { params, anonymous: true });
  const clock = useClock();
  return <OperationState status={state.status} pending="Loading contributors…" retry={reload}
    failed="The contributors page is unavailable.">
    {state.status === 'loaded' && <>
      <p className="ui-workspace-meta">{ageLabel(state.freshness, clock().toISOString()).text}</p>
      {state.data.length === 0 ? <p>No teams are listed for this cycle.</p>
        : <ol className="ui-development-contributors">
          {state.data.map((card) => <li key={card.rank} value={card.rank}><DevelopmentContributor card={card} /></li>)}
        </ol>}
    </>}
  </OperationState>;
}
