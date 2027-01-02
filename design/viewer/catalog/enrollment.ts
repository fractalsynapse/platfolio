import {enrollmentScenarios} from '../../fixtures/scenarios/enrollment.ts';

export type Phase=typeof enrollmentScenarios[keyof typeof enrollmentScenarios]['phase'];
export const operator='/dashboard/teams/product-engineering/apps/workbench/environments/staging';
export const journeys=[
  ['invitation','Create invited account','open','create'],
  ['invitation','Sign in with an existing account','open','login'],
  ['entry','Sign in','open','login'],
  ['registration','Sign in','open','login'],
  ['registration','Create Workbench account','open','register'],
  ['register','Create an account','submit','email','register'],
  ['create','Create an account','submit','verify','register'],
  ['verify','Verify email','submit','accept','verify'],
  ['email','Verify email','submit','projects','verify'],
  ['login','Sign in','submit','accept','login'],
  ['accept','Accept invitation and open Workbench','submit','projects','accept'],
  ['projects','Sign out','submit','entry','sign-out'],
  ['denied','Back to Workbench','recovery','entry'],
] as const;
export function enrollmentStep(source:Phase,label:string) {
  const step=journeys.find(row=>row[0]===source && row[1]===label);
  if(!step) throw Error('Unknown Workbench enrollment step');
  return step;
}
