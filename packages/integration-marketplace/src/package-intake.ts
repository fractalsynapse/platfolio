import { createHash } from 'node:crypto';
import { isBuiltin } from 'node:module';
import { gunzipSync } from 'node:zlib';
import { init, parse } from 'es-module-lexer';
import { entries } from 'tar';
import { z } from 'zod';
import { satisfiesRange } from '../../contracts/src/infra.ts';
import {
  integrationPackageName, integrationVersion, runtimeIntegrationManifest,
  type RuntimeIntegrationManifest, type IntegrationPackageArtifact, type IntegrationPackageEvidence,
} from '../../contracts/src/runtime-integration.ts';
import { runtimeIntegrationSdkVersion } from '../../plugin-sdk/src/runtime-integration.ts';

const npmOrigin = 'https://registry.npmjs.org';
const tarballLimit = 16 * 1024 * 1024;
const archiveLimit = 32 * 1024 * 1024;
const metadataLimit = 128 * 1024;
const entryLimit = 8 * 1024 * 1024;
const decoder = new TextDecoder('utf-8', { fatal: true });
const packageIdentity = z.strictObject({ name: integrationPackageName, version: integrationVersion });
const registryVersion = z.object({
  name: integrationPackageName,
  version: integrationVersion,
  dist: z.object({ tarball: z.string().max(2048), integrity: z.string().regex(/^sha512-[A-Za-z0-9+/]{86}==$/) }),
});
const repositoryMetadata = z.object({
  repository: z.object({ url: z.string().max(2048), directory: z.string().max(256).optional() }).optional(),
});

export type IntegrationPackageIdentity = z.infer<typeof packageIdentity>;

export type { IntegrationPackageArtifact, IntegrationPackageEvidence } from '../../contracts/src/runtime-integration.ts';

export function integrationTarballIntegrity(bytes: Uint8Array): string {
  return 'sha512-' + createHash('sha512').update(bytes).digest('base64');
}

function digest(bytes: Uint8Array): string {
  return 'sha256:' + createHash('sha256').update(bytes).digest('hex');
}

export class IntegrationPackageInvalid extends Error {
  override name = 'IntegrationPackageInvalid';
}

export class IntegrationPackageUnavailable extends Error {
  override name = 'IntegrationPackageUnavailable';
}

async function boundedBody(response: Response, limit: number) {
  if (!response.body) throw new Error('npm returned an empty response');
  const reader = response.body.getReader();
  let complete = false;
  try {
    const length = Number(response.headers.get('content-length'));
    if (length > limit) throw new Error('npm response exceeds the size limit');
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        complete = true;
        return Buffer.concat(chunks, size);
      }
      size += value.byteLength;
      if (size > limit) throw new Error('npm response exceeds the size limit');
      chunks.push(value);
    }
  } finally {
    if (!complete) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

interface RegistryOptions {
  /** A registry read grant resolved by the caller within the owning installation. */
  token?: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

function registryRequest(options: RegistryOptions) {
  const timeout = AbortSignal.timeout(15_000);
  const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
  return async (url: URL, limit: number) => {
    if (url.origin !== npmOrigin || url.username || url.password || url.search || url.hash) {
      throw new Error('npm artifact URL must use the public registry origin');
    }
    const request = options.fetch ?? fetch;
    const response = await request(url, {
      redirect: 'error', signal,
      headers: options.token ? { authorization: 'Bearer ' + options.token } : {},
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      if (response.status === 404) throw new IntegrationPackageUnavailable('This exact npm release is unavailable');
      throw new Error('npm registry returned HTTP ' + String(response.status));
    }
    return boundedBody(response, limit);
  };
}

async function checkBundle(bytes: Uint8Array) {
  if (!bytes.byteLength) throw new Error('Integration entry is empty');
  await init;
  const [imports, exports] = parse(decoder.decode(bytes));
  if (!exports.some(({ n }) => n === 'default')) throw new Error('Integration entry requires a default factory export');
  for (const entry of imports) {
    if (entry.d === -2) continue; // import.meta
    if (!entry.n || !isBuiltin(entry.n)) throw new Error('Integration entry must be standalone ESM');
  }
}

/** Validate bytes without installing the package, extracting files to disk, or evaluating JavaScript. */
export async function inspectIntegrationTarball(
  selected: IntegrationPackageIdentity, input: Uint8Array, integrity: string,
): Promise<IntegrationPackageArtifact> {
  const identity = packageIdentity.parse(selected);
  if (input.byteLength > tarballLimit) throw new Error('Integration tarball exceeds the size limit');
  // Take ownership of the validated bytes. Callers may reuse or mutate their input after this call.
  const tarball = Buffer.from(input);
  if (integrationTarballIntegrity(tarball) !== integrity) throw new Error('Integration tarball integrity mismatch');
  const archive = gunzipSync(tarball, { maxOutputLength: archiveLimit });
  const paths = new Set<string>();
  const modules = new Map<string, Uint8Array>();
  let manifest: RuntimeIntegrationManifest | undefined;
  let repository: IntegrationPackageEvidence['repository'];
  for await (const entry of entries(archive, { strict: true, maxMetaEntrySize: metadataLimit })) {
    const path = entry.path.replace(/\/$/, '');
    const parts = path.split('/');
    if (paths.size >= 1024) throw new Error('Integration archive has too many entries');
    if (parts[0] !== 'package' || parts.some(part => !/^[A-Za-z0-9_.@ -]+$/.test(part) || part === '.' || part === '..') ||
        paths.has(path) || entry.linkpath || !['File', 'Directory'].includes(entry.type)) {
      throw new Error('Integration archive contains an unsafe or duplicate entry');
    }
    paths.add(path);
    if (entry.type === 'Directory') continue;
    if (path === 'package/package.json') {
      if (entry.size > metadataLimit) throw new Error('Integration manifest exceeds the size limit');
      const metadata: unknown = JSON.parse(decoder.decode(await entry.bytes()));
      manifest = runtimeIntegrationManifest.parse(metadata);
      repository = repositoryMetadata.safeParse(metadata).data?.repository;
    } else if (path.endsWith('.mjs')) {
      if (entry.size > entryLimit) throw new Error('Integration module exceeds the size limit');
      modules.set(path, await entry.bytes());
    }
  }
  if (!manifest || manifest.name !== identity.name || manifest.version !== identity.version) {
    throw new Error('Integration manifest does not match the selected npm release');
  }
  if (!satisfiesRange(runtimeIntegrationSdkVersion, manifest.platfolioIntegration.sdk)) {
    throw new Error('Integration SDK range is incompatible with this installation');
  }
  const bundle = modules.get('package/' + manifest.platfolioIntegration.entry.slice(2));
  if (!bundle) throw new Error('Integration entry is missing from the archive');
  await checkBundle(bundle);
  return {
    evidence: { manifest, integrity, tarballDigest: digest(tarball), bundleDigest: digest(bundle), ...(repository ? { repository } : {}) },
    tarball, bundle,
  };
}

export async function fetchIntegrationPackage(
  selected: IntegrationPackageIdentity, options: RegistryOptions = {},
): Promise<IntegrationPackageArtifact> {
  const identity = packageIdentity.parse(selected);
  const read = registryRequest(options);
  const manifestUrl = new URL(encodeURIComponent(identity.name) + '/' + encodeURIComponent(identity.version), npmOrigin);
  const version = registryVersion.parse(JSON.parse(decoder.decode(await read(manifestUrl, metadataLimit))));
  if (version.name !== identity.name || version.version !== identity.version) {
    throw new Error('The npm response does not match the selected release');
  }
  const tarballUrl = new URL(version.dist.tarball);
  const fileName = identity.name.split('/').at(-1);
  const expected = '/' + identity.name + '/-/' + fileName + '-' + identity.version + '.tgz';
  if (decodeURIComponent(tarballUrl.pathname) !== expected) throw new Error('npm artifact path does not match the selected release');
  const content = await read(tarballUrl, tarballLimit);
  try {
    return await inspectIntegrationTarball(identity, content, version.dist.integrity);
  } catch (error) {
    throw new IntegrationPackageInvalid('The exact npm release failed format, integrity, or SDK validation', { cause: error });
  }
}

/** Read the public release ledger for an official package without requesting executable content. */
export async function readPublishedVersions(name: string, request: typeof fetch = fetch) {
  const selected = integrationPackageName.parse(name);
  const read = registryRequest({ fetch: request });
  const url = new URL(encodeURIComponent(selected), npmOrigin);
  const result = z.object({
    name: z.literal(selected),
    versions: z.record(integrationVersion, z.object({
      name: z.literal(selected), version: integrationVersion,
      dist: registryVersion.shape.dist.pick({ integrity: true }),
    })),
  }).parse(JSON.parse(decoder.decode(await read(url, 8 * 1024 * 1024))));
  return Object.entries(result.versions).map(([version, { version: described, dist }]) => {
    if (version !== described) throw new Error('npm release ledger returned a mismatched version');
    return { version, integrity: dist.integrity };
  });
}

/** The challenge tag must point to the exact, still identical npm release. */
export async function verifyNpmControlChallenge(selected: IntegrationPackageIdentity, challenge: string,
  integrity: string, request: typeof fetch = fetch) {
  const identity = packageIdentity.parse(selected);
  if (!/^platfolio-proof-[a-f0-9]{32}$/.test(challenge)) throw new Error('Invalid npm package-control challenge');
  const read = registryRequest({ fetch: request });
  const url = new URL('/-/package/' + encodeURIComponent(identity.name) + '/dist-tags', npmOrigin);
  const tags = z.record(z.string(), z.string()).parse(JSON.parse(decoder.decode(await read(url, metadataLimit))));
  if (tags[challenge] !== identity.version) return false;
  const exact = new URL(encodeURIComponent(identity.name) + '/' + encodeURIComponent(identity.version), npmOrigin);
  const published = registryVersion.parse(JSON.parse(decoder.decode(await read(exact, metadataLimit))));
  return published.name === identity.name && published.version === identity.version && published.dist.integrity === integrity;
}
