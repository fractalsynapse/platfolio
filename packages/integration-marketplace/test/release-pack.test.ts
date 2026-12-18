import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { memoryIntegrationState, type IntegrationSubmission } from '../../contracts/src/integration-state.ts';
import { packIntegration } from '../../../scripts/integration-release.ts';
import { inspectIntegrationTarball } from '../src/package-intake.ts';
import { githubIntegrationProvenance } from '../src/release-provenance.ts';
import { officialIntegrations } from '../src/release-selection.ts';

test('packs and installs all five entry points in isolated consumer workspaces', async () => {
  const output = await mkdtemp(join(tmpdir(), 'platfolio-release-test-'));
  try {
    for (const name of officialIntegrations) {
      const id = '0'.repeat(40);
      const pack = await packIntegration(name, '0.0.0-rehearsal', id, output);
      assert.equal(pack.file, 'platfolio-' + name + '-0.0.0-rehearsal.tgz');
      if (name === 'cloudflare') assert.deepEqual(await packIntegration(name, '0.0.0-rehearsal', id, output), pack);
    }
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});

test('looks up official attestations by the exact retained tarball without credentials', async () => {
  const output = await mkdtemp(join(tmpdir(), 'platfolio-provenance-test-'));
  try {
    const identity = { name: '@platfolio/cloudflare', version: '1.2.3' };
    const packed = await packIntegration('cloudflare', identity.version, '0'.repeat(40), output);
    const bytes = await readFile(join(output, packed.file));
    const state = memoryIntegrationState();
    const release = await state.retain(await inspectIntegrationTarball(identity, bytes, packed.integrity));
    const record: IntegrationSubmission = {
      id: 'submission', teamId: 'team', actorId: 'owner', requestKey: 'request', release,
      source: 'https://github.com/fractalsynapse/platfolio', notes: '', proof: 'provenance',
      submittedAt: '2026-01-01T00:00:00Z', status: 'in_review',
    };
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    const verify = githubIntegrationProvenance(state, undefined, async (url, init) => {
      requests.push({ url: String(url), ...(init ? { init } : {}) });
      return Response.json({ attestations: [] });
    });
    assert.equal(await verify({ ...record, source: 'https://github.com/platfolio-fixtures/zone' }), undefined);
    assert.equal(await verify({ ...record, release: { ...release, evidence: {
      ...release.evidence, manifest: { ...release.evidence.manifest, name: '@platfolio-fixtures/zone' },
    } } }), undefined);
    assert.equal(requests.length, 0);
    assert.equal(await verify(record), undefined);
    assert.equal(requests.length, 1);
    assert.equal(requests[0]?.url, 'https://api.github.com/repos/fractalsynapse/platfolio/attestations/' + packed.tarballDigest);
    assert.equal(requests[0]?.init?.redirect, 'error');
    assert.equal(new Headers(requests[0]?.init?.headers).has('authorization'), false);
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});


test('binds the native Server descriptor into the exact npm tarball', async () => {
  const output = await mkdtemp(join(tmpdir(), 'platfolio-native-pack-'));
  const digest = 'sha256:' + 'a'.repeat(64);
  const descriptor = {
    publisherKeyId: 'ed25519-' + 'a'.repeat(43),
    targets: [{ platform: 'debian-x86_64', launcher: 'https://artifacts.example.test/installer.sh', launcherDigest: digest,
      artifact: 'https://artifacts.example.test/runner.deb', artifactDigest: digest, protocol: 'server-runner-profile-v1' }],
  };
  try {
    const version = '0.0.0-rehearsal';
    const packed = await packIntegration('server', version, '0'.repeat(40), output, descriptor);
    const bytes = await readFile(join(output, packed.file));
    const { evidence } = await inspectIntegrationTarball({ name: '@platfolio/server', version }, bytes, packed.integrity);
    assert.deepEqual(evidence.manifest.platfolioIntegration.nativeDistribution, descriptor);
    await assert.rejects(packIntegration('cloudflare', version, '0'.repeat(40), output, descriptor));
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});
