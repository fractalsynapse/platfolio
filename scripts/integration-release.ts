import { execFileSync, spawnSync } from 'node:child_process';
import { access, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { approvedProductContribution, readProductContract } from '../packages/api-contract/src/product.ts';
import { serverNativeDistribution } from '../packages/contracts/src/runtime-integration.ts';
import {
  IntegrationPackageUnavailable, inspectIntegrationTarball, integrationTarballIntegrity, officialIntegrations,
  readPublishedVersions, selectIntegrationReleases, stableIntegrationVersion,
  type IntegrationReleaseSelection, type OfficialIntegration,
} from '../packages/integration-marketplace/src/index.ts';

const registry = 'https://registry.npmjs.org';
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();

interface PackedRelease {
  file: string;
  integrity: string;
  tarballDigest: string;
  bundleDigest: string;
}

interface Candidate {
  tag: string;
  commit: string;
  releases: Array<IntegrationReleaseSelection & { packed?: PackedRelease }>;
}

export async function packIntegration(integration: OfficialIntegration, version: string, commit: string, output: string, nativeDescriptor?: unknown): Promise<PackedRelease> {
  const source = resolve('integrations', integration);
  const workspace = await mkdtemp(join(tmpdir(), 'platfolio-integration-pack-'));
  const destination = join(workspace, 'package');
  const clean = join(workspace, 'consumer');
  try {
    await Promise.all([mkdir(join(destination, 'dist'), { recursive: true }), mkdir(clean)]);
    const name = '@platfolio/' + integration;
    const { private: _, dependencies, devDependencies: _dev, scripts: _scripts, ...manifest } = JSON.parse(await readFile(join(source, 'package.json'), 'utf8'));
    if (manifest.name !== name) throw new Error('Unexpected integration package name');
    if (nativeDescriptor !== undefined) {
      if (integration !== 'server') throw new Error('Native runner distribution is supported by the Server packer');
      manifest.platfolioIntegration.nativeDistribution = serverNativeDistribution.parse(nativeDescriptor);
    }
    if (integration === 'server') {
      const distribution = serverNativeDistribution.safeParse(manifest.platfolioIntegration.nativeDistribution);
      if (stableIntegrationVersion.safeParse(version).success && !distribution.success) throw distribution.error;
      if (distribution.data?.proxyImage) {
        const [openapi, sitemap, mcp] = await Promise.all(
          ['openapi', 'sitemap', 'mcp'].map(file => readFile(resolve('design', file + '.yaml'), 'utf8')));
        const contribution = approvedProductContribution(readProductContract({ openapi: openapi!, sitemap: sitemap!, mcp: mcp! }), name);
        if (!contribution) throw new Error('The Server package has no approved product contribution');
        manifest.platfolioIntegration.productContribution = contribution;
      }
    }
    await Promise.all([
      build({
        entryPoints: { index: join(source, 'src/index.ts') },
        outdir: join(destination, 'dist'),
        outExtension: { '.js': '.mjs' },
        format: 'esm', platform: 'node', target: 'node22', bundle: true,
        legalComments: 'linked',
        // Keep the plain require used by some bundled CommonJS dependencies compatible with ESM.
        banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
      }),
      writeFile(join(destination, 'package.json'), JSON.stringify({ ...manifest, version, gitHead: commit }, null, 2) + '\n'),
      writeFile(join(clean, 'package.json'), JSON.stringify({ name: 'integration-conformance', private: true, type: 'module' })),
      copyFile(join(source, 'README.md'), join(destination, 'README.md')),
      copyFile(join(source, 'CHANGELOG.md'), join(destination, 'CHANGELOG.md')),
      copyFile('LICENSE', join(destination, 'LICENSE')),
    ]);
    if (dependencies && Object.keys(dependencies).some(key => key.startsWith('@platfolio/'))) {
      throw new Error('Published integrations require a standalone bundle');
    }
    const [{ filename: file }] = JSON.parse(execFileSync('npm', [
      'pack', '--ignore-scripts', '--json', '--pack-destination', output,
    ], { cwd: destination, encoding: 'utf8' }));
    const path = join(output, file);
    const bytes = await readFile(path);
    const integrity = integrationTarballIntegrity(bytes);
    const { evidence } = await inspectIntegrationTarball({ name, version }, bytes, integrity);
    execFileSync('npm', ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock', path], { cwd: clean });
    await access(join(clean, 'node_modules', name, 'CHANGELOG.md'));
    const capabilities = evidence.manifest.platfolioIntegration.capabilities.map(capability => capability.name).sort();
    execFileSync(process.execPath, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      import factory from ${JSON.stringify(name)};
      assert.equal(typeof factory, 'function');
      const bindings = await factory();
      assert.deepEqual(Object.keys(bindings).sort(), ${JSON.stringify(capabilities)});
      for (const binding of Object.values(bindings)) assert.ok(binding && typeof binding === 'object');
    `], { cwd: clean, timeout: 15_000 });
    return { file, integrity, tarballDigest: evidence.tarballDigest, bundleDigest: evidence.bundleDigest };
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}

function gitDifference(args: string[]): boolean {
  const result = spawnSync('git', args, { stdio: 'inherit' });
  if (result.status !== 0 && result.status !== 1) throw result.error ?? new Error('Git comparison failed');
  return result.status === 1;
}

async function prepare(tag: string, output: string, rehearsal: boolean) {
  const commit = git('rev-parse', 'HEAD');
  if (!rehearsal && git('rev-parse', '--verify', 'refs/tags/' + tag + '^{commit}') !== commit) {
    throw new Error('The integration build must run on the exact repository tag');
  }
  const selections = await selectTaggedReleases(tag, commit);
  const candidate: Candidate = { tag, commit, releases: [] };
  const descriptorPath = process.env.PLATFOLIO_SERVER_RUNNER_NATIVE_DESCRIPTOR;
  const descriptor: unknown = descriptorPath ? JSON.parse(await readFile(descriptorPath, 'utf8')) : undefined;
  for (const selection of selections) {
    const packed = rehearsal || selection.action !== 'skip'
      ? await packIntegration(selection.integration, rehearsal ? '0.0.0-rehearsal' : tag, commit, output,
        selection.integration === 'server' ? descriptor : undefined) : undefined;
    if (selection.publishedIntegrity && packed?.integrity !== selection.publishedIntegrity) {
      throw new Error(`Existing registry integrity differs for ${selection.name}@${tag}`);
    }
    candidate.releases.push({ ...selection, ...(packed ? { packed } : {}) });
  }
  await writeFile(join(output, 'candidate.json'), JSON.stringify(candidate, null, 2) + '\n');
}

function selectTaggedReleases(tag: string, commit: string) {
  return selectIntegrationReleases(tag, {
    versions: name => readPublishedVersions(name),
    isAncestor: previous => !gitDifference(['merge-base', '--is-ancestor', 'refs/tags/' + previous, commit]),
    directoryChanged: (previous, candidate, directory) => gitDifference([
      'diff', '--quiet', 'refs/tags/' + previous, 'refs/tags/' + candidate, '--', directory,
    ]),
  });

}

async function publish(tag: string, output: string) {
  stableIntegrationVersion.parse(tag);
  const candidate: Candidate = JSON.parse(await readFile(join(output, 'candidate.json'), 'utf8'));
  if (candidate.tag !== tag || candidate.commit !== git('rev-parse', 'HEAD')) throw new Error('Release candidate tag or commit differs');
  const current = await selectTaggedReleases(tag, candidate.commit);
  const receipts = [];
  for (const integration of officialIntegrations) {
    const release = candidate.releases.find(entry => entry.integration === integration);
    if (!release || release.version !== tag || release.name !== '@platfolio/' + integration) throw new Error('Incomplete release candidate');
    if (release.action === 'skip') continue;
    if (current.find(entry => entry.integration === integration)?.action === 'skip') {
      throw new Error('Release selection changed for ' + release.name);
    }
    const file = 'platfolio-' + integration + '-' + tag + '.tgz';
    if (release.packed?.file !== file) throw new Error('Missing release tarball');
    const path = join(output, file);
    await inspectIntegrationTarball({ name: release.name, version: tag }, await readFile(path), release.packed.integrity);
    const published = await readPublishedVersions(release.name).catch(error => {
      if (error instanceof IntegrationPackageUnavailable) return [];
      throw error;
    });
    const existing = published.find(entry => entry.version === tag);
    if (existing) {
      if (existing.integrity !== release.packed.integrity) throw new Error('Existing registry bytes differ for ' + release.name);
      receipts.push({ ...existing, name: release.name, status: 'already_published' });
    } else if (!published.length) {
      receipts.push({ name: release.name, version: tag, status: 'requires_first_publish' });
    } else {
      const receipt: unknown = JSON.parse(execFileSync('npm', [
        'publish', path, '--registry', registry, '--access', 'public', '--tag', 'latest', '--provenance', '--ignore-scripts', '--json',
      ], { encoding: 'utf8' }));
      receipts.push({ name: release.name, version: tag, status: 'published', receipt });
    }
    await writeFile(join(output, 'receipts.json'), JSON.stringify(receipts, null, 2) + '\n');
  }
  await writeFile(join(output, 'receipts.json'), JSON.stringify(receipts, null, 2) + '\n');
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [, , command, tag, directory] = process.argv;
  if (!tag || !directory) throw new Error('Usage: integration-release <prepare|rehearse|publish> <tag> <directory>');
  const output = resolve(directory);
  await mkdir(output, { recursive: true });
  if (command === 'prepare' || command === 'rehearse') await prepare(tag, output, command === 'rehearse');
  else if (command === 'publish') await publish(tag, output);
  else throw new Error('Unknown integration release command');
}
