import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { loadSpec } from '@platfolio/api-contract';
import { runnerDigest, runnerFingerprint, runnerRawKey, signRunnerInstallProfile, type RunnerSchemas as Model } from '@platfolio/workspaces/server-runner-wire';
import { renderConfiguredRunnerInstaller } from '../src/runner/installer.ts';

test('configured installer is assembled only from the matching signed profile and pinned launcher', async () => {
  const spec = loadSpec(await readFile(new URL('../../../docs/openapi.yaml', import.meta.url), 'utf8'));
  const launcher = (await Promise.all(['package-family.sh', 'configured-installer.sh'].map(file =>
    readFile(new URL('../runner/packaging/' + file, import.meta.url), 'utf8')))).join('\n');
  const issuer = generateKeyPairSync('ed25519').privateKey;
  const issuerKey = runnerRawKey(issuer);
  const publisherKey = runnerRawKey(generateKeyPairSync('ed25519').publicKey);
  const trust = { issuerKey, publisherKey, issuer: 'https://hub.example.test' };
  const now = Date.parse('2026-12-17T00:00:00Z');
  const digest = runnerDigest('fixture');
  const payload: Model['ServerRunnerInstallProfilePayload'] = {
    rolloutId: 'rollout', rolloutRevision: 1, planDigest: digest, action: 'enroll', expiresAt: '2026-12-18T00:00:00Z',
    target: { targetId: 'target', scope: { installationId: 'fixture-hub', installationRole: 'hub', teamId: 'fixture' },
      fabricId: 'fabric', label: 'test-runner', hostname: 'host.example.test', privateAddress: '10.1.2.3',
      workspaceDomain: 'staging.example.test', issuer: trust.issuer, api: 'https://api.example.test', tlsSource: 'team_default',
      tlsPolicyRevision: 0, tlsOverrideRevision: 0, tls: { mode: 'existing_certificate', certificateSlot: 'cert', keySlot: 'key' },
      package: { integrationReleaseId: 'fixture-release', bundleDigest: digest, descriptorDigest: digest,
        artifact: 'https://cdn.example.test/runner.deb', artifactDigest: digest, platform: 'debian-x86_64',
        launcher: 'https://cdn.example.test/launcher.sh', launcherDigest: runnerDigest(launcher),
        protocol: 'server-runner-profile-v1', publisherKeyId: 'ed25519-' + runnerFingerprint(publisherKey).slice('SHA256:'.length) } },
  };
  const profile = signRunnerInstallProfile(payload, issuer);
  const installer = { targetId: 'target', profile, fileName: 'runner-test.sh', enrollmentCredential: 'A'.repeat(43) };
  const rendered = renderConfiguredRunnerInstaller(installer, spec, launcher, trust, now);
  execFileSync('sh', ['-n'], { input: rendered });
  assert.match(rendered, /select_runner_package\(\)/);
  assert.match(rendered, /protocol|profile_envelope/);
  assert.ok(!rendered.includes(installer.enrollmentCredential));
  assert.ok(!rendered.includes('--cloudflare-credentials'));
  assert.throws(() => renderConfiguredRunnerInstaller(installer, spec, launcher + '\n', trust, now));
  assert.throws(() => renderConfiguredRunnerInstaller({ ...installer, targetId: 'other' }, spec, launcher, trust, now));
  assert.throws(() => renderConfiguredRunnerInstaller(installer, spec, launcher, trust, now + 86400_000));
});
