import {isDeepStrictEqual} from 'node:util';
import {catalog} from '../../../viewer/catalog/index.ts';

// The hosting editor also opens from the image-source task. Only the
// starter form creates Production before redirecting to Staging.
export const starterEditors=[
  'dashboard-teams-fractalsynapse-apps-treedx-environments-staging-configuration-compose-to-release-3508f7de',
  'dashboard-teams-product-engineering-apps-new-configure-compose-cee40263',
];
export function starterArrival(target:string,matches:string[]) {
  return target===starterEditors[1] && isDeepStrictEqual(matches,starterEditors) &&
    catalog.comparisons.some(group=>group.states.some(row=>isDeepStrictEqual(row,starterEditors)));
}

export function starterTrace(trace:string[]) {
  const write='POST createEnvironment 201 name ';
  if(!isDeepStrictEqual(trace.filter(line=>!line.startsWith('GET ')),[write])) return false;
  const index=trace.indexOf(write);
  return ['GET getApp 200  ','GET getAppDeploymentDefinition 200  ','GET getAppComposeSource 200  ']
      .every(key=>trace.slice(0,index).filter(line=>line===key).length===2) &&
    ['GET getHostingMappings 200  ','GET getEnvironment 200  ','GET getConfiguration 200  ',
      'GET getAppDeploymentDefinition 200  ','GET getAppComposeSource 200  ']
      .every(key=>trace.slice(index+1).filter(line=>line===key).length===1);
}
