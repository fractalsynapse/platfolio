import { appendFileSync, readFileSync } from 'node:fs';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';
import { installationOwnerHash } from '../apps/identity/src/installation-owner-policy.ts';
import { createKernel, disposeKernel } from '../packages/kernel/src/index.ts';
import { CONTRACT_VERSION } from '../packages/contracts/src/index.ts';
import { InstallationLaunchInputSchema } from '../packages/contracts/src/installation-provider.ts';
import { inspectRailwayInstaller, railwayInstallationAccess } from '../packages/contracts/src/railway-installation.ts';
import { readRailwayTemplate } from '../packages/contracts/src/railway-template.ts';
import { listRailwayProjects } from '../packages/contracts/src/railway-project.ts';
import { HttpRailwayTransport } from '../packages/contracts/src/railway-transport.ts';
import { workspaceRailwayHostnames } from '../packages/contracts/src/railway-installation-addresses.ts';
import { readReleaseCandidate, resolveCheckoutCandidate } from './platform-candidate.ts';
import { managedInstallerDatabase, renderRailwayInstaller } from './render-railway-installer.ts';
import { githubInstallationJournal, readCiSpokeInputs } from './github-installation-journal.ts';
import { readCiInstallationSnapshot, runCiSpokeOperation } from './ci-spoke-operation.ts';

const env = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error('Set ' + name + ' before running the spoke workflow.');
  return value;
};

function bootstrapVerifier(password: string) {
  if (password.length < 16) throw new Error('Use a temporary password of at least 16 characters for initial sign-in.');
  const { saltBytes, iterations, bits } = installationOwnerHash;
  const salt = randomBytes(saltBytes);
  return { salt: salt.toString('base64'), verifier: pbkdf2Sync(password, salt, iterations, bits / 8, 'sha256').toString('base64') };
}

async function run() {
  const [command, tag, candidatePath, releasePath, settingsPath, reviewId] = process.argv.slice(2);
  if ((command !== 'plan' && command !== 'apply' && command !== 'resume') ||
      !tag || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(tag) ||
      !candidatePath || !releasePath || !settingsPath) {
    throw new Error('Choose Plan, Apply, or Resume and an exact stable release tag.');
  }
  if (process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch' || !env('GITHUB_REF').startsWith('refs/heads/') ||
      env('GITHUB_REF_PROTECTED') !== 'true') {
    throw new Error('Dispatch the spoke installation from a protected GitHub branch.');
  }
  const release = resolve(releasePath);
  const candidateFile = resolve(candidatePath);
  const { sourceCommit } = resolveCheckoutCandidate(candidateFile, release, tag);
  const candidate = readReleaseCandidate(candidateFile);
  if (Object.values(candidate.images).some(({ image }) => !image.startsWith('ghcr.io/fractalsynapse/'))) {
    throw new Error('Use the official Platfolio release images.');
  }
  const selected = readCiSpokeInputs(readFileSync(settingsPath, 'utf8'));
  const named = workspaceRailwayHostnames(selected.team, selected.name, 'production');
  if (!named) throw new Error('Choose shorter team and project slugs for the generated Railway addresses.');
  const { workspaceId } = selected;
  const token = env('RAILWAY_TOKEN');
  const transport = new HttpRailwayTransport();
  const access = { transport, credential: { kind: 'workspace' as const, token } };
  const templateCode = env('PLATFOLIO_RAILWAY_INSTALL_TEMPLATE');
  const [database, template] = await Promise.all([managedInstallerDatabase(access), readRailwayTemplate(access, templateCode)]);
  if (!template.id) throw new Error('Railway did not verify the installation template.');
  const { serializedConfig, configDigest } = await renderRailwayInstaller(candidateFile, selected.marketplace?.api, database, 'staging',
    undefined, selected.marketplace?.registry, { compose: readFileSync(join(release, 'compose.yaml'), 'utf8'),
      hosting: readFileSync(join(release, '.platfolio', 'hosting.yaml'), 'utf8') },
    { releaseTag: tag, ...(selected.marketplace ? { pairing: { site: selected.marketplace.site, workspaceName: selected.name } } : {}) });
  const config = { revision: sourceCommit, templateDigest: configDigest, installer: serializedConfig,
    templateCode, templateId: template.id, clientId: '', callback: '' };
  const images = inspectRailwayInstaller(config);
  if (!images) throw new Error('Could not verify the pinned spoke images.');
  const mounts = Object.values(serializedConfig.services).flatMap(({ name, volumeMounts }) =>
    Object.values((volumeMounts ?? {}) as Record<string, { mountPath: string }>).map(({ mountPath }) => ({ service: String(name), path: mountPath })));
  const kernel = await createKernel({ requiredServices: ['installationDeployment'], installationDeployment: {
    providers: [(reconciler) => {
      const bind = railwayInstallationAccess(config, fetch, transport, undefined, reconciler);
      return { id: 'railway', contract: CONTRACT_VERSION, bindWorkspace: (token, scope) => bind(token, undefined, scope) };
    }],
  } });
  try {
    const commit = env('GITHUB_SHA');
    const authorization = await kernel.installationDeployment.forProvider('railway')!.bindWorkspace!(token, workspaceId);
    const journal = githubInstallationJournal({ repository: env('GITHUB_REPOSITORY'), commit, token: env('GH_TOKEN'),
      target: workspaceId + '/' + selected.name, validate: readCiInstallationSnapshot });
    const result = await runCiSpokeOperation({ command, ...(reviewId ? { expectedReview: reviewId } : {}), commit,
      review: { ...selected, tag, githubEnvironment: env('SPOKE_GITHUB_ENVIRONMENT'), workflowRevision: env('PLATFOLIO_WORKFLOW_REVISION'), recipeDigest: configDigest,
        templateId: template.id, images, mounts },
      journal, authorization,
      async step(label, state) { process.stdout.write(state + ' ' + label + '\n'); },
      async verifyProjectAbsent() {
        if ((await listRailwayProjects(access, workspaceId)).some(({ name }) => name === selected.name)) {
          throw new Error('A project with this name already exists. Choose its original CI repository or a different name.');
        }
      },
      async launchCredentials() {
        const owner = InstallationLaunchInputSchema.parse({ workspaceId, name: selected.name,
          environments: ['production'], ownerEmail: env('PLATFOLIO_INSTALL_OWNER_EMAIL'),
          ...bootstrapVerifier(env('PLATFOLIO_INSTALL_OWNER_PASSWORD')) });
        return { ...owner, identityAdministrator: bootstrapVerifier(env('KC_BOOTSTRAP_ADMIN_PASSWORD')) };
      },
    });
    const lines = [
      '## Platfolio spoke · production', '', 'Project: ' + result.review.name,
      'Railway workspace: ' + result.review.workspaceId, 'GitHub environment: ' + result.review.githubEnvironment,
      'Release: ' + result.review.tag,
      selected.marketplace ? 'Marketplace: optional pairing with ' + selected.marketplace.site : 'Marketplace: isolated',
      'Review ID: `' + result.reviewId + '`', 'Recipe digest: `' + result.review.recipeDigest + '`', '',
      result.action === 'launch' ? 'Create one project with one production environment.' :
        'Update the existing project in place, retaining its services, domains and storage.',
      '', '### Exact images', '',
      ...images.map(({ service, repository, digest }) => '- ' + service + ' · `' + repository + '@' + digest + '`'),
      '', '### Persistent storage', '', ...mounts.map(({ service, path }) => '- ' + service + ' · `' + path + '`'),
      '', ...(result.origins ? ['Private workspace: ' + result.origins.site,
        'Sign in with the CI owner email and initial password, then finish guided setup.'] :
        ['Dispatch Apply with this review ID. If the provider already received a submission, dispatch Resume.']), '',
    ];
    appendFileSync(env('GITHUB_STEP_SUMMARY'), lines.join('\n'));
  } finally {
    await disposeKernel(kernel);
  }
}

run().catch((error: unknown) => {
  process.stderr.write((error instanceof Error ? error.message : 'The spoke installation could not finish.') + '\n');
  process.exitCode = 1;
});
