import { appendFileSync } from 'node:fs';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { installationOwnerHash } from '../apps/identity/src/installation-owner-policy.ts';
import { loadCandidatePlugins } from '../packages/kernel/src/plugin-loader.ts';
import { withHosting } from '../packages/kernel/src/hosting.ts';
import { InstallationLaunchInputSchema } from '../packages/contracts/src/installation-provider.ts';
import { readReleaseCandidate, resolveCheckoutCandidate } from '../packages/manifest/src/platform-candidate.ts';
import { githubInstallationJournal, installationReviewDigest, readCiSpokeInputs } from '../packages/workspaces/src/github-installation-journal.ts';
import { readCiInstallationSnapshot, runCiSpokeOperation } from '../packages/workspaces/src/ci-spoke-operation.ts';

import { railwaySpokeCiProvider } from '../packages/deployments/src/hosting/railway-spoke-ci.ts';
import { verifyDeployedInstallation } from '../packages/workspaces/src/verify-deployed-installation.ts';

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
  const [environment, candidatePath, tag] = process.argv.slice(2);
  if (!candidatePath || (environment !== 'staging' && environment !== 'production') ||
      (environment === 'production' && !tag) || (environment === 'staging' && tag)) {
    throw new Error('Select staging or an exact stable production release.');
  }
  const candidateFile = resolve(candidatePath);
  const { sourceCommit, releaseTag, pluginProfileDigest } = resolveCheckoutCandidate(candidateFile, process.cwd(), tag);
  const plugins = await loadCandidatePlugins('spoke', pluginProfileDigest);
  const ref = environment === 'staging' ? 'refs/heads/staging' : 'refs/tags/' + tag;
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.GITHUB_EVENT_NAME !== 'push' ||
      env('GITHUB_REF') !== ref || env('GITHUB_SHA') !== sourceCommit ||
      (tag && !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(tag))) {
    throw new Error('Use the exact GitHub Actions staging checkout or an approved stable release tag.');
  }
  const repository = env('GITHUB_REPOSITORY');
  const candidate = readReleaseCandidate(candidateFile);
  if (Object.entries(candidate.images).some(([service, { image }]) =>
      image !== 'ghcr.io/' + repository.toLowerCase() + '-' + (service === 'api' ? 'control-plane' : service) + ':sha-' + sourceCommit)) {
    throw new Error('Use the image candidate built by this repository.');
  }
  const selected = readCiSpokeInputs(process.env);
  const { workspaceId } = selected;
  const provider = await railwaySpokeCiProvider({
    workspaceId, name: selected.name, team: selected.team, environment, candidateFile, revision: sourceCommit, releaseTag,
    marketplace: selected.marketplace, token: env('RAILWAY_TOKEN'), templateCode: env('PLATFOLIO_RAILWAY_INSTALL_TEMPLATE'),
  });
  const { placement } = provider;
  await withHosting({ provider: provider.id, infrastructure: [], installationDeployment: { providers: [provider.plugin, ...plugins.installation] } },
    async ({ infra }) => {
    const commit = env('GITHUB_SHA');
    const installation = infra.installation(provider.id);
    if (!installation?.bindWorkspace) throw new Error('The selected provider cannot bind this workspace');
    const authorization = await installation.bindWorkspace(env('RAILWAY_TOKEN'), workspaceId);
    const journalFor = (placement: 'staging' | 'production') => githubInstallationJournal({
      repository, commit, token: env('GH_TOKEN'),
      target: workspaceId + '/' + selected.name + (placement === 'staging' ? '/staging' : ''),
      validate: readCiInstallationSnapshot,
    });
    const journal = journalFor(environment);
    const sibling = (await journalFor(environment === 'staging' ? 'production' : 'staging').latest())?.payload;
    const review: Parameters<typeof runCiSpokeOperation>[0]['review'] = { ...selected, environment, tag: releaseTag,
      githubEnvironment: env('PLATFOLIO_DEPLOY_GITHUB_ENVIRONMENT'),
      workflowRevision: commit, ...placement };
    const current = await journal.latest();
    const matches = current?.sha === commit &&
      installationReviewDigest(current.payload.review) === installationReviewDigest(review);
    if (current?.payload.state === 'applying' && !matches) {
      throw new Error('Rerun the originally submitted deployment with its exact image candidate before applying another revision.');
    }
    const operation = {
      commit, review, journal, authorization, ...(sibling ? { sibling } : {}),
      async step(label: string, state: string) { process.stdout.write(state + ' ' + label + '\n'); },
      verifyProjectAbsent: provider.verifyProjectAbsent,
      async launchCredentials() {
        const owner = InstallationLaunchInputSchema.parse({ workspaceId, name: selected.name,
          environments: [environment], ownerEmail: env('PLATFOLIO_INSTALL_OWNER_EMAIL'),
          ...bootstrapVerifier(env('PLATFOLIO_INSTALL_OWNER_PASSWORD')) });
        return { ...owner, identityAdministrator: bootstrapVerifier(env('KC_BOOTSTRAP_ADMIN_PASSWORD')) };
      },
    };
    const planned = matches && current ? current.payload : await runCiSpokeOperation({ ...operation, command: 'plan' });
    const lines = [
      '## Platfolio spoke · ' + environment, '', 'Project: ' + planned.review.name,
      'Railway workspace: ' + planned.review.workspaceId, 'GitHub environment: ' + planned.review.githubEnvironment,
      'Candidate: ' + (releaseTag ?? sourceCommit.slice(0, 8)),
      selected.marketplace ? 'Marketplace: optional pairing with ' + selected.marketplace.site : 'Marketplace: isolated',
      'Review ID: `' + planned.reviewId + '`', 'Recipe digest: `' + planned.review.recipeDigest + '`', '',
      planned.action === 'update' ? 'Update this environment in place and verify retained resources.' :
        planned.siblingEnvironment ? 'Add the selected environment to the existing project.' :
          'Create one project with the selected environment.', '',
      '### Exact images', '',
      ...placement.images.map(({ service, repository, digest }) => '- ' + service + ' · `' + repository + '@' + digest + '`'),
      '', '### Persistent storage', '', ...placement.mounts.map(({ service, path }) => '- ' + service + ' · `' + path + '`'), '',
    ];
    const summary = env('GITHUB_STEP_SUMMARY');
    appendFileSync(summary, lines.join('\n') + '\n');
    const result = await runCiSpokeOperation({ ...operation,
      command: planned.state === 'applying' ? 'resume' : 'apply', expectedReview: planned.reviewId });
    if (!result.origins) throw new Error('The installation has no verified service addresses.');
    await verifyDeployedInstallation({ origins: result.origins, commit: sourceCommit, pluginProfileDigest: plugins.digest, role: 'private', releaseTag });
    appendFileSync(summary, 'Private workspace: ' + result.origins.site +
      '\nSign in with the installation owner to continue setup.\n');
  });
}

run().catch((error: unknown) => {
  const failure = error instanceof Error ? error.message : 'The spoke installation could not finish.';
  const sanitized = [process.env.RAILWAY_TOKEN, process.env.PLATFOLIO_INSTALL_OWNER_PASSWORD,
    process.env.KC_BOOTSTRAP_ADMIN_PASSWORD].reduce<string>((detail, value) => value ? detail.replaceAll(value, '[redacted]') : detail, failure);
  process.stderr.write(sanitized + '\n');
  process.exitCode = 1;
});
