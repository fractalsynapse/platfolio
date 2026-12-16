import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  fetchIntegrationPackage, inspectIntegrationTarball, integrationTarballIntegrity, IntegrationPackageUnavailable,
} from '../src/index.ts';

const identity = { name: '@platfolio-fixtures/zone', version: '1.2.3' };
const descriptor = {
  format: 1, sdk: '^1.0.0', entry: './dist/index.mjs',
  capabilities: [{ name: 'dns', targets: [{ role: 'spoke', process: 'installation-worker' }],
    permissions: [{ operation: 'read-record', resource: 'dns-zone', access: 'read' }] }],
};
const entry = 'throw new Error("package code was executed"); export default () => ({});';

async function pack(overrides: Record<string, unknown> = {}, source = entry) {
  const dir = await mkdtemp(join(tmpdir(), 'platfolio-integration-intake-'));
  try {
    await mkdir(join(dir, 'dist'));
    await writeFile(join(dir, 'dist/index.mjs'), source);
    await writeFile(join(dir, 'package.json'), JSON.stringify({
      ...identity, scripts: { preinstall: 'exit 91', postinstall: 'exit 91' },
      platfolioIntegration: descriptor, ...overrides,
    }));
    const [result] = JSON.parse(execFileSync('npm', ['pack', '--ignore-scripts', '--json'], { cwd: dir, encoding: 'utf8' })) as { filename: string }[];
    return await readFile(join(dir, result!.filename));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('reads and verifies a real packed npm release without evaluating its standalone module', async () => {
  const tarball = await pack();
  const integrity = integrationTarballIntegrity(tarball);
  const artifact = await inspectIntegrationTarball(identity, tarball, integrity);
  assert.equal(artifact.evidence.manifest.name, identity.name);
  assert.equal(artifact.evidence.integrity, integrity);
  assert.match(artifact.evidence.bundleDigest, /^sha256:[a-f0-9]{64}$/);
  assert.match(artifact.evidence.tarballDigest, /^sha256:[a-f0-9]{64}$/);
  assert.equal(Buffer.from(artifact.bundle).toString(), entry);
  tarball.fill(0);
  assert.equal(integrationTarballIntegrity(artifact.tarball), integrity);
});

test('rejects tampering, aliases, mismatched package identities, and incompatible or non-standalone entry points', async () => {
  const bytes = await pack();
  const integrity = integrationTarballIntegrity(bytes);
  await assert.rejects(inspectIntegrationTarball({ ...identity, version: 'latest' }, bytes, integrity));
  await assert.rejects(inspectIntegrationTarball({ ...identity, version: '1.2.4' }, bytes, integrity), /does not match/);
  await assert.rejects(inspectIntegrationTarball(identity, Buffer.concat([bytes, Buffer.of(0)]), integrity), /integrity/);
  const incompatible = await pack({ platfolioIntegration: { ...descriptor, sdk: '^2.0.0' } });
  await assert.rejects(inspectIntegrationTarball(identity, incompatible, integrationTarballIntegrity(incompatible)), /SDK range/);
  const imports = await pack({}, 'export default () => import("./another.mjs")');
  await assert.rejects(inspectIntegrationTarball(identity, imports, integrationTarballIntegrity(imports)), /standalone/);
});

test('keeps optional read grants on the exact registry paths and rejects off-origin artifacts', async () => {
  const bytes = await pack();
  const calls: string[] = [];
  const url = 'https://registry.npmjs.org/' + identity.name + '/-/zone-' + identity.version + '.tgz';
  const metadata = (tarball: string) => Response.json({
    ...identity, dist: { tarball, integrity: integrationTarballIntegrity(bytes) },
  });
  const result = await fetchIntegrationPackage(identity, { token: 'fixture-grant', fetch: async (input, init) => {
    calls.push(String(input));
    assert.equal(init?.redirect, 'error');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer fixture-grant');
    return calls.length === 1 ? metadata(url) : new Response(new Uint8Array(bytes));
  } });
  assert.equal(result.evidence.manifest.version, identity.version);
  assert.deepEqual(calls, [
    'https://registry.npmjs.org/' + encodeURIComponent(identity.name) + '/' + identity.version, url,
  ]);
  let count = 0;
  await assert.rejects(fetchIntegrationPackage(identity, { token: 'fixture-grant', fetch: async () => {
    count++;
    return metadata(url.replace('registry.npmjs.org', 'registry.example.net'));
  } }), /registry origin/);
  assert.equal(count, 1);
  await assert.rejects(fetchIntegrationPackage(identity, { fetch: async () => new Response(null, { status: 404 }) }),
    IntegrationPackageUnavailable);
});
