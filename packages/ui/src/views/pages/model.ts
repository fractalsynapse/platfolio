import type { components } from '@platfolio/api-contract/product-types';

export type Model = components['schemas'];
export type Success<T> = { data: T; error?: never; response: Response };
export type ReadResult<T> = Success<T> | { data?: never; error: Model['Problem']; response: Response };
