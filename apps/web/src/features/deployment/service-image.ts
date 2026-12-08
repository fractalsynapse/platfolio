import type { components } from '@platfolio/api-contract/product-types';

export function verifiedServiceImage({ source, result, reference, link }: components['schemas']['Observation']) {
  if (source !== 'provider' || result !== 'verified' || link) return;
  // A deployment records verified images as the service name followed by its digest.
  const match = reference?.match(/^(.+) · (sha256:[a-f0-9]{64})$/);
  if (match) return { name: match[1]!, digest: match[2]! };
}
