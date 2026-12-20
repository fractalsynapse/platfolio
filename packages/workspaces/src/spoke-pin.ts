import type { components } from '@platfolio/api-contract/product-types';

export function recordedSpokePin(id: string | undefined): components['schemas']['SpokePackage']['pin'] | undefined {
  if (!id) return;
  const match = /^spoke-([a-f0-9]{40})-([a-f0-9]{64})$/.exec(id);
  if (!match) return;
  const digest = 'sha256:' + match[2];
  return { kind: 'release', releaseId: id, digest, recipeDigest: digest, sourceCommit: match[1]! };
}

/** Container runtimes that accept only digest references still use the reviewed repository and bytes. */
export function digestOnlySpokePin(pin: components['schemas']['Pin']): components['schemas']['Pin'] {
  if (!pin.images) return pin;
  return { ...pin, images: pin.images.map(image => image.repository
    ? { ...image, repository: image.repository.replace(/:[^/:]+$/, '') }
    : image) };
}
