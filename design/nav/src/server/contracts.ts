import type { components } from '@platfolio/api-contract/product-types';
export type Model = components['schemas'];
export { createProductClient } from '@platfolio/ui/sdk';
export { readProductContract } from '@platfolio/api-contract/product';
export { validateRequestBody, validateResponse } from '@platfolio/api-contract';
