import { createHash } from 'node:crypto';
import { marketplacePlatformDescriptorDigest } from '@platfolio/contracts';
import type { SpokeAcquiredRelease } from '../../../../packages/contracts/src/spoke-acquisition.ts';

export function fixtureOciAcquisition(options: { image?: string; platformId?: string; version?: string; port?: number;
  shared?: boolean; staging?: boolean; requireSecret?: boolean; recovery?: boolean | { schema: string; previousSchema: string } } = {}): SpokeAcquiredRelease {
  const name = options.shared ? 'shared-identity' : 'starter-web';
  const title = options.shared ? 'Shared Identity' : 'Starter Web';
  const version = options.version ?? '0.1.0';
  const image = options.image ?? 'ghcr.io/platfolio-fixtures/' + name + ':' + version + '@sha256:' +
    (options.version ? createHash('sha256').update(version).digest('hex') : 'cafe'.repeat(16));
  const queue = 'ghcr.io/platfolio-fixtures/queue:' + version + '@sha256:' + 'c0de'.repeat(16);
  const services = options.shared ? { queue, web: image } : { web: image };
  const entries = Object.entries(services).filter((entry): entry is [string, string] => typeof entry[1] === 'string');
  const compose = `name: ${name}
services:
  web:
    image: ${image}
    expose: ["${options.port ?? 8080}"]
${options.shared ? `    volumes:\n      - { type: volume, source: state, target: /var/lib/service }\n  queue:\n    image: ${queue}\nvolumes:\n  state:\n` : ''}${options.recovery ? `    healthcheck: { test: [CMD, curl, -fsS, "http://localhost:8080/healthz"] }
  app-db:
    image: postgres:17
` : ''}`;
  const recovery = options.recovery && {
    service: 'web', path: '/recoveryz', ...(options.recovery === true ? { schema: 'starter-v1' } : options.recovery),
  };
  const configuration = `platform:
  metadata: { name: ${name}, version: ${version}, title: ${title}, summary: Fixture app, kind: web, mode: ${options.staging ? 'development' : 'hosted'} }
  environments:
    production: { enabled: true }
    staging: ${options.staging ? '{ enabled: true, branch: staging }' : '{ enabled: false }'}
    preview: { enabled: false }
${recovery ? '  dataRecovery: ' + JSON.stringify(recovery) + '\n' : ''}services:
  web:
    hosting: { public: true${options.staging ? ', environments: [production, staging]' : ''} }
${options.recovery ? '  app-db:\n    hosting: { managed: postgres }\n' : ''}`;
  const inventory = options.shared ? 'variables: []' :
    'variables:\n  - { kind: value, name: UI_BRAND, service: web, default: Starter Web }' +
    (options.requireSecret ? '\n  - { kind: secret, name: SESSION_SIGNING_KEY, service: web, environments: [production] }' : '');
  const descriptor = { platformId: options.platformId ?? 'fixture-hosted-' + name, version, installer: 'compose-bundle@1' as const,
    images: entries.map(([, image]) => image), bundle: { compose, inventory, offer: 'free' as const, deployment: { configuration, services } } };
  const releaseId = 'fixture-oci-' + name + '-' + version;
  const descriptorDigest = marketplacePlatformDescriptorDigest(descriptor);
  const acquisition = { id: options.version ? releaseId + '-acquisition' : options.shared ? 'fixture-oci-shared-identity-acquisition' : 'fixture-oci-acquisition',
    teamId: 'fixture-hub-team', acquiredAt: new Date().toISOString(),
    variant: options.shared ? 'shared-service' as const : 'hosted-application' as const, release: { ...descriptor, descriptorDigest } };
  const recipeDigest = 'sha256:' + createHash('sha256').update(JSON.stringify([compose, inventory, configuration, entries])).digest('hex');
  return { acquisition, receipt: { id: acquisition.id, teamId: acquisition.teamId, releaseId, acquiredAt: acquisition.acquiredAt,
    pin: { kind: 'release', releaseId, digest: 'sha256:' + descriptorDigest, recipeDigest,
      images: entries.map(([service, image]) => ({ service, digest: image.split('@')[1]! })) } } };
}
