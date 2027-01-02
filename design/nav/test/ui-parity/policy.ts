import { contract } from '../../../viewer/catalog/index.ts';
import type { Issue } from './source.ts';

type Call = {
  operation: string;
  method: string;
  status: number;
  issue?: string;
  fields?: string[];
  query?: string[];
};
// dispatch already validates JSON bodies and response schemas. Keep only the
// contract shape, never credential values, query values or session paths.
export function signatures(calls: Call[]) {
  return calls.map(({ operation, method, status, issue, fields = [], query = [] }) => {
    const definition = contract.operations.get(operation);
    if (issue || !definition || definition.method.toUpperCase() !== method || !Number.isInteger(status))
      throw Error('Invalid fixture operation ' + method + ' ' + operation + ' ' + status);
    return [method, operation, status, [...fields].sort().join(','), [...query].sort().join(',')].join(' ');
  });
}

export function classify({ rule, file, detail, severity }: Issue) {
  if (severity === 'error') return 'violation';
  if (rule === 'route.no-entry') return 'supplemental route';
  if (
    rule === 'ui.initializer' &&
    (file.startsWith('design/fixtures/') || file.startsWith('design/nav/src/'))
  )
    return 'scenario setup';
  if (file.startsWith('packages/ui/src/')) {
    if (rule === 'css.dimension') return 'shared dimension';
    if (rule === 'css.breakpoint') return 'shared breakpoint';
    if (
      rule === 'css.script' &&
      file.endsWith('/regions/dock.ts') &&
      detail === "host.style.setProperty('--site-frame-inline-size', host.clientWidth + 'px')"
    )
      return 'dock measurement';
  }
  return 'unclassified';
}
