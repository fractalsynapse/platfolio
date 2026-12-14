import { randomUUID } from 'node:crypto';
import { installationPublicServices, type InstallationAuthorization, type InstallationCheckpointObserver,
  type InstallationLaunchInput, type InstallationPublicOrigins, type InstallationRecovery,
  type InstallationTarget, type IdentityBootstrapVerifier } from '../packages/contracts/src/installation-provider.ts';
import { installationReviewDigest } from './github-installation-journal.ts';

type InstallationReview = {
  workspaceId: string;
  name: string;
  team: string;
  tag: string;
  workflowRevision: string;
  githubEnvironment: string;
  marketplace?: { api: string; registry: string; site: string };
  recipeDigest: string;
  templateId: string;
  images: readonly { service: string; repository: string; digest: string }[];
  mounts: readonly { service: string; path: string }[];
};

export type CiInstallationSnapshot = {
  reviewId: string;
  installationId: string;
  review: InstallationReview;
  state: 'review' | 'applying' | 'ready';
  action: 'launch' | 'update';
  projectId?: string;
  createSubmitted: boolean;
  placementSubmitted: boolean;
  origins?: InstallationPublicOrigins;
  inventoryDigest?: string;
  placementDigest?: string;
};

const production = 'production' as const;
const uuid = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value);

export function readCiInstallationSnapshot(value: unknown): CiInstallationSnapshot {
  const row = value as CiInstallationSnapshot;
  const origins = row?.origins;
  const safePublicOrigin = (origin: unknown) => typeof origin === 'string' && /^https:\/\/[a-z0-9-]+\.up\.railway\.app$/.test(origin);
  if (!row || !uuid(row.reviewId) || !uuid(row.installationId) ||
      (row.projectId !== undefined && !uuid(row.projectId)) ||
      !['review', 'applying', 'ready'].includes(row.state) || !['launch', 'update'].includes(row.action) ||
      typeof row.createSubmitted !== 'boolean' || typeof row.placementSubmitted !== 'boolean' ||
      (row.placementSubmitted && !row.projectId) || (row.action === 'update' && !row.projectId) ||
      (row.state === 'ready' && (!row.projectId || !origins)) ||
      (origins && !installationPublicServices.every((name) => safePublicOrigin(origins[name]))) ||
      !row.review || !Array.isArray(row.review.images) || !Array.isArray(row.review.mounts) ||
      !/^[a-f0-9]{64}$/.test(row.review.recipeDigest) ||
      (row.action === 'update' && (!/^sha256:[a-f0-9]{64}$/.test(row.inventoryDigest ?? '') ||
        !/^sha256:[a-f0-9]{64}$/.test(row.placementDigest ?? '')))) {
    throw new Error('The installation journal contains an invalid checkpoint.');
  }
  return row;
}

type Journal = {
  latest(): Promise<{ sha: string; payload: CiInstallationSnapshot } | undefined>;
  save(entry: CiInstallationSnapshot): Promise<number>;
};

function target(row: CiInstallationSnapshot): InstallationTarget {
  return { id: row.installationId, projectId: row.projectId!, name: row.review.name, workspaceId: row.review.workspaceId,
    requested: [production] };
}

export async function runCiSpokeOperation(options: {
  command: 'plan' | 'apply' | 'resume';
  expectedReview?: string;
  commit: string;
  review: InstallationReview;
  journal: Journal;
  authorization: InstallationAuthorization;
  launchCredentials(): Promise<Pick<InstallationLaunchInput, 'ownerEmail' | 'verifier' | 'salt'> & {
    identityAdministrator: IdentityBootstrapVerifier;
  }>;
  step: InstallationCheckpointObserver['step'];
  verifyProjectAbsent(): Promise<void>;
}) {
  const { command, expectedReview, commit, review, journal, authorization, step } = options;
  const { recover, maintain, inspectRemoval } = authorization;
  if (!recover || !maintain || !inspectRemoval || !authorization.workspaces.some(({ id }) => id === review.workspaceId)) {
    throw new Error('Authorize the selected Railway workspace before continuing.');
  }
  const latest = await journal.latest();
  const prior = latest?.payload;
  if (command === 'plan') {
    if (prior?.state === 'applying') throw new Error('Resume the submitted review before planning another release.');
    const updating = prior?.state === 'ready' || prior?.action === 'update';
    if (updating && prior?.review.marketplace &&
        installationReviewDigest(prior.review.marketplace) !== installationReviewDigest(review.marketplace ?? null)) {
      throw new Error('The marketplace target changed. Keep the original hub origins for this upgrade.');
    }
    const inventory = updating ? await inspectRemoval(target(prior!)) : undefined;
    if (updating && !inventory?.placementDigest) throw new Error('Could not verify the installed service, storage and domain identities.');
    if (!updating) await options.verifyProjectAbsent();
    const snapshot: CiInstallationSnapshot = {
      reviewId: randomUUID(), installationId: prior?.installationId ?? randomUUID(), review, state: 'review',
      action: updating ? 'update' : 'launch', createSubmitted: updating, placementSubmitted: updating,
      ...(updating ? { projectId: prior!.projectId!, inventoryDigest: inventory!.digest, placementDigest: inventory!.placementDigest! } : {}),
    };
    await journal.save(snapshot);
    return snapshot;
  }
  if (!prior || latest.sha !== commit || expectedReview !== prior.reviewId ||
      installationReviewDigest(review) !== installationReviewDigest(prior.review)) {
    throw new Error('Use the exact review ID, configuration, revision and release from the plan.');
  }
  if (prior.state === 'ready') return prior;
  if (prior.state !== 'review' && command !== 'resume') {
    throw new Error('This operation was already submitted. Choose Resume with the same review ID.');
  }
  if (prior.action === 'update') {
    const installed = await inspectRemoval(target(prior));
    if (installed.placementDigest !== prior.placementDigest ||
        (prior.state === 'review' && installed.digest !== prior.inventoryDigest)) {
      throw new Error('The installed resources changed after review. Check the original placement before continuing.');
    }
  }
  const credentials = prior.action === 'launch' && !prior.placementSubmitted ? await options.launchCredentials() : undefined;
  const row: CiInstallationSnapshot = { ...prior, state: 'applying' };
  const save = async (patch?: Partial<CiInstallationSnapshot>) => {
    const checkpoint = { ...row, ...patch };
    await journal.save(checkpoint);
    Object.assign(row, checkpoint);
  };
  await save();
  let origins: InstallationPublicOrigins | undefined;
  const observe: InstallationCheckpointObserver = {
    step, async project(projectId) { await save({ projectId }); },
    async environment() {},
    async addresses(_environment, verified) { origins = verified; },
  };
  if (prior.action === 'update') {
    await maintain(target(row), { action: 'update', environment: production }, observe, async () => {});
    if ((await inspectRemoval(target(row))).placementDigest !== prior.placementDigest) {
      throw new Error('Railway did not confirm the original service, storage and domain identities after update.');
    }
  } else {
    const recovery: InstallationRecovery = {
      id: row.installationId, teamSlug: review.team, ...(row.projectId ? { projectId: row.projectId } : {}),
      projectCreateSubmitted: row.createSubmitted, verified: [], submitted: row.placementSubmitted ? [production] : [],
      async beforeProjectCreate() { await save({ createSubmitted: true }); },
      async beforeWrite(environment) { if (environment) await save({ placementSubmitted: true }); },
      ...(credentials ? { async identityAdministrator() { return credentials.identityAdministrator; } } : {}),
    };
    const { ownerEmail = '', verifier = '', salt = '' } = credentials ?? {};
    await recover({ workspaceId: review.workspaceId, name: review.name, environments: [production],
      ownerEmail, verifier, salt }, observe, recovery);
  }
  if (!row.projectId || !origins) throw new Error('The provider did not verify the project and all public services.');
  await save({ state: 'ready', origins });
  return row;
}
