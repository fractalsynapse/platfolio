import { createPrivateKey, sign, verify } from 'node:crypto';
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { serverProxyImage } from '../integrations/server/src/runner/compose-proxy.ts';
import { serverNativeDistribution } from '../packages/contracts/src/runtime-integration.ts';
import { nativeAdmissionEvidence, nativeAdmissionFilename } from '../integrations/server/src/fleet/native-admission.ts';
import { runnerDigest, runnerDiscoveryProtocol, runnerDocumentDigest, runnerFingerprint, runnerPublicKey, runnerRawKey } from '../integrations/server/src/fleet/server-runner-wire.ts';

const [packages, signer, outputArgument, address, option] = process.argv.slice(2);
if (!packages || !signer || !outputArgument || !address || option && option !== '--staging-admission') {
  throw new Error('Pass a native package directory, private PEM path, new output directory and artifact HTTPS base');
}
const output = resolve(outputArgument);
const base = new URL(address);
if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash || !base.pathname.endsWith('/')) {
  throw new Error('Use an immutable HTTPS artifact directory ending in a slash');
}
const permissions = await stat(signer);
if (!permissions.isFile() || permissions.mode & 0o077) throw new Error('Protect the release signing key file');
const key = createPrivateKey(await readFile(signer));
if (key.asymmetricKeyType !== 'ed25519') throw new Error('Use an Ed25519 release signing key');
const publicKey = runnerRawKey(key);

const launcherFile = 'configured-installer.sh';
const packing = new URL('../integrations/server/runner/packaging/', import.meta.url);
const builds = [
  { platform: 'debian-x86_64', file: 'platfolio-server-runner-x86_64.deb' },
  { platform: 'debian-arm64', file: 'platfolio-server-runner-arm64.deb' },
  { platform: 'rhel-x86_64', file: 'platfolio-server-runner-x86_64.rpm' },
  { platform: 'rhel-arm64', file: 'platfolio-server-runner-arm64.rpm' },
] as const;
for (const { file } of builds) {
  const info = await stat(join(packages, file));
  if (!info.isFile() || info.size <= 0 || info.size > 134217728) throw new Error('Invalid native package size for ' + file);
}

await mkdir(output, { mode: 0o755 });
const signedAssets = new Map<string, { digest: string; signatureDigest: string }>();
async function signFile(file: string) {
  const path = join(output, file);
  const bytes = await readFile(path);
  const signature = sign(null, bytes, key);
  if (!verify(null, bytes, runnerPublicKey(publicKey), signature)) throw new Error('Signature did not verify for ' + file);
  await writeFile(path + '.sig', signature, { flag: 'wx' });
  const digest = runnerDigest(bytes);
  signedAssets.set(file, { digest, signatureDigest: runnerDigest(signature) });
  return { url: new URL(file, base).href, digest };
}

const [family, launcher] = await Promise.all([
  readFile(new URL('package-family.sh', packing), 'utf8'),
  readFile(new URL(launcherFile, packing), 'utf8'),
]);
await writeFile(join(output, launcherFile), family + '\n' + launcher, { flag: 'wx' });
const signedLauncher = await signFile(launcherFile);
const targets = [];
for (const { platform, file } of builds) {
  await copyFile(join(packages, file), join(output, file));
  const artifact = await signFile(file);
  targets.push({ platform, launcher: signedLauncher.url, launcherDigest: signedLauncher.digest,
    artifact: artifact.url, artifactDigest: artifact.digest, protocol: runnerDiscoveryProtocol });
}
const descriptor = serverNativeDistribution.parse({
  publisherKeyId: 'ed25519-' + runnerFingerprint(publicKey).slice('SHA256:'.length),
  targets, appExecutionProfiles: ['server-app-private-registry-v1'], managedPostgres: true, appRemoval: true,
  workspaceFeatures: ['attested_workspace_manifest', 'floating_workspace_ingress'],
  proxyImage: serverProxyImage,
});
await writeFile(join(output, 'server-native-distribution.json'), JSON.stringify(descriptor, null, 2) + '\n', { flag: 'wx' });
await writeFile(join(output, 'server-native-publisher.txt'), publicKey + '\n', { flag: 'wx' });
if (option === '--staging-admission') {
  const evidence = nativeAdmissionEvidence.parse({ purpose: 'platfolio.server.native-admission.v1',
    descriptorDigest: runnerDocumentDigest(descriptor), assets: Object.fromEntries(signedAssets) });
  await writeFile(join(output, nativeAdmissionFilename), JSON.stringify(evidence), { flag: 'wx' });
  await signFile(nativeAdmissionFilename);
}
