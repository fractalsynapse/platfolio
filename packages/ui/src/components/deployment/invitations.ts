import type { components } from '@platfolio/api-contract/product-types';
type Model = components['schemas'];
export interface Invitations {
  page: Model['AppAccessGrantPage'] | undefined;
  invited?: Model['AppAccessGrant'] | undefined;
  recovery: Model['AppRecoveryDelegation'] | undefined;
  recoveryEditing: boolean;
  recoveryError: string | undefined;
  unavailable: boolean;
  form: { address: string; role: string; key: string; error: string | undefined };
  path: { teamId: string; appId: string; environment: string };
  showForm: boolean;
  reviewError: string | undefined;
}
