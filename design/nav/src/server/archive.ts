import { adapters } from '../../routes.mjs';
import { catalog, contract } from '../../../viewer/catalog/index.ts';

// Route templates, never a filename or a guessed screenshot path, determine the
// handoff. A mounted adapter's 403 or 404 must remain visible to the reviewer.
function matches(template:string,path:string) {
  const parts = template.split('/');
  const actual = path.split('/');
  return parts.length===actual.length && parts.every((part,i)=>
    part===actual[i] || (/^(?:\{\w+\}|\[\w+\])$/.test(part) && !!actual[i]));
}
const mounted = adapters.map(file=>'/'+file.replace(/\/index$/,''));
const routes = Object.entries(contract.routes).sort(([,a],[,b])=>
  a.path.split('{').length-b.path.split('{').length);
const screens = Object.entries(catalog.screens).filter(([,s])=>s.implementation==='reference');

export function historicalDestination(path:string) {
  if (path==='/' || mounted.some(template=>matches(template,path))) return;
  const page = routes.find(([,r])=>matches(r.path,path))?.[0];
  if (!page) return;
  return screens.find(([,screen])=>screen.page===page)?.[0];
}
