import { execFileSync } from 'node:child_process';
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boundedBody } from '../packages/integration-marketplace/src/response-body.ts';
import { setTimeout as delay } from 'node:timers/promises';
import { validWorkspaceArtifactOrigin, type Bundle } from '../integrations/server/src/runner/compose.ts';
import { stagingWorkspaceApi, stagingWorkspaceRef, verifyWorkspaceAttestation, type WorkspaceAttestation } from '../integrations/server/src/runner/workspace-provenance.ts';
import { runnerDigest, runnerNativeTrust, runnerPublicKey, type RunnerSchemas } from '../integrations/server/src/fleet/server-runner-wire.ts';
import type { renderRailwayInstaller } from '../packages/deployments/src/hosting/railway-installer.ts';
import { customerInstallationNames } from '../packages/contracts/src/customer-installation-services.ts';
import { templateResourceId } from '../packages/contracts/src/railway-template-service.ts';
import { digestOnlySpokePin } from '../packages/workspaces/src/spoke-pin.ts';
import { parseInstallerInventory } from '../packages/workspaces/src/spoke-installer-inventory.ts';
import { spokePackage } from '../packages/workspaces/src/spoke-package.ts';

type Installer = Omit<RunnerSchemas['ServerSpokeInstaller'], 'pin'>;
type RailwayInstaller = Awaited<ReturnType<typeof renderRailwayInstaller>>;
const releaseIdPattern = /^spoke-[a-f0-9]{40}-[a-f0-9]{64}$/;
const digestPattern = /^sha256:[a-f0-9]{64}$/;
const repositoryPattern = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;
const branch = 'server-workspace-artifacts-staging';
const folder = 'manifests';
const imageRoles = { api: 'api', site: 'site', identity: 'identity', database: 'database', openbao: 'vault', registry: 'registry' } as const;

export function serverWorkspaceRelease(railway: RailwayInstaller, profileDigest: string, sourceCommit: string): Bundle {
  const release = spokePackage({ revision: railway.sourceCommit, templateDigest: railway.configDigest,
    installer: railway.serializedConfig, clientId: '', callback: '', templateCode: '' }, { commit: sourceCommit, version: null });
  if (!release || release.pin.sourceCommit !== sourceCommit || !digestPattern.test(profileDigest)) {
    throw new Error('Use the exact candidate and its verified Railway installer to prepare the Server manifest.');
  }
  const pin = digestOnlySpokePin(release.pin);
  const images = {} as Bundle['images'];
  for (const [name, role] of Object.entries(imageRoles) as [keyof Bundle['images'], string][]) {
    const image = pin.images?.find(item => item.service === role);
    if (!image?.repository || !digestPattern.test(image.digest)) throw new Error('The Railway installer is missing the pinned ' + role + ' image.');
    images[name] = image.repository + '@' + image.digest;
  }
  const { api, worker } = customerInstallationNames('staging');
  const artifactOrigin = (name: string) =>
    railway.serializedConfig.services[templateResourceId(name)]?.variables?.PLATFOLIO_MARKETPLACE_ARTIFACT_ORIGIN?.defaultValue;
  const marketplaceArtifactOrigin = artifactOrigin(api);
  if (marketplaceArtifactOrigin !== artifactOrigin(worker) || !validWorkspaceArtifactOrigin(marketplaceArtifactOrigin)) {
    throw new Error('Use the same exact HTTPS artifact registry origin for the workspace API and worker.');
  }
  return { format: 1, release: release.id, profileDigest, pin, images,
    ...(marketplaceArtifactOrigin ? { marketplaceArtifactOrigin } : {}) };
}

export function signServerWorkspacePayload(payload: Buffer, pem: string) {
  const bundle = JSON.parse(payload.toString('utf8')) as Bundle;
  if (bundle.format !== 1 || bundle.pin.releaseId !== bundle.release || !digestPattern.test(bundle.profileDigest) ||
      !validWorkspaceArtifactOrigin(bundle.marketplaceArtifactOrigin) ||
      Object.keys(bundle.images).length !== Object.keys(imageRoles).length) {
    throw new Error('Use the reviewed, digest-pinned Server workspace manifest.');
  }
  for (const name of Object.keys(imageRoles) as (keyof Bundle['images'])[]) {
    if (!/^[a-z0-9_.:/-]+@sha256:[0-9a-f]{64}$/.test(bundle.images[name])) {
      throw new Error('Pin the workspace image for ' + name + ' by digest.');
    }
  }
  for (const name of ['api', 'site', 'identity'] as const) {
    const reviewed = bundle.pin.images?.find(item => item.service === name || item.service === name + '-staging');
    if (!reviewed || !bundle.images[name].endsWith('@' + reviewed.digest) ||
        reviewed.repository && bundle.images[name] !== reviewed.repository + '@' + reviewed.digest) {
      throw new Error('Use the reviewed ' + name + ' image.');
    }
  }
  const key = createPrivateKey(pem);
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('The workspace publisher needs an Ed25519 key.');
  const publicKey = createPublicKey(key).export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64url');
  const bytes = Buffer.from(JSON.stringify({ payload: payload.toString('base64url'), signature: sign(null, payload, key).toString('base64url') }));
  return { bytes, publicKey, bundle };
}

type ArtifactStore = { remote: string; readOrigin: (commit: string, path: string) => string; authorization?: string };
type WorkspaceArtifact = { bundle: Bundle; bytes: Buffer; publicKey?: string; sourceRef?: string };

function readSignedManifest(bytes: Buffer, trustedKeys: readonly string[]) {
  const envelope = JSON.parse(bytes.toString('utf8')) as Partial<WorkspaceAttestation> & { payload: string; signature?: string };
  const payload = Buffer.from(envelope.payload, 'base64url');
  if (envelope.attestation && envelope.sourceRef === stagingWorkspaceRef && !envelope.signature) {
    return { bundle: JSON.parse(payload.toString('utf8')) as Bundle, payload, sourceRef: envelope.sourceRef, attestation: envelope.attestation };
  }
  const signature = envelope.signature && Buffer.from(envelope.signature, 'base64url');
  if (!signature || !trustedKeys.some(key => verify(null, payload, runnerPublicKey(key), signature))) {
    throw new Error('A published workspace manifest has an untrusted signature.');
  }
  return { bundle: JSON.parse(payload.toString('utf8')) as Bundle, payload, sourceRef: undefined, attestation: undefined };
}

/** Store immutable signed manifests and recover the original artifact URL on retries. */
export function storeServerWorkspaceRelease(store: ArtifactStore, signed: WorkspaceArtifact,
  trustedKeys: readonly string[], preserved: readonly Installer[]) {
  const { bundle, publicKey, sourceRef } = signed;
  let { bytes } = signed;
  if (!releaseIdPattern.test(bundle.release) ||
      (sourceRef ? sourceRef !== stagingWorkspaceRef : !publicKey || !trustedKeys.includes(publicKey))) {
    throw new Error('Use a workspace publisher already trusted by the staging Server runners.');
  }
  const packages = new Map(preserved.map(item => [item.packageReleaseId, item]));
  packages.delete(bundle.release);
  if (packages.size >= 100) throw new Error('Retain at most 99 manually configured workspace releases.');
  const workspace = mkdtempSync(join(tmpdir(), 'platfolio-workspace-artifacts-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: workspace, encoding: 'utf8', timeout: 60_000,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_TERMINAL_PROMPT: '0', ...(store.authorization ? { GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader', GIT_CONFIG_VALUE_0: store.authorization } : {}) },
    stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  try {
    git('init', '--quiet', '--initial-branch=' + branch);
    const ref = 'refs/heads/' + branch;
    if (git('ls-remote', '--heads', store.remote, ref)) {
      git('fetch', '--quiet', '--no-tags', store.remote, ref);
      git('reset', '--quiet', '--hard', 'FETCH_HEAD');
    }
    mkdirSync(join(workspace, folder), { recursive: true });
    const path = folder + '/' + bundle.release + '.json';
    const location = join(workspace, path);
    const existing = readdirSync(join(workspace, folder));
    if (existing.includes(bundle.release + '.json')) {
      const saved = readFileSync(location);
      if (!saved.equals(bytes)) {
        const retained = readSignedManifest(saved, trustedKeys);
        const requested = readSignedManifest(bytes, trustedKeys);
        if (!sourceRef || retained.sourceRef !== sourceRef || !retained.payload.equals(requested.payload)) {
          throw new Error('The published workspace release has different signed bytes.');
        }
        bytes = saved;
      }
    } else {
      writeFileSync(location, bytes, { flag: 'wx' });
      git('add', '--', path);
      git('-c', 'user.name=Platfolio staging publisher', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com',
        'commit', '--quiet', '-m', 'Publish Server workspace ' + bundle.release);
      git('push', '--quiet', store.remote, 'HEAD:' + ref);
    }
    const current = git('log', '-1', '--format=%H', '--diff-filter=A', '--', path);
    const entry = (manifestPath: string, commit: string, artifactBytes: Buffer): Installer => {
      const { bundle: manifest, sourceRef } = readSignedManifest(artifactBytes, trustedKeys);
      if (!releaseIdPattern.test(manifest.release) || !digestPattern.test(manifest.profileDigest) ||
          manifestPath !== folder + '/' + manifest.release + '.json' || !/^[a-f0-9]{40}$/.test(commit)) {
        throw new Error('The published Server workspace inventory is invalid.');
      }
      return { packageReleaseId: manifest.release, artifact: store.readOrigin(commit, manifestPath),
        profileDigest: manifest.profileDigest, installerDigest: runnerDigest(artifactBytes),
        ...(sourceRef ? { provenance: { kind: 'github_actions_attestation', sourceRef } } : {}) };
    };
    const published = entry(path, current, bytes);
    packages.set(bundle.release, published);
    // The API accepts up to 100 releases. Keep hand-pinned entries and then the
    // most recent automatic releases. Every older artifact remains addressable.
    const history = git('log', '--format=', '--name-only', '--diff-filter=A', '--', folder).split('\n');
    const retainedAttestations: { payload: Buffer; bundle: object; sourceCommit: string }[] = [];
    for (const previous of new Set(history.filter(Boolean))) {
      if (packages.size >= 100) break;
      const name = previous.slice(folder.length + 1, -'.json'.length);
      if (packages.has(name)) continue;
      if (!releaseIdPattern.test(name) || previous !== folder + '/' + name + '.json') throw new Error('Invalid historical manifest path.');
      const commit = git('log', '-1', '--format=%H', '--diff-filter=A', '--', previous);
      if (!commit) throw new Error('Missing published manifest commit.');
      const artifactBytes = Buffer.from(git('show', commit + ':' + previous));
      const installer = entry(previous, commit, artifactBytes);
      if (installer.provenance) {
        const manifest = readSignedManifest(artifactBytes, trustedKeys);
        if (!manifest.attestation || !manifest.bundle.pin.sourceCommit) throw new Error('Invalid retained workspace attestation.');
        retainedAttestations.push({ payload: manifest.payload, bundle: manifest.attestation, sourceCommit: manifest.bundle.pin.sourceCommit });
      }
      packages.set(name, installer);
    }
    return { published, bytes, inventory: [...packages.values()], retainedAttestations };
  } catch (error) {
    if (error instanceof Error && 'status' in error) {
      throw new Error('Could not read or publish the staging Server workspace artifact branch.');
    }
    throw error;
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}

export async function publishStagingServerWorkspace(bundle: Bundle, payload: Buffer, attestation: object,
  sourceCommit: string, env: NodeJS.ProcessEnv, read = fetch) {
  const { GITHUB_REPOSITORY: repository, GH_TOKEN: token } = env;
  if (repository !== 'fractalsynapse/platfolio' || !repositoryPattern.test(repository) || !token ||
      env.GITHUB_REF !== stagingWorkspaceRef || env.GITHUB_SHA !== sourceCommit ||
      !payload.equals(Buffer.from(JSON.stringify(bundle)))) {
    throw new Error('Publish the exact tested workspace manifest from the staging release workflow.');
  }
  const proof = { payload: payload.toString('base64url'), attestation, sourceRef: stagingWorkspaceRef };
  const trustedKeys = runnerNativeTrust(env.PLATFOLIO_SERVER_RUNNER_BOOTSTRAP)?.publishers.map(publisher => publisher.key) ?? [];
  const trustedRoot = fileURLToPath(new URL('../integrations/server/runner/packaging/workspace-trusted-root.jsonl', import.meta.url));
  await verifyWorkspaceAttestation(payload, attestation, stagingWorkspaceRef, sourceCommit, stagingWorkspaceApi, 'gh', trustedRoot);
  const preserved = parseInstallerInventory(env.PLATFOLIO_SERVER_RUNNER_INSTALLERS) as Installer[];
  const { published, inventory, bytes, retainedAttestations } = storeServerWorkspaceRelease({
    remote: 'https://github.com/' + repository + '.git',
    readOrigin: (commit, path) => 'https://raw.githubusercontent.com/' + repository + '/' + commit + '/' + path,
    authorization: 'AUTHORIZATION: basic ' + Buffer.from('x-access-token:' + token).toString('base64'),
  }, { bundle, bytes: Buffer.from(JSON.stringify(proof)), sourceRef: stagingWorkspaceRef }, trustedKeys, preserved);
  if (!bytes.equals(Buffer.from(JSON.stringify(proof)))) {
    const retained = readSignedManifest(bytes, trustedKeys);
    if (!retained.attestation) throw new Error('The retained workspace artifact is missing its attestation.');
    await verifyWorkspaceAttestation(retained.payload, retained.attestation, stagingWorkspaceRef, sourceCommit, stagingWorkspaceApi, 'gh', trustedRoot);
  }
  for (let offset = 0; offset < retainedAttestations.length; offset += 5) {
    await Promise.all(retainedAttestations.slice(offset, offset + 5).map(({ payload, bundle, sourceCommit }) =>
      verifyWorkspaceAttestation(payload, bundle, stagingWorkspaceRef, sourceCommit, stagingWorkspaceApi, 'gh', trustedRoot)));
  }
  await verifyPublishedWorkspaceManifest(published.artifact, bytes, read);
  return { published, inventory };
}

export async function verifyPublishedWorkspaceManifest(artifact: string, bytes: Buffer, read = fetch,
  pause: (milliseconds: number) => Promise<void> = delay): Promise<void> {
  const retryDelays = [1000, 2000, 4000, 8000, 16_000, 30_000, 60_000];
  for (let attempt = 0; ; attempt++) {
    const response = await read(artifact, {
      redirect: 'error', signal: AbortSignal.timeout(15_000), headers: { 'cache-control': 'no-cache' },
    });
    if (response.ok) {
      const received = await boundedBody(response, 256 * 1024, 'GitHub');
      if (received.equals(bytes)) return;
      throw new Error('The published Server workspace manifest bytes do not match at ' + artifact +
        ' (expected ' + runnerDigest(bytes) + ', received ' + runnerDigest(received) + ').');
    }
    await response.body?.cancel().catch(() => undefined);

    const { status } = response;
    const retryDelay = retryDelays[attempt];
    const transient = [404, 408, 429].includes(status) || (status >= 500 && status < 600);
    if (!transient || retryDelay === undefined) {
      const id = response.headers.get('x-github-request-id');
      const request = id && /^[a-z0-9:_-]{1,80}$/i.test(id) ? ', GitHub request ' + id : '';
      throw new Error('Could not verify the published Server workspace manifest at ' + artifact +
        ' (HTTP ' + status + ', attempts ' + (attempt + 1) + request + ').');
    }
    await pause(retryDelay);
  }
}
