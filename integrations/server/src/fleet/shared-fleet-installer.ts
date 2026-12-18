import { createHash, sign, verify, type KeyObject } from 'node:crypto';
import type { SpecDocument } from '@platfolio/api-contract';
import type { ManagedServerRunners } from './managed-server-runners.ts';
import { prepareRunnerDiscovery } from './server-runner-discovery.ts';
import {
  fetchNativeRunnerAsset, nativePublisherForAsset, runnerDigest, runnerDocumentDigest, runnerPublicKey, runnerRawKey, type RunnerSchemas as Model,
  type runnerNativeTrust,
} from './server-runner-wire.ts';
import { renderDiscoveryRunnerInstaller } from '../runner/installer.ts';

type Native = Model['ServerRunnerNativePackage'];
type Distribution = { packages: Native[]; launcher: string; publisherKey: string };
type Actor = { id: string; sessionDigest: string; email?: string };
type Installer = Model['ServerRunnerDiscoveryInstallerBatch']['installers'][number];

export type SharedFleetDownload = {
  actor: string; sessionDigest: string; requestDigest: string;
  intent: Model['SharedServerFleetInstaller']; installer: Omit<Installer, 'enrollmentCredential'>;
  revision: number; releaseId: string; consumed?: boolean;
};

function credentialFor(id: string, sessionDigest: string, issuer: KeyObject) {
  return createHash('sha256').update(sign(null, Buffer.from(JSON.stringify(['server-fleet-installer', id, sessionDigest])), issuer)).digest('base64url');
}

function render(download: SharedFleetDownload, id: string, actor: Actor, issuer: KeyObject, distribution: Distribution, spec: SpecDocument, now: number) {
  return renderDiscoveryRunnerInstaller({ ...download.installer, enrollmentCredential: credentialFor(id, actor.sessionDigest, issuer) },
    spec, distribution.launcher, { issuer: download.installer.profile.issuer, issuerKey: runnerRawKey(issuer),
      publisherKey: distribution.publisherKey, ...(actor.email ? { ownerEmail: actor.email } : {}) }, now);
}

export function prepareFleetDownload(managed: ManagedServerRunners, id: string, expectedRevision: number, requestKey: string,
  actor: Actor, origin: { api: string; site: string; operationPath: string }, issuer: KeyObject, distribution: Distribution,
  spec: SpecDocument, now: number) {
  const fleet = managed.sharedFleet;
  if (!fleet || fleet.revision !== expectedRevision) return { status: 412 } as const;
  const releaseId = distribution.packages[0]?.integrationReleaseId;
  if (!releaseId || fleet.rollouts[fleet.desiredRolloutId ?? '']?.desired.release.integrationReleaseId !== releaseId) return { status: 412 } as const;
  const downloads = fleet.downloads ??= {};
  for (const [id, record] of Object.entries(downloads)) if (Date.parse(record.intent.expiresAt) <= now) delete downloads[id];
  const requestDigest = runnerDocumentDigest([actor.id, actor.sessionDigest, requestKey, expectedRevision]);
  const prior = Object.values(downloads).find(record => record.requestDigest === requestDigest);
  if (prior) return prior.consumed ? { status: 409 } as const : { status: 201, body: prior.intent } as const;
  if (Object.keys(downloads).length >= 100) return { status: 429 } as const;

  const credential = credentialFor(id, actor.sessionDigest, issuer);
  const prepared = prepareRunnerDiscovery(managed, { count: 1, integrationReleaseId: releaseId, fabricId: fleet.id },
    { packages: distribution.packages, scope: fleet.owner, issuer: origin.site, api: origin.api }, requestDigest, issuer, now, () => credential);
  if (prepared.status !== 201) return prepared;
  const installer = prepared.body.installers[0];
  if (!installer) return { status: 409 } as const;
  const { enrollmentCredential: _credential, ...safeInstaller } = installer;
  const download: SharedFleetDownload = { actor: actor.id, sessionDigest: actor.sessionDigest, requestDigest,
    installer: safeInstaller, revision: fleet.revision, releaseId, intent: {
      filename: installer.fileName, expiresAt: installer.profile.expiresAt, digest: '',
      download: { rel: 'installer', href: new URL(origin.operationPath + '/' + encodeURIComponent(id), origin.api).href },
    } };
  download.intent.digest = runnerDigest(render(download, id, actor, issuer, distribution, spec, now));
  downloads[id] = download;
  return { status: 201, body: download.intent } as const;
}

export function takeFleetDownload(managed: ManagedServerRunners, id: string, actor: Actor, issuer: KeyObject,
  distribution: Distribution, spec: SpecDocument, now: number) {
  const fleet = managed.sharedFleet;
  const download = fleet?.downloads?.[id];
  if (!download || download.actor !== actor.id || download.sessionDigest !== actor.sessionDigest) return { status: 404 } as const;
  if (download.consumed || Date.parse(download.intent.expiresAt) <= now || download.revision !== fleet!.revision ||
      download.releaseId !== distribution.packages[0]?.integrationReleaseId ||
      managed.discovery.issuances[runnerDigest(credentialFor(id, actor.sessionDigest, issuer))]?.replay) return { status: 412 } as const;
  const body = render(download, id, actor, issuer, distribution, spec, now);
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
  return { packages, launcher: launcher.toString('utf8'), publisherKey: publisher.key };
}
