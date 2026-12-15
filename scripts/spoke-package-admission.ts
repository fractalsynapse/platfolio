import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { PostgresStore } from '../packages/contracts/src/postgres-store.ts';
import { SpokePackageAdmission, SpokePackageArtifact } from '../packages/contracts/src/spoke-package-catalog.ts';
import { parseSourceImage } from '../packages/deployments/src/artifacts/customer-source-images.ts';
import { verifyMarketplaceImage } from '../packages/deployments/src/artifacts/marketplace-image-verification.ts';
import { digestBytes, digestJson, readPluginSnapshot } from '../packages/kernel/src/plugin-loader.ts';
import { readReleaseCandidate } from '../packages/manifest/src/platform-candidate.ts';
import { admittedSpokePackage } from '../packages/workspaces/src/spoke-packages.ts';

const { positionals, values } = parseArgs({ args: process.argv.slice(2).filter((arg) => arg !== '--'), allowPositionals: true, options: {
  artifact: { type: 'string' }, installer: { type: 'string' }, candidate: { type: 'string' },
  repository: { type: 'string' }, workflow: { type: 'string' }, tag: { type: 'string' },
  'attestation-bundle': { type: 'string' }, 'trusted-root': { type: 'string' },
  team: { type: 'string' }, operator: { type: 'string' }, name: { type: 'string' }, release: { type: 'string' },
} });
const [command] = positionals;

function required(name: keyof typeof values) {
  const value = values[name]?.trim();
  if (!value) throw new Error('Supply --' + name);
  return value;
}

function prepare() {
  const rendered = JSON.parse(readFileSync(required('installer'), 'utf8')) as {
    serializedConfig: unknown; configDigest: string; sourceCommit: string;
  };
  const candidate = readReleaseCandidate(required('candidate'));
  const snapshot = readPluginSnapshot();
  const profileDigest = digestJson(snapshot.lock);
  if (profileDigest !== candidate.pluginProfileDigest || candidate.sourceCommit !== rendered.sourceCommit) {
    throw new Error('Use the checked-out plugin lock and installer from the exact CI candidate');
  }
  const plugins = new Map<string, { id: string; version: string }>();
  for (const { manifest, selection } of snapshot.lock.plugins) {
    if (!selection.roles.includes('spoke')) continue;
    const { id } = manifest.platfolio;
    plugins.set(id, { id, version: manifest.version });
  }
  const artifact = SpokePackageArtifact.parse({
    schemaVersion: 1, releaseTag: required('tag'), sourceCommit: candidate.sourceCommit, profileDigest,
    recipeDigest: 'sha256:' + rendered.configDigest, plugins: [...plugins.values()], installer: rendered.serializedConfig,
  });
  const { recipe } = admittedSpokePackage(SpokePackageAdmission.parse({
    artifact, artifactDigest: digestJson(artifact), repository: required('repository'),
    signerWorkflow: required('workflow'), displayName: required('name'),
  }));
  for (const [role, pin] of Object.entries(candidate.images)) {
    if (!recipe.images.some(({ service, repository, digest }) => service === role && repository === pin.image && digest === pin.digest)) {
      throw new Error('The installer does not use the CI image for ' + role);
    }
  }
  if (!['site', 'api', 'identity'].every((role) => Object.hasOwn(candidate.images, role))) {
    throw new Error('The candidate must include Site, API, and Identity');
  }
  process.stdout.write(JSON.stringify(artifact, null, 2) + '\n');
}

async function admit(store: PostgresStore, teamId: string, actor: string) {
  const bytes = readFileSync(required('artifact'));
  if (bytes.byteLength > 512 * 1024) throw new Error('The installer artifact is too large');
  const admission = SpokePackageAdmission.parse({
    artifact: JSON.parse(bytes.toString('utf8')), artifactDigest: digestBytes(bytes),
    repository: required('repository'), signerWorkflow: required('workflow'), displayName: required('name'),
  });
  const { release, recipe } = admittedSpokePackage(admission);
  const { releaseTag, sourceCommit } = admission.artifact;
  const bundle = values['attestation-bundle'];
  const trustedRoot = values['trusted-root'];
  if (Boolean(bundle) !== Boolean(trustedRoot)) throw new Error('Supply both the attestation bundle and the trusted root for offline verification');
  const verification = bundle && trustedRoot ? ['--bundle', bundle, '--custom-trusted-root', trustedRoot] : [];
  const directory = mkdtempSync(join(tmpdir(), 'platfolio-spoke-package-'));
  try {
    const artifact = join(directory, 'spoke-package.json');
    writeFileSync(artifact, bytes, { mode: 0o600 });
    const verified = execFileSync('gh', ['attestation', 'verify', artifact, '--repo', admission.repository,
      '--signer-workflow', admission.signerWorkflow, '--source-ref', 'refs/tags/' + releaseTag,
      '--source-digest', sourceCommit, '--deny-self-hosted-runners', '--format', 'json', ...verification],
    { stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000 });
    const result: unknown = JSON.parse(verified.toString('utf8'));
    if (!Array.isArray(result) || !result.length) throw new Error('No matching build attestation was verified');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  await Promise.all(recipe.images.map(({ repository, digest }) => {
    const parsed = parseSourceImage(repository + '@' + digest);
    if (!parsed) throw new Error('The attested recipe has an invalid image reference');
    return verifyMarketplaceImage(parsed.repository + ':' + parsed.tag + '@' + digest);
  }));
  const changed = await store.spokePackages.admit(teamId, release.id, actor, admission);
  console.log(JSON.stringify({ changed, releaseId: release.id, buildEvidence: release.buildEvidence }));
}

async function run() {
  if (command === 'prepare') { prepare(); return; }
  if (command !== 'admit' && command !== 'withdraw') {
    throw new Error('Choose prepare, admit, or withdraw');
  }
  const team = required('team');
  const actor = required('operator');
  if (actor.length > 200) throw new Error('Use a short operator identity');
  const connectionString = process.env.PLATFOLIO_DB_URL;
  if (!connectionString) throw new Error('Set PLATFOLIO_DB_URL for the intended hub database');
  const schema = process.env.PLATFOLIO_DB_SCHEMA;
  if (schema && !/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error('Use a valid hub database schema');
  const store = new PostgresStore({ connectionString, ...(schema ? { schema } : {}) });
  try {
    if (!(await store.getTeam(team)).ok) throw new Error('The selected team is missing from this installation');
    if (command === 'admit') await admit(store, team, actor);
    else console.log(JSON.stringify({ changed: await store.spokePackages.withdraw(team, required('release'), actor) }));
  } finally {
    await store.close();
  }
}
await run().catch((error: unknown) => {
  // Child output can contain environment or registry credential details. Show the stage without dumping it.
  console.error(error instanceof Error && 'status' in error ? 'GitHub could not verify this exact artifact and workflow.' :
    error instanceof Error && !('code' in error) ? error.message : 'The package operation could not finish.');
  process.exitCode = 1;
});
