import type { paths } from '@platfolio/api-contract/product-types';
import createClient, { type ClientOptions } from 'openapi-fetch';

export function createProductClient(options: Pick<ClientOptions, 'baseUrl' | 'fetch'>) {
  return createClient<paths>(options);
}
