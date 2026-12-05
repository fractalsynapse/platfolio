import { createHash } from 'node:crypto';
import { marketplacePlatformDescriptorDigest } from '@platfolio/contracts';
import type { SpokeAcquiredRelease } from '../../../../packages/contracts/src/spoke-acquisition.ts';

export function fixtureOciAcquisition(options: { image?: string; platformId?: string } = {}): SpokeAcquiredRelease {
  const image = options.image ?? 'ghcr.io/platfolio-fixtures/starter-web:0.1.0@sha256:' + 'c'.repeat(64);
  const digest = image.split('@')[1]!;
  const compose = `name: starter-web
services:
  web:
    image: ${image}
    expose: ["8080"]
`;
  const configuration = `platform:
  metadata: { name: starter-web, version: 0.1.0, title: Starter Web, summary: Fixture app, kind: web, mode: hosted }
  environments: { production: { enabled: true }, staging: { enabled: false }, preview: { enabled: false } }
services:
  web:
    hosting: { public: true }
`;
  const inventory = 'variables: []';
  const descriptor = { platformId: options.platformId ?? 'fixture-hosted-starter-web', version: '0.1.0', installer: 'compose-bundle@1' as const,
    images: [image], bundle: { compose, inventory, offer: 'free' as const, deployment: { configuration, services: { web: image } } } };
  const releaseId = 'fixture-oci-starter-web-0.1.0';
  const descriptorDigest = marketplacePlatformDescriptorDigest(descriptor);
  const acquisition = { id: 'fixture-oci-acquisition', teamId: 'fixture-hub-team', acquiredAt: new Date().toISOString(),
    variant: 'hosted-application' as const, release: { ...descriptor, descriptorDigest } };
  const recipeDigest = 'sha256:' + createHash('sha256').update(JSON.stringify([compose, inventory, configuration, [['web', image]]])).digest('hex');
  return { acquisition, receipt: { id: acquisition.id, teamId: acquisition.teamId, releaseId, acquiredAt: acquisition.acquiredAt,
    pin: { kind: 'release', releaseId, digest: 'sha256:' + descriptorDigest, recipeDigest, images: [{ service: 'web', digest }] } } };
}
