import { createHash } from 'node:crypto';
import { marketplacePlatformDescriptorDigest } from '@platfolio/contracts';
import type { SpokeAcquiredRelease } from '../../../../packages/contracts/src/spoke-acquisition.ts';

export function fixtureOciAcquisition(options: { image?: string; platformId?: string; shared?: boolean; staging?: boolean } = {}): SpokeAcquiredRelease {
  const name = options.shared ? 'shared-identity' : 'starter-web';
  const title = options.shared ? 'Shared Identity' : 'Starter Web';
  const image = options.image ?? 'ghcr.io/platfolio-fixtures/' + name + ':0.1.0@sha256:' + 'cafe'.repeat(16);
  const digest = image.split('@')[1]!;
  const compose = `name: ${name}
services:
  web:
    image: ${image}
    expose: ["8080"]
`;
  const configuration = `platform:
  metadata: { name: ${name}, version: 0.1.0, title: ${title}, summary: Fixture app, kind: web, mode: ${options.staging ? 'development' : 'hosted'} }
  environments:
    production: { enabled: true }
    staging: ${options.staging ? '{ enabled: true, branch: staging }' : '{ enabled: false }'}
    preview: { enabled: false }
services:
  web:
    hosting: { public: ${!options.shared}${options.staging ? ', environments: [production, staging]' : ''} }
`;
  const inventory = 'variables: []';
  const descriptor = { platformId: options.platformId ?? 'fixture-hosted-' + name, version: '0.1.0', installer: 'compose-bundle@1' as const,
    images: [image], bundle: { compose, inventory, offer: 'free' as const, deployment: { configuration, services: { web: image } } } };
  const releaseId = 'fixture-oci-' + name + '-0.1.0';
  const descriptorDigest = marketplacePlatformDescriptorDigest(descriptor);
  const acquisition = { id: options.shared ? 'fixture-oci-shared-identity-acquisition' : 'fixture-oci-acquisition',
    teamId: 'fixture-hub-team', acquiredAt: new Date().toISOString(),
    variant: options.shared ? 'shared-service' as const : 'hosted-application' as const, release: { ...descriptor, descriptorDigest } };
  const recipeDigest = 'sha256:' + createHash('sha256').update(JSON.stringify([compose, inventory, configuration, [['web', image]]])).digest('hex');
  return { acquisition, receipt: { id: acquisition.id, teamId: acquisition.teamId, releaseId, acquiredAt: acquisition.acquiredAt,
    pin: { kind: 'release', releaseId, digest: 'sha256:' + descriptorDigest, recipeDigest, images: [{ service: 'web', digest }] } } };
}
