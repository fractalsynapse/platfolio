import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { integrationReleaseId } from '../../../packages/contracts/src/integration-state.ts';
import { serverNativeDistribution } from '../../../packages/contracts/src/runtime-integration.ts';
import { inspectIntegrationTarball, integrationTarballIntegrity } from '../../../packages/integration-marketplace/src/index.ts';
import { digestOnlySpokePin } from '../../../packages/workspaces/src/spoke-pin.ts';
import { packIntegration } from '../../../scripts/integration-release.ts';
import { admittedFleetRelease } from '../src/fleet/admitted-release.ts';
import { stagingWorkspaceApi } from '../src/runner/workspace-provenance.ts';
import { runnerDigest, type RunnerSchemas as Model } from '../src/fleet/server-runner-wire.ts';
import { libvirtFixture, libvirtNode } from './libvirt.ts';
import type { Bundle } from '../src/runner/compose.ts';
import { threeRunnerProfile } from './profile.ts';

const [specFile, stagedWorkspace, baselineFiles, candidateFiles, npmVersion] = process.argv.slice(2);
if (!specFile || !stagedWorkspace || !baselineFiles || !candidateFiles || !npmVersion) {
  throw new Error('Pass an isolated VM definition, attested staging workspace file, two native package directories and a candidate version.');
}
const spec = JSON.parse(await readFile(specFile, 'utf8'));
const fixture = libvirtFixture.parse(spec.fixture);
const nodes = libvirtNode.array().length(3).parse(spec.nodes);
const { directory, address, apiPort, zone } = fixture;
assert.ok(isAbsolute(directory) && fixture.network === basename(directory) && fixture.inventory === join(directory, 'inventory.json'),
  'Prepare the fixture inside the task-owned disposable directory.');
const data = join(directory, 'data');
await mkdir(data, { mode: 0o700 });
const api = new URL(stagingWorkspaceApi);
const assets = 'https://' + address + ':' + apiPort;
const from = (name: string) => join(data, name);
const run = (file: string, args: string[]) => execFileSync(file, args, { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();

run('openssl', ['req', '-x509', '-newkey', 'rsa:3072', '-nodes', '-days', '2', '-subj', '/CN=Platfolio disposable rehearsal CA',
  '-addext', 'basicConstraints=critical,CA:TRUE', '-keyout', from('ca.key'), '-out', from('ca.crt')]);
async function issue(name: string, sans: string[]) {
  run('openssl', ['req', '-new', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=' + name, '-keyout', from(name + '.key'), '-out', from(name + '.csr')]);
  await writeFile(from(name + '.ext'), 'subjectAltName=' + sans.join(',') + '\nextendedKeyUsage=serverAuth\n', { mode: 0o600 });
  run('openssl', ['x509', '-req', '-in', from(name + '.csr'), '-CA', from('ca.crt'), '-CAkey', from('ca.key'), '-CAcreateserial',
    '-extfile', from(name + '.ext'), '-days', '2', '-out', from(name + '.crt')]);
}
const privateBase = fixture.privateCandidateBase;
await issue('hub', ['IP:' + address, 'DNS:' + api.hostname,
  ...(privateBase ? ['DNS:' + new URL(privateBase).hostname] : [])]);
if (privateBase) await writeFile(from('artifact-grant.json'), JSON.stringify({ origin: privateBase,
  accessKeyId: randomBytes(16).toString('hex'), secretAccessKey: randomBytes(32).toString('hex') }), { mode: 0o600, flag: 'wx' });
await issue('fleet', ['DNS:*.' + zone, 'DNS:' + zone,
  ...nodes.flatMap(node => ['DNS:' + node.hostname, 'DNS:*.' + node.hostname])]);

const commit = run('git', ['rev-parse', 'HEAD']);
const baselineVersion = run('dpkg-deb', ['-f', join(baselineFiles, 'platfolio-server-runner-x86_64.deb'), 'Version']);
async function prepare(name: 'baseline' | 'candidate', files: string, version: string) {
  const key = generateKeyPairSync('ed25519').privateKey;
  const signingFile = from(name + '-ephemeral.pem');
  await writeFile(signingFile, key.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' });
  await mkdir(from('native'), { recursive: true });
  const output = from('native/' + name);
  try {
    const artifactBase = name === 'candidate' && privateBase ? privateBase + 'candidate/' : assets + '/native/' + name + '/';
    run(process.execPath, ['--import', 'tsx', 'scripts/sign-server-runner-distribution.ts', resolve(files), signingFile, output, artifactBase]);
  } finally {
    const { unlink } = await import('node:fs/promises');
    await unlink(signingFile);
  }
  const native = serverNativeDistribution.parse(JSON.parse(await readFile(join(output, 'server-native-distribution.json'), 'utf8')));
  const { file } = await packIntegration('server', version, commit, data, native);
  const tarball = await readFile(from(file));
  const artifact = await inspectIntegrationTarball({ name: '@platfolio/server', version }, tarball, integrationTarballIntegrity(tarball));
  const id = integrationReleaseId(artifact.evidence);
  const release = admittedFleetRelease(id, artifact.evidence);
  assert.ok(release, 'Use a complete Server package and runner matrix.');
  assert.equal(run('dpkg-deb', ['-f', join(files, 'platfolio-server-runner-x86_64.deb'), 'Version']), release.release.version);
  return { version, file, id, digest: artifact.evidence.tarballDigest, publisher: (await readFile(join(output, 'server-native-publisher.txt'), 'utf8')).trim(),
    publisherKeyId: native.publisherKeyId, pin: { releaseId: id, proxy: release.release.proxyDigest,
      native: Object.fromEntries(native.targets.map(({ platform, artifactDigest }) => [platform, artifactDigest])) } };
}
const baseline = await prepare('baseline', baselineFiles, baselineVersion);
const candidate = await prepare('candidate', candidateFiles, npmVersion);
const bytes = await readFile(stagedWorkspace);
const envelope = JSON.parse(bytes.toString()) as { payload: string; sourceRef?: string; attestation?: object };
assert.ok(envelope.attestation && envelope.sourceRef === 'refs/heads/staging', 'Supply an actual staging workspace attestation.');
const bundle = JSON.parse(Buffer.from(envelope.payload, 'base64url').toString()) as Bundle;
assert.ok(bundle.pin.sourceCommit && bundle.release === bundle.pin.releaseId);
const workspace: Model['ServerSpokeInstaller'] = { packageReleaseId: bundle.release, artifact: assets + '/workspace.json',
  profileDigest: bundle.profileDigest, installerDigest: runnerDigest(bytes), pin: digestOnlySpokePin(bundle.pin),
  provenance: { kind: 'github_actions_attestation', sourceRef: envelope.sourceRef } };
await copyFile(stagedWorkspace, from('workspace.json'));
await writeFile(fixture.inventory, JSON.stringify({ baseline, candidate, workspace, assets, api: api.origin }, null, 2), { flag: 'wx', mode: 0o600 });
const profile = threeRunnerProfile.parse({
  driver: { executable: process.execPath, args: ['--import', 'tsx', 'integrations/server/rehearsal/libvirt-driver.ts'] },
  fixture, nodes: nodes.map(node => ({ id: node.hostname, target: node.target, settings: node })),
  baseline: baseline.pin, candidate: candidate.pin, probe: { ...spec.probe, caFile: from('ca.crt') },
  cleanup: spec.cleanup, evidenceDir: join(directory, 'evidence'),
});
await writeFile(join(directory, 'profile.json'), JSON.stringify(profile, null, 2), { flag: 'wx', mode: 0o600 });
console.log(join(directory, 'profile.json'));
