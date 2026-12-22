import { createHash, sign, verify, type KeyObject } from 'node:crypto';
import type { SpecDocument } from '@platfolio/api-contract';
import type { ManagedServerRunners } from './managed-server-runners.ts';
import { currentFleetEnrollment, fleetEnrollmentProfile, openFleetEnrollment } from './server-runner-discovery.ts';
import {
  fetchNativeRunnerAsset, nativePublisherForAsset, runnerDigest, runnerDocumentDigest, runnerPublicKey, runnerRawKey, type RunnerSchemas as Model,
  type runnerNativeTrust,
} from './server-runner-wire.ts';
import { renderDiscoveryRunnerInstaller } from '../runner/installer.ts';
import { fleetInstallerFilename } from './installer-filename.ts';

type Native = Model['ServerRunnerNativePackage'];
type Distribution = { packages: Native[]; launcher: string; publisherKey: string;
  additionalPublishers?: Array<{ releaseOrigin: string; releaseKey: string }> };
type Actor = { id: string; sessionDigest: string; email?: string };
type Installer = Model['ServerRunnerDiscoveryInstallerBatch']['installers'][number];

export type SharedFleetDownload = {
  actor: string; sessionDigest: string; requestDigest: string;
  intent: Model['SharedServerFleetInstaller']; installer: Omit<Installer, 'enrollmentCredential'>;
  revision: number; releaseId: string; grantId?: string; requestIntent?: string; consumed?: boolean;
};

function legacyCredential(id: string, sessionDigest: string, issuer: KeyObject) {
  return createHash('sha256').update(sign(null, Buffer.from(JSON.stringify(['server-fleet-installer', id, sessionDigest])), issuer)).digest('base64url');
}

function grantCredential(id: string, profile: Pick<Installer['profile'], 'scope' | 'fabricId'>, issuer: KeyObject) {
  const input = runnerDocumentDigest(['shared-fleet-enrollment-v1', id, profile.scope, profile.fabricId]);
  return createHash('sha256').update(sign(null, Buffer.from(input), issuer)).digest('base64url');
}

function render(download: SharedFleetDownload, credential: string, actor: Actor, issuer: KeyObject, distribution: Distribution, spec: SpecDocument, now: number) {
  return renderDiscoveryRunnerInstaller({ ...download.installer, enrollmentCredential: credential },
    spec, distribution.launcher, { issuer: download.installer.profile.issuer, issuerKey: runnerRawKey(issuer),
      publisherKey: distribution.publisherKey,
      ...(distribution.additionalPublishers ? { additionalPublishers: distribution.additionalPublishers } : {}),
      ...(actor.email ? { ownerEmail: actor.email } : {}) }, now);
}

export function prepareFleetDownload(managed: ManagedServerRunners, id: string, expectedRevision: number, requestKey: string,
  actor: Actor, origin: { api: string; site: string; operationPath: string }, issuer: KeyObject, distribution: Distribution,
  spec: SpecDocument, now: number, replaceGeneration?: number) {
  const fleet = managed.sharedFleet;
  if (!fleet || fleet.revision !== expectedRevision) return { status: 412 } as const;
  const releaseId = distribution.packages[0]?.integrationReleaseId;
  if (!releaseId || fleet.rollouts[fleet.desiredRolloutId ?? '']?.desired.release.integrationReleaseId !== releaseId) return { status: 412 } as const;
  const downloads = fleet.downloads ??= {};
  for (const [id, record] of Object.entries(downloads)) if (Date.parse(record.intent.expiresAt) <= now) delete downloads[id];
  const requestDigest = runnerDocumentDigest([actor.id, actor.sessionDigest, requestKey, expectedRevision]);
  const requestIntent = runnerDocumentDigest(replaceGeneration ?? null);
  const prior = Object.values(downloads).find(record => record.requestDigest === requestDigest);
  const active = currentFleetEnrollment(managed, now);
  if (prior) {
    if (prior.consumed || prior.requestIntent && prior.requestIntent !== requestIntent) return { status: 409 } as const;
    if (prior.grantId && prior.grantId !== active?.id) return { status: 412 } as const;
    return { status: 201, body: prior.intent } as const;
  }
  if (Object.keys(downloads).length >= 100) return { status: 429 } as const;
  if (replaceGeneration !== undefined && fleet.enrollment?.generation !== replaceGeneration) return { status: 412 } as const;
  const grantId = replaceGeneration === undefined && active ? active.id : id;
  const credential = grantCredential(grantId, { scope: fleet.owner, fabricId: fleet.id }, issuer);
  const grant = active?.id === grantId ? active :
    openFleetEnrollment(managed, grantId, runnerDigest(credential), origin.site, origin.api, distribution.packages, issuer, now);
  if (!grant) return { status: 429 } as const;
  const profile = fleetEnrollmentProfile(managed, grant, issuer);
  if (!profile || grant.verifier !== runnerDigest(credential) || profile.profile.api !== origin.api ||
      profile.profile.issuer !== origin.site || runnerDocumentDigest(profile.profile.packages) !== runnerDocumentDigest(distribution.packages)) {
    return { status: 412 } as const;
  }
  const filename = fleetInstallerFilename;
  const download: SharedFleetDownload = { actor: actor.id, sessionDigest: actor.sessionDigest, requestDigest, requestIntent, grantId,
    installer: { ...profile, fileName: filename }, revision: fleet.revision, releaseId, intent: {
      filename, expiresAt: grant.expiresAt, digest: '',
      download: { rel: 'installer', href: new URL(origin.operationPath + '/' + encodeURIComponent(id), origin.api).href },
    } };
  download.intent.digest = runnerDigest(render(download, credential, actor, issuer, distribution, spec, now));
  downloads[id] = download;
  return { status: 201, body: download.intent } as const;
}

export function takeFleetDownload(managed: ManagedServerRunners, id: string, actor: Actor, issuer: KeyObject,
  distribution: Distribution, spec: SpecDocument, now: number) {
  const fleet = managed.sharedFleet;
  const download = fleet?.downloads?.[id];
  if (!download || download.actor !== actor.id || download.sessionDigest !== actor.sessionDigest) return { status: 404 } as const;
  if (download.consumed || Date.parse(download.intent.expiresAt) <= now || download.revision !== fleet!.revision ||
      download.releaseId !== distribution.packages[0]?.integrationReleaseId) return { status: 412 } as const;
  const credential = download.grantId ? grantCredential(download.grantId, download.installer.profile, issuer) :
    legacyCredential(id, actor.sessionDigest, issuer);
  if (download.grantId) {
    const grant = currentFleetEnrollment(managed, now);
    if (grant?.id !== download.grantId || grant.verifier !== runnerDigest(credential)) return { status: 412 } as const;
  } else if (managed.discovery.issuances[runnerDigest(credential)]?.replay) return { status: 412 } as const;
  const body = render(download, credential, actor, issuer, distribution, spec, now);
  if (runnerDigest(body) !== download.intent.digest) return { status: 412 } as const;
  download.consumed = true;
  return { status: 200, body, filename: download.intent.filename } as const;
}

export async function verifyFleetLauncher(packages: Native[], publishers: NonNullable<ReturnType<typeof runnerNativeTrust>>['publishers'], request: typeof fetch) {
  const first = packages[0];
  if (!first || packages.some(row => row.launcher !== first.launcher || row.launcherDigest !== first.launcherDigest ||
      row.publisherKeyId !== first.publisherKeyId)) return;
  const publisher = nativePublisherForAsset(publishers, first.publisherKeyId, first.launcher);
  if (!publisher) return;
  async function read(path: string, limit: number) {
    const response = await fetchNativeRunnerAsset(new URL(publisher!.origin), new URL(path), AbortSignal.timeout(15_000), request);
    if (!response.ok || !response.body || Number(response.headers.get('content-length') ?? 0) > limit) throw new Error('Invalid launcher');
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.byteLength;
        if (size > limit) throw new Error('The launcher exceeds its verified size limit');
        chunks.push(part.value);
      }
    } finally { await reader.cancel(); }
    return Buffer.concat(chunks);
  }
  const [launcher, signature] = await Promise.all([read(first.launcher, 65536), read(first.launcher + '.sig', 64)]);
  if (signature.length !== 64 || runnerDigest(launcher) !== first.launcherDigest ||
      !verify(null, launcher, runnerPublicKey(publisher.key), signature)) return;
  const additionalPublishers = publishers.filter(item => item !== publisher)
    .map(item => ({ releaseOrigin: item.origin, releaseKey: item.key }));
  return { packages, launcher: launcher.toString('utf8'), publisherKey: publisher.key, additionalPublishers };
}
