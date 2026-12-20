import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadSpec } from '../../api-contract/src/index.ts';
import { renderRailwayInstaller } from '../../deployments/src/hosting/railway-installer.ts';
import { fetchSpokeBundle, type Bundle } from '../../../integrations/server/src/runner/compose.ts';
import type { ServerConfig } from '../../../integrations/server/src/runner/config.ts';
import { runnerDigest } from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import { serverWorkspaceRelease, signServerWorkspacePayload, storeServerWorkspaceRelease } from '../../../scripts/server-workspace-release.ts';

const profileDigest = 'sha256:' + 'a'.repeat(64);
const imageDigest = 'sha256:' + 'bc'.repeat(32);
const key = generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();

test('publishes and registers the Railway build as a signed Server workspace manifest', async t => {
  const root = mkdtempSync(join(tmpdir(), 'platfolio-server-workspace-release-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const remote = join(root, 'artifacts.git');
  execFileSync('git', ['init', '--quiet', '--bare', remote]);
  const store = { remote, readOrigin: (commit: string, path: string) => 'https://artifacts.example.test/' + commit + '/' + path };
  const candidateFile = join(root, 'candidate.json');
  const render = async (sourceCommit: string) => {
    writeFileSync(candidateFile, JSON.stringify({ schemaVersion: 1, runId: '17', runAttempt: '1', sourceCommit,
      pluginProfileDigest: profileDigest, images: Object.fromEntries(['api', 'site', 'identity'].map(service =>
        [service, { image: 'ghcr.io/platfolio-fixtures/' + service + ':sha-' + sourceCommit, digest: imageDigest }])) }));
    return renderRailwayInstaller(candidateFile, 'https://marketplace.example.test', {
      source: { image: 'postgres:17@' + imageDigest }, variables: {}, volumeMounts: { data: { mountPath: '/var/lib/postgresql/data' } },
    });
  };
  const sourceCommit = '1'.repeat(40);
  const railway = await render(sourceCommit);
  assert.throws(() => serverWorkspaceRelease(railway, profileDigest, '2'.repeat(40)), /exact candidate/);
  const bundle = serverWorkspaceRelease(railway, profileDigest, sourceCommit);
  assert.equal(bundle.release, 'spoke-' + sourceCommit + '-' + railway.configDigest);
  assert.equal(bundle.images.database, 'postgres@' + imageDigest);
  assert.equal(bundle.images.api, bundle.pin.images?.find(image => image.service === 'api')?.repository + '@' + imageDigest);

  const sign = (value: Bundle) => signServerWorkspacePayload(Buffer.from(JSON.stringify(value)), key);
  const signed = sign(bundle);
  assert.throws(() => storeServerWorkspaceRelease(store, signed, [], []), /already trusted/);
  const trusted = [signed.publicKey];
  const first = storeServerWorkspaceRelease(store, signed, trusted, []);
  assert.deepEqual(first.inventory, [first.published]);
  assert.deepEqual(storeServerWorkspaceRelease(store, signed, trusted, []), first);
  assert.throws(() => storeServerWorkspaceRelease(store, sign({ ...bundle, profileDigest: imageDigest }), trusted, []),
    /different signed bytes/);

  const secondCommit = '2'.repeat(40);
  const next = storeServerWorkspaceRelease(store, sign(serverWorkspaceRelease(await render(secondCommit), profileDigest, secondCommit)), trusted, []);
  assert.deepEqual(next.inventory, [next.published, first.published]);
  assert.notEqual(next.published.artifact, first.published.artifact);

  const retrieve = (url: string) => {
    const [, commit, path] = /^https:\/\/artifacts\.example\.test\/([a-f0-9]{40})\/(.+)$/.exec(url)!;
    return execFileSync('git', ['-C', remote, 'show', commit + ':' + path]);
  };
  assert.deepEqual(retrieve(first.published.artifact), signed.bytes);
  const spec = loadSpec(readFileSync(new URL('../../../docs/openapi.yaml', import.meta.url), 'utf8'));
  const installer = { ...first.published, pin: bundle.pin };
  const config = { releaseKey: signed.publicKey } as ServerConfig;
  const fetchArtifact = t.mock.method(globalThis, 'fetch', async (url: URL, options: RequestInit) => {
    assert.equal(options.redirect, 'error');
    return new Response(new Uint8Array(retrieve(url.href)));
  });
  assert.deepEqual(await fetchSpokeBundle(installer, config, spec), bundle);
  assert.equal(fetchArtifact.mock.callCount(), 1);
  await assert.rejects(fetchSpokeBundle({ ...installer, installerDigest: runnerDigest('wrong bytes') }, config, spec), /digest mismatch/);
});
