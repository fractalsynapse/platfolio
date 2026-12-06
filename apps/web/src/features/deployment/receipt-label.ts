import type { components } from '@platfolio/api-contract/product-types';

export function receiptLabel({ platformTitle, version, pin }: components['schemas']['Receipt']) {
  const name = platformTitle ?? (pin.kind === 'source' ? 'Source starter' : 'Acquired release');
  return version ? `${name} ${version}` : name;
}
