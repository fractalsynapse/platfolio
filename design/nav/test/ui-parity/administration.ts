import {readFileSync} from 'node:fs';
import {catalog} from '../../../viewer/catalog/index.ts';
import { isDeepStrictEqual } from 'node:util';
import type { Difference } from './inspect.ts';

// The account menu returns to the base Administration route from ?view=mail.
// Pin the entire result and the exact change from the independently approved
// source. The link is closed, so the active style does not affect page pixels.
export const mailReturns:Record<string,string>= JSON.parse(readFileSync('design/verification/returns.json','utf8')).mail;
export function activeAdministration(changes:Difference[]) {
  const path='@header/div:1/div:2/details:1/div:1/div:2/a:1';
  const normal='rgb(24, 36, 58)',active='rgb(27, 74, 145)';
  return isDeepStrictEqual(changes,[
    ['controls','href=/dashboard/administration','aria-current=page href=/dashboard/administration'],
    ['css.color',normal,active],
    ['css.background-color','rgba(0, 0, 0, 0)','rgb(230, 238, 252)'],
    ['css.border','0px none '+normal,'0px none '+active],
    ['css.outline','3px none '+normal,'3px none '+active],
  ].map(([field,web,design])=>({path,field,web,design})));
}

export function latestPoint(id:string,matches:string[],saved=false) {
  const pair=['dashboard-administration-recovery-offline-point-1030-6ecde764',
    'dashboard-administration-recovery-point-1030-34ff0c1a'];
  return id===pair[saved?1:0] && isDeepStrictEqual(matches,pair) &&
    catalog.comparisons.some(group=>group.states.some(state=>isDeepStrictEqual(state,pair)));
}
