import { createHash } from 'node:crypto';
import { strToU8, zipSync } from 'fflate';
import type { components } from '@platfolio/api-contract/product-types';
import { appBackupScopes, redactCredentialShaped, type InfraPlan } from '@platfolio/contracts';
import type { AppCheckpointJob } from '../../contracts/src/app-checkpoint-journal.ts';
import type { AppDraft } from '../../contracts/src/app-draft.ts';
import { SpokeAcquiredReleaseSchema, type SpokeAcquiredRelease } from '../../contracts/src/spoke-acquisition.ts';
import { inspectComposeSource, marketplaceBundleManifest, renderProdOverlay } from '@platfolio/manifest';
import { safeConfigurationValue } from './configuration-inputs.ts';

type Pin = components['schemas']['Pin'];
type Domain = components['schemas']['Domain'];
type Recipe = InfraPlan['environments'][number];
export type HandoverSource = { compose: string; details: object; publisherSettings?: string };
export type AppHandoverPackageInput = {
  app: Pick<AppDraft, 'slug' | 'id' | 'teamId'>;
  pin: Pin;
  source: HandoverSource;
  recipe: Recipe;
  deliveryImages?: Readonly<Record<string, string>>;
  projectId: string;
  checkpoint?: AppCheckpointJob;
  domains: readonly Domain[];
  destination: string;
  now: number;
};

const sha256 = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const json = (data: unknown) => JSON.stringify(data, null, 2) + '\n';
const imageTag = /^([A-Za-z0-9][A-Za-z0-9._:/-]*):([A-Za-z0-9_][A-Za-z0-9_.-]*)$/;
const digest = /^sha256:[a-f0-9]{64}$/;
const inputName = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const archiveTime = new Date(1980, 0, 1);
const instructions = `# App handover

1. Verify the archive digest against the approved handover record. Unpack it and verify the files with \`sha256sum --check SHA256SUMS\`.
2. Read hosting.json and inputs.json. Configure the destination's registry, runtime inputs, identity, and services with access granted to you. Obtain secret values through the owner's secure channel. Review externalDependencies and verify the required services and their startup conditions at the destination before starting the pinned app.
3. Restore the selected backups using backup.json. Verify the application data at the recorded cutoff. Review any provider-managed resources before running the app.
4. For a Compose rehearsal, inspect \`docker compose -f compose.yaml -f compose.pinned.yaml config\` before starting the app with \`--no-build\`. Leave the platfolio-outside-handover profile disabled. It contains services outside the reviewed workload, including any separately managed storage. Supply required files, variables, and managed service connections on the destination.
5. Verify the exact images, known data, app sign-in, and health. Leave public traffic and old grants in place until the operator verifies the destination.

dns.json records the source DNS. Obtain fresh DNS records and verification values from the destination before any cutover.
`;

function nonsecretText(value: string) {
  const inspected = value.replace(/:\/\/([^/:@\s]+):(?:\$\{[A-Za-z_]\w*(?::?\?[^}]*)?\}|\$[A-Za-z_]\w*)@/g, '://$1@');
  if (redactCredentialShaped(inspected) !== inspected) throw new Error('Remove credential-shaped material before exporting the app.');
  return value;
}

export function handoverSource(app: AppDraft, pin: Pin, acquisition?: SpokeAcquiredRelease): HandoverSource {
  if (pin.kind === 'source' && app.compose) {
    const { text, digest: composeDigest, repositorySource } = app.compose;
    if (composeDigest !== pin.composeDigest || 'sha256:' + sha256(text) !== composeDigest) {
      throw new Error('The saved Compose file differs from the applied source.');
    }
    return { compose: text, details: { pin, ...(repositorySource ? {
      repository: repositorySource.repository, definitionCommit: repositorySource.commit, path: repositorySource.composePath,
    } : {}) } };
  }
  const release = acquisition?.acquisition.release;
  const variant = acquisition?.acquisition.variant;
  const receipt = acquisition?.receipt;
  if (pin.kind !== 'release' || !release?.bundle || !variant || variant === 'starter-template' ||
      receipt?.releaseId !== pin.releaseId || receipt?.pin.kind !== 'release' || receipt.pin.recipeDigest !== pin.recipeDigest ||
      receipt.pin.digest !== pin.digest) {
    throw new Error('The acquired recipe differs from the applied release.');
  }
  if (!SpokeAcquiredReleaseSchema.safeParse(acquisition).success) {
    throw new Error('The acquired recipe differs from the applied release.');
  }
  const { manifest } = marketplaceBundleManifest(release.bundle, release.images, variant, release.version);
  return { compose: release.bundle.compose, details: { pin, platformId: release.platformId, version: release.version,
    capabilities: manifest.spec.capabilities, identity: manifest.spec.identity },
    ...(release.bundle.deployment ? { publisherSettings: release.bundle.deployment.configuration } : {}) };
}

function backupReferences(input: AppHandoverPackageInput) {
  const expected = appBackupScopes(input.recipe);
  const { checkpoint, now } = input;
  if (!expected.length && !checkpoint) return { required: false, backups: [], cutoff: undefined };
  const result = checkpoint?.result;
  if (!checkpoint || checkpoint.state !== 'succeeded' || checkpoint.teamId !== input.app.teamId ||
      checkpoint.appId !== input.app.id || checkpoint.environment !== input.recipe.name || result?.projectId !== input.projectId ||
      result.volumes.length !== expected.length) throw new Error('Choose a verified backup for the applied environment and its storage.');
  const backups = expected.map((item) => {
    const found = result.volumes.filter(({ scope, mountPath, volumeId }) => scope === item.scope &&
      (!('mountPath' in item) || mountPath === item.mountPath) &&
      (!('existingVolumeId' in item) || volumeId === item.existingVolumeId));
    const [target] = found;
    const backup = target?.backup;
    if (found.length !== 1 || !target || !backup || backup.expiresAt && Date.parse(backup.expiresAt) <= now) {
      throw new Error('Choose a backup that still covers every reviewed mount.');
    }
    return { scope: item.scope, backupId: backup.id, volumeId: target.volumeId, volumeInstanceId: target.volumeInstanceId,
      mountPath: target.mountPath, capturedAt: backup.createdAt, ...(backup.expiresAt ? { expiresAt: backup.expiresAt } : {}) };
  });
  return { required: true, restorePointId: checkpoint.id, environmentId: result.environmentId, backups,
    cutoff: backups.map(({ capturedAt }) => capturedAt).sort()[0], ...(result.data ? { data: result.data } : {}) };
}

/** Package the exact saved input bytes and derive a portable image overlay without credentials. */
export function assembleAppHandover(input: AppHandoverPackageInput) {
  const { app, pin, recipe, source, domains } = input;
  const compose = nonsecretText(source.compose);
  const detected = inspectComposeSource(compose);
  if (Buffer.byteLength(compose, 'utf8') > 1_048_576 || !detected.services.length ||
      detected.issues.some(({ code }) => ['compose-inline-credential', 'compose-yaml', 'compose-service-name'].includes(code))) {
    throw new Error('Review the saved Compose source before exporting.');
  }
  const pins = Object.fromEntries(recipe.services.map((service) => {
    const delivered = input.deliveryImages?.[service.name] ?? (service.image + '@' + service.digest);
    const tagged = delivered.endsWith('@' + service.digest) ? imageTag.exec(delivered.slice(0, delivered.lastIndexOf('@'))) : null;
    if (!tagged || !digest.test(service.digest) || !detected.services.some(({ name }) => name === service.name) ||
        !pin.images?.some(({ service: name, digest: value }) => name === service.name && value === service.digest)) {
      throw new Error('The Compose model must include every verified workload image.');
    }
    return [service.name, { image: tagged[1]!, tag: tagged[2]!, digest: service.digest }];
  }));
  const inputs = recipe.services.map(({ name: service, secrets, references }) => ({
    service, secrets: secrets.map(({ name }) => name), managed: (references ?? []).map(({ variable, database, output }) =>
      ({ variable, service: database, ...(output ? { output } : {}) })),
  }));
  const secretNames = [...new Set(inputs.flatMap(({ secrets, managed }) => [...secrets, ...managed.map(({ variable }) => variable)]))].sort();
  if (secretNames.some((name) => !inputName.test(name))) throw new Error('Review the declared environment input names.');
  const backups = backupReferences(input);
  const excludedServices = detected.services.filter(({ name }) => !Object.hasOwn(pins, name)).map(({ name }) => name);
  const externalDependencies = detected.dependencies.filter(({ service, dependency }) =>
    Object.hasOwn(pins, service) && excludedServices.includes(dependency));
  const files = {
    'README.md': instructions,
    'compose.yaml': compose,
    'compose.pinned.yaml': renderProdOverlay(compose, pins, { includeOnlyPinned: true }),
    'hosting.json': json({ environment: recipe.name, destination: input.destination, provider: 'railway',
      managedDatabases: recipe.databases, excludedServices, externalDependencies,
      volumes: (recipe.volumes ?? []).map(({ name, service, mountPath }) => ({ name, service, mountPath })),
      services: recipe.services.map(({ name, command, env, port, healthPath, limits, replicas }) => ({ name, command, port, healthPath, limits, replicas,
        values: env.flatMap(({ name: key, literal }) => literal !== undefined && !secretNames.includes(key) && safeConfigurationValue(key, literal)
          ? [{ name: key, value: literal }] : []),
      })) }),
    'inputs.json': json(inputs),
    'release.json': json({ ...source.details, delivery: Object.fromEntries(Object.entries(pins).map(([service, { image, tag, digest }]) =>
      [service, image + ':' + tag + '@' + digest])) }),
    'backup.json': json({ ...backups, sourceProjectId: input.projectId }),
    'dns.json': json(domains.map(({ hostname, service, dns, https, endpoint, records }) => ({ hostname, service, dns, https, endpoint, records }))),
    '.env.example': secretNames.map((name) => name + '=').join('\n') + (secretNames.length ? '\n' : ''),
    ...(source.publisherSettings ? { 'publisher-hosting.yaml': source.publisherSettings } : {}),
  };
  const contents = Object.entries(files).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  for (const [, text] of contents) nonsecretText(text);
  const checksums = contents.map(([name, text]) => sha256(text) + '  ' + name).join('\n') + '\n';
  const archive = zipSync(Object.fromEntries([...contents, ['SHA256SUMS', checksums]].map(([name, text]) =>
    [name!, strToU8(text!)])), { level: 1, mtime: archiveTime });
  return { archive, digest: 'sha256:' + sha256(archive), filename: app.slug + '-' + recipe.name + '-handover.zip',
    files: contents.map(([name]) => name), cutoff: backups.cutoff };
}
