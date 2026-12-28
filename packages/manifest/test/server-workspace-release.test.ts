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
import { serverWorkspaceRelease, signServerWorkspacePayload, storeServerWorkspaceRelease, verifyPublishedWorkspaceManifest } from '../../../scripts/server-workspace-release.ts';

const profileDigest = 'sha256:' + 'a'.repeat(64);
const imageDigest = 'sha256:' + 'bc'.repeat(32);
const key = generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();

test('publishes and registers the Railway build and hub artifact origin as a signed Server workspace manifest', async t => {
  const root = mkdtempSync(join(tmpdir(), 'platfolio-server-workspace-release-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const remote = join(root, 'artifacts.git');
  execFileSync('git', ['init', '--quiet', '--bare', remote]);
  const store = { remote, readOrigin: (commit: string, path: string) => 'https://artifacts.example.test/' + commit + '/' + path };
  const candidateFile = join(root, 'candidate.json');
  const artifactOrigin = 'https://registry.example.test';
  const render = async (sourceCommit: string, registry?: string) => {
    writeFileSync(candidateFile, JSON.stringify({ schemaVersion: 1, runId: '17', runAttempt: '1', sourceCommit,
      pluginProfileDigest: profileDigest, images: Object.fromEntries(['api', 'site', 'identity'].map(service =>
        [service, { image: 'ghcr.io/platfolio-fixtures/' + service + ':sha-' + sourceCommit, digest: imageDigest }])) }));
    return renderRailwayInstaller(candidateFile, 'https://marketplace.example.test', {
      source: { image: 'postgres:17@' + imageDigest }, variables: {}, volumeMounts: { data: { mountPath: '/var/lib/postgresql/data' } },
    }, 'staging', undefined, registry);
  };
  const sourceCommit = '1'.repeat(40);
  const railway = await render(sourceCommit, artifactOrigin);
  assert.throws(() => serverWorkspaceRelease(railway, profileDigest, '2'.repeat(40)), /exact candidate/);
  const bundle = serverWorkspaceRelease(railway, profileDigest, sourceCommit);
  assert.equal(bundle.release, 'spoke-' + sourceCommit + '-' + railway.configDigest);
  assert.equal(bundle.images.database, 'postgres@' + imageDigest);
  assert.equal(bundle.images.api, bundle.pin.images?.find(image => image.service === 'api')?.repository + '@' + imageDigest);
  assert.equal(bundle.marketplaceArtifactOrigin, artifactOrigin);

  const sign = (value: Bundle) => signServerWorkspacePayload(Buffer.from(JSON.stringify(value)), key);
  assert.throws(() => sign({ ...bundle, marketplaceArtifactOrigin: artifactOrigin + '/namespace' }), /reviewed, digest-pinned/);
  const signed = sign(bundle);
  assert.throws(() => storeServerWorkspaceRelease(store, signed, [], []), /already trusted/);
  const trusted = [signed.publicKey];
  const first = storeServerWorkspaceRelease(store, signed, trusted, []);
  assert.deepEqual(first.inventory, [first.published]);
  assert.deepEqual(storeServerWorkspaceRelease(store, signed, trusted, []), first);
  assert.throws(() => storeServerWorkspaceRelease(store, sign({ ...bundle, profileDigest: imageDigest }), trusted, []),
    /different signed bytes/);

  const secondCommit = '2'.repeat(40);
  const retainedBundle = serverWorkspaceRelease(await render(secondCommit), profileDigest, secondCommit);
  assert.equal(retainedBundle.marketplaceArtifactOrigin, undefined);
  const next = storeServerWorkspaceRelease(store, sign(retainedBundle), trusted, []);
  assert.deepEqual(next.inventory, [next.published, first.published]);
  assert.notEqual(next.published.artifact, first.published.artifact);

  const retrieve = (url: string) => {
    const [, commit, path] = /^https:\/\/artifacts\.example\.test\/([a-f0-9]{40})\/(.+)$/.exec(url)!;
    return execFileSync('git', ['-C', remote, 'show', commit + ':' + path]);
  };
  assert.deepEqual(retrieve(first.published.artifact), signed.bytes);
  const spec = loadSpec(readFileSync(new URL('../../../design/openapi.yaml', import.meta.url), 'utf8'));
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

test('publication waits for the exact HTTPS bytes after temporary Raw GitHub errors', async () => {
  const artifact = 'https://raw.githubusercontent.com/platfolio-fixtures/installer/' + 'a'.repeat(40) + '/manifests/release.json';
  const bytes = Buffer.from('attested manifest envelope');
  const responses = [new Response(null, { status: 404 }), new Response(null, { status: 503 }),
    new Response(null, { status: 429 }), new Response(bytes)];
  const waits: number[] = [];
  const cachePolicies: (string | null)[] = [];
  await verifyPublishedWorkspaceManifest(artifact, bytes, async (url, options) => {
    assert.equal(url, artifact);
    assert.equal(options?.redirect, 'error');
    assert.equal(new Headers(options?.headers).has('authorization'), false);
    cachePolicies.push(new Headers(options?.headers).get('cache-control'));
    return responses.shift()!;
  }, async (milliseconds) => { waits.push(milliseconds); });
  assert.deepEqual(waits, [1000, 2000, 4000]);
  assert.deepEqual(cachePolicies, ['no-cache', 'no-cache', 'no-cache', 'no-cache']);
  assert.equal(responses.length, 0);
});

test('publication rejects different manifest bytes and reports permanent HTTPS errors', async () => {
  const artifact = 'https://raw.githubusercontent.com/platfolio-fixtures/installer/' + 'a'.repeat(40) + '/manifests/release.json';
  const bytes = Buffer.from('attested manifest envelope');
  const noRetry = async () => { assert.fail('This response must fail immediately'); };
  await assert.rejects(verifyPublishedWorkspaceManifest(artifact, bytes,
    async () => new Response('different bytes'), noRetry), /bytes do not match/);
  await assert.rejects(verifyPublishedWorkspaceManifest(artifact, bytes,
    async () => new Response(null, { status: 403, headers: { 'x-github-request-id': 'C10A:19F0:7231' } }), noRetry),
    /HTTP 403.*C10A:19F0:7231/);
});

test('publication stops after bounded HTTPS retries and reports the last response', async () => {
  const artifact = 'https://raw.githubusercontent.com/platfolio-fixtures/installer/' + 'a'.repeat(40) + '/manifests/release.json';
  const waits: number[] = [];
  await assert.rejects(verifyPublishedWorkspaceManifest(artifact, Buffer.from('attested manifest envelope'),
    async () => new Response(null, { status: 404, headers: { 'x-github-request-id': 'AB03:723A' } }),
    async (milliseconds) => { waits.push(milliseconds); }), /HTTP 404, attempts 8, GitHub request AB03:723A/);
  assert.deepEqual(waits, [1000, 2000, 4000, 8000, 16_000, 30_000, 60_000]);
});
