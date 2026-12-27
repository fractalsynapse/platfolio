import type { components } from '@platfolio/api-contract/product-types';

type Types = components['schemas'];
type SharedService = Types['ServiceContract'];
export type Choice = { service: SharedService; binding: Types['Binding'] | undefined; terminalRequests: string[] };
export type Requirement = { dependency: Types['AppDependency']; choices: Choice[]; selected: string };

export function serviceChoice(service: SharedService) {
  return JSON.stringify([service.id, service.version]);
}
