import { validateAgainst, type SpecDocument } from '../../../../packages/api-contract/src/index.ts';
import {
  runnerCanonicalJson, runnerDigest, runnerDiscoveryMatrix, runnerDiscoveryProfileBytes, runnerFingerprint, verifyRunnerDiscoveryProfile,
  verifyRunnerInstallProfile, type RunnerSchemas as Model,
} from '../fleet/server-runner-wire.ts';

const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";

type Installer = Model['ServerRunnerConfiguredInstaller'];
type Payload = Model['ServerRunnerInstallProfilePayload'];

export function renderConfiguredRunnerInstaller(installer: Installer, spec: SpecDocument, launcher: string,
  trust: { issuerKey: string; publisherKey: string; issuer: string; ownerEmail?: string }, now = Date.now()) {
  const payload = verifyRunnerInstallProfile(installer.profile, trust.issuerKey);
  if (!validateAgainst(spec, { $ref: '#/components/schemas/ServerRunnerInstallProfilePayload' }, payload).ok) {
    throw new Error('The installer profile signature or payload is invalid');
  }
  const reviewed = payload as Payload;
  const { target, action, expiresAt } = reviewed;
  if (target.targetId !== installer.targetId || target.issuer !== trust.issuer || Date.parse(expiresAt) <= now ||
      target.package.launcherDigest !== runnerDigest(launcher) ||
      target.package.publisherKeyId !== 'ed25519-' + runnerFingerprint(trust.publisherKey).slice('SHA256:'.length) ||
      (action === 'enroll') !== Boolean(installer.enrollmentCredential)) throw new Error('The installer no longer matches this target');
  const config = Buffer.from(JSON.stringify({ profile: installer.profile, issuerKey: trust.issuerKey, publisherKey: trust.publisherKey,
    ...(trust.ownerEmail ? { ownerEmail: trust.ownerEmail } : {}),
    ...(installer.enrollmentCredential ? { credential: installer.enrollmentCredential } : {}) })).toString('base64');
  return [
    '#!/bin/sh',
    'set -eu',
    'umask 077',
    'profile_envelope=' + quote(config),
    'package_url=' + quote(target.package.artifact),
    'package_digest=' + quote(target.package.artifactDigest.slice('sha256:'.length)),
    'package_key=' + quote(trust.publisherKey),
    'target_platform=' + quote(target.package.platform),
    launcher,
  ].join('\n');
}

type DiscoveryInstaller = Model['ServerRunnerDiscoveryInstallerBatch']['installers'][number];

export function renderDiscoveryRunnerInstaller(installer: DiscoveryInstaller, spec: SpecDocument, launcher: string,
  trust: { issuer: string; issuerKey: string; publisherKey: string; ownerEmail?: string;
    additionalPublishers?: Array<{ releaseOrigin: string; releaseKey: string }> }, now = Date.now()) {
  const { profile, profileDigest, signature, enrollmentCredential: credential } = installer;
  if (!validateAgainst(spec, { $ref: '#/components/schemas/ServerRunnerDiscoveryInstallerProfile' }, profile).ok ||
      !runnerDiscoveryMatrix(profile.packages) || !verifyRunnerDiscoveryProfile(installer, trust.issuerKey) ||
      profile.issuer !== trust.issuer || Date.parse(profile.expiresAt) <= now || !/^[A-Za-z0-9_-]{43}$/.test(credential) ||
      profile.packages.some(pkg => pkg.launcherDigest !== runnerDigest(launcher) ||
        pkg.publisherKeyId !== 'ed25519-' + runnerFingerprint(trust.publisherKey).slice('SHA256:'.length))) {
    throw new Error('The signed discovery download does not match the enabled Server release');
  }
  const config = Buffer.from(runnerCanonicalJson({ profile, profileDigest, signature, credential, issuerKey: trust.issuerKey,
    publisherKey: trust.publisherKey, ...(trust.ownerEmail ? { ownerEmail: trust.ownerEmail } : {}) })).toString('base64');
  const pkgKey = (platform: string) => platform.replace('-', '_');
  return [
    '#!/bin/sh', 'set -eu', 'umask 077', 'discovery=1', 'profile_envelope=' + quote(config),
    'profile_bytes=' + quote(runnerDiscoveryProfileBytes(profile).toString('base64')),
    'profile_signature=' + quote(Buffer.from(signature, 'base64url').toString('base64')),
    'profile_key=' + quote(trust.issuerKey), 'package_key=' + quote(trust.publisherKey),
    ...profile.packages.flatMap(pkg => [
      'package_url_' + pkgKey(pkg.platform) + '=' + quote(pkg.artifact),
      'package_digest_' + pkgKey(pkg.platform) + '=' + quote(pkg.artifactDigest.slice('sha256:'.length)),
    ]),
    launcher,
    ...(trust.additionalPublishers?.length ? [
      'if [ ! -e /etc/platfolio-server-runner/native-publishers.json ]; then',
      '  publisher_file=$(mktemp /etc/platfolio-server-runner/.publishers.XXXXXX)',
      '  printf "%s\\n" ' + quote(runnerCanonicalJson(trust.additionalPublishers)) + ' > "$publisher_file"',
      '  mv -f "$publisher_file" /etc/platfolio-server-runner/native-publishers.json',
      'fi', '',
    ] : []),
  ].join('\n');
}
