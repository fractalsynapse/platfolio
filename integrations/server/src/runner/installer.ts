import { validateAgainst, type SpecDocument } from '@platfolio/api-contract';
import {
  runnerDigest, runnerFingerprint, verifyRunnerInstallProfile, type RunnerSchemas as Model,
} from '@platfolio/workspaces/server-runner-wire';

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
  const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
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
