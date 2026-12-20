import { execFileSync } from 'node:child_process';
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { Bundle } from '../integrations/server/src/runner/compose.ts';
import { runnerDigest, runnerNativeTrust, runnerPublicKey, type RunnerSchemas } from '../integrations/server/src/fleet/server-runner-wire.ts';
import type { renderRailwayInstaller } from '../packages/deployments/src/hosting/railway-installer.ts';
import { digestOnlySpokePin } from '../packages/workspaces/src/spoke-pin.ts';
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
  return { format: 1, release: release.id, profileDigest, pin, images };
}

export function signServerWorkspacePayload(payload: Buffer, pem: string) {
  const bundle = JSON.parse(payload.toString('utf8')) as Bundle;
  if (bundle.format !== 1 || bundle.pin.releaseId !== bundle.release || !digestPattern.test(bundle.profileDigest) ||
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
function readSignedManifest(bytes: Buffer, trustedKeys: readonly string[]) {
  const envelope = JSON.parse(bytes.toString('utf8')) as { payload: string; signature: string };
  const payload = Buffer.from(envelope.payload, 'base64url');
  if (!trustedKeys.some(key => verify(null, payload, runnerPublicKey(key), Buffer.from(envelope.signature, 'base64url')))) {
    throw new Error('A published workspace manifest has an untrusted signature.');
  }
  return JSON.parse(payload.toString('utf8')) as Bundle;
}

/** Store immutable signed manifests and recover the original artifact URL on retries. */
export function storeServerWorkspaceRelease(store: ArtifactStore, signed: ReturnType<typeof signServerWorkspacePayload>,
  trustedKeys: readonly string[], preserved: readonly Installer[]) {
  const { bundle, bytes, publicKey } = signed;
  if (!releaseIdPattern.test(bundle.release) || !trustedKeys.includes(publicKey)) {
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
      if (!readFileSync(location).equals(bytes)) throw new Error('The published workspace release has different signed bytes.');
    } else {
      writeFileSync(location, bytes, { flag: 'wx' });
      git('add', '--', path);
      git('-c', 'user.name=Platfolio staging publisher', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com',
        'commit', '--quiet', '-m', 'Publish Server workspace ' + bundle.release);
      git('push', '--quiet', store.remote, 'HEAD:' + ref);
    }
    const current = git('log', '-1', '--format=%H', '--diff-filter=A', '--', path);
    const entry = (manifestPath: string, commit: string, artifactBytes: Buffer): Installer => {
      const manifest = readSignedManifest(artifactBytes, trustedKeys);
      if (!releaseIdPattern.test(manifest.release) || !digestPattern.test(manifest.profileDigest) ||
          manifestPath !== folder + '/' + manifest.release + '.json' || !/^[a-f0-9]{40}$/.test(commit)) {
        throw new Error('The published Server workspace inventory is invalid.');
      }
      return { packageReleaseId: manifest.release, artifact: store.readOrigin(commit, manifestPath),
        profileDigest: manifest.profileDigest, installerDigest: runnerDigest(artifactBytes) };
    };
    const published = entry(path, current, bytes);
    packages.set(bundle.release, published);
    // The API accepts up to 100 releases. Keep hand-pinned entries and then the
    // most recent automatic releases. Every older artifact remains addressable.
    const history = git('log', '--format=', '--name-only', '--diff-filter=A', '--', folder).split('\n');
    for (const previous of new Set(history.filter(Boolean))) {
      if (packages.size >= 100) break;
      const name = previous.slice(folder.length + 1, -'.json'.length);
      if (packages.has(name)) continue;
      if (!releaseIdPattern.test(name) || previous !== folder + '/' + name + '.json') throw new Error('Invalid historical manifest path.');
      const commit = git('log', '-1', '--format=%H', '--diff-filter=A', '--', previous);
      if (!commit) throw new Error('Missing published manifest commit.');
      const artifactBytes = Buffer.from(git('show', commit + ':' + previous));
      packages.set(name, entry(previous, commit, artifactBytes));
    }
    return { published, inventory: [...packages.values()] };
  } catch (error) {
    if (error instanceof Error && 'status' in error) {
      throw new Error('Could not read or publish the staging Server workspace artifact branch.');
    }
    throw error;
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}

export async function publishStagingServerWorkspace(railway: RailwayInstaller, profileDigest: string, sourceCommit: string,
  env: NodeJS.ProcessEnv, read = fetch) {
  const { GITHUB_REPOSITORY: repository, GH_TOKEN: token, PLATFOLIO_SERVER_WORKSPACE_SIGNING_KEY: pem } = env;
  if (!repository || !repositoryPattern.test(repository) || !token || !pem) {
    throw new Error('Configure the staging workspace publishing grant and signing key.');
  }
  const trustedKeys = runnerNativeTrust(env.PLATFOLIO_SERVER_RUNNER_BOOTSTRAP)?.publishers.map(publisher => publisher.key) ?? [];
  const signed = signServerWorkspacePayload(Buffer.from(JSON.stringify(serverWorkspaceRelease(railway, profileDigest, sourceCommit))), pem);
  if (signed.publicKey !== env.PLATFOLIO_SERVER_WORKSPACE_PUBLISHER_KEY) {
    throw new Error('The staging workspace key does not match the active fleet publisher.');
  }
  const preserved = JSON.parse(env.PLATFOLIO_SERVER_RUNNER_INSTALLERS || '[]') as Installer[];
  const { published, inventory } = storeServerWorkspaceRelease({
    remote: 'https://github.com/' + repository + '.git',
    readOrigin: (commit, path) => 'https://raw.githubusercontent.com/' + repository + '/' + commit + '/' + path,
    authorization: 'AUTHORIZATION: basic ' + Buffer.from('x-access-token:' + token).toString('base64'),
  }, signed, trustedKeys, preserved);
  // The raw file can briefly return 404 after the push reaches the Git endpoint.
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt) await delay(1000);
    const response = await read(published.artifact, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
    if (response.ok && Buffer.from(await response.arrayBuffer()).equals(signed.bytes)) return { published, inventory };
    await response.body?.cancel().catch(() => undefined);
    if (response.status !== 404) break;
  }
  throw new Error('The published Server workspace manifest could not be verified at its exact HTTPS address.');
}
