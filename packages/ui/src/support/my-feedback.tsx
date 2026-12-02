import { useOperation } from '../sdk/use-operation.ts';
import { ReportList } from './report-list.tsx';

const params = {};
export function MyFeedback({ hubOrigin }: { hubOrigin: string }) {
  const { state, reload } = useOperation('listMySupportReports', { params });
  return <ReportList state={state} reload={reload} hubOrigin={hubOrigin} />;
}
