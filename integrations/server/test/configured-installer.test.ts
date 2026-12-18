import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

test('bootstrap keeps a working curl when only OpenSSL is missing on an RPM host', async () => {
  const path = await mkdtemp(join(tmpdir(), 'runner-prerequisites-'));
  try {
    const helpers = await readFile(new URL('../runner/packaging/package-family.sh', import.meta.url), 'utf8');
    await writeFile(join(path, 'curl'), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
    await writeFile(join(path, 'dnf'), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o700 });
    const bootstrap = execFileSync('/bin/sh', ['-e'], {
      input: helpers + '\nformat=rpm\ninstall_runner_prerequisites\n',
      env: { PATH: path }, encoding: 'utf8',
    });
    assert.equal(bootstrap, 'install\n-y\nca-certificates\nopenssl\n');
    await writeFile(join(path, 'openssl'), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
    const ready = execFileSync('/bin/sh', ['-e'], {
      input: helpers + '\nformat=rpm\ninstall_runner_prerequisites\n',
      env: { PATH: path }, encoding: 'utf8',
    });
    assert.equal(ready, '');
  } finally {
    await rm(path, { recursive: true, force: true });
  }
});

test('bootstrap retries with the installed curl library when APT cannot resolve the CLI upgrade', async () => {
  const path = await mkdtemp(join(tmpdir(), 'runner-prerequisites-'));
  try {
    const helpers = await readFile(new URL('../runner/packaging/package-family.sh', import.meta.url), 'utf8');
    await writeFile(join(path, 'dpkg-query'), '#!/bin/sh\nprintf installed\n', { mode: 0o700 });
    await writeFile(join(path, 'apt-get'), `#!/bin/sh
printf '%s\\n' "$*"
case "$*" in
  update|*' libcurl4t64') exit 0 ;;
  *) exit 1 ;;
esac
`, { mode: 0o700 });
    const bootstrap = execFileSync('/bin/sh', ['-e'], {
      input: helpers + '\nformat=deb\ninstall_runner_prerequisites\n',
      env: { PATH: path }, encoding: 'utf8',
    });
    assert.deepEqual(bootstrap.trim().split('\n'), [
      'update',
      'install -y --no-remove --fix-broken ca-certificates curl openssl',
      'install -y --no-remove --fix-broken ca-certificates curl openssl libcurl4t64',
    ]);
  } finally {
    await rm(path, { recursive: true, force: true });
  }
});
