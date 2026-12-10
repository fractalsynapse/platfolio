import { createHash } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { InstallationJournal } from '../../contracts/src/installation-journal.ts';
import type { InstallationRemovalInventory, InstallationTarget } from '../../contracts/src/installation-provider.ts';
import { recordedSpokePin } from './spoke-pin.ts';
import { workspaceServiceAddress } from './domains.ts';

type Plan = components['schemas']['Plan'];
type Operation = components['schemas']['Operation'];
type Issue = components['schemas']['Issue'];

export type WorkspaceRemovalReview = {
  kind: 'workspace-removal';
  target: InstallationTarget;
  inventoryDigest: string;
  createdAt: string;
  plan: Plan;
};

export function workspaceRemovalTarget(row: InstallationJournal) {
  const pin = recordedSpokePin(row.packageReleaseId);
  const { id, projectId, workspaceId, name, requested } = row;
  const production = row.environments.find((entry) => entry.name === 'production');
  if (!projectId || requested.length !== 1 || requested[0] !== 'production' || !pin || !production ||
      production.revision !== pin.sourceCommit || row.provider !== 'railway' || row.removedAt) return;
  const site = workspaceServiceAddress(row, 'site')?.url;
  if (site) return { target: { id, projectId, workspaceId, name, requested }, pin, site };
}

export function createWorkspaceRemovalReview(input: NonNullable<ReturnType<typeof workspaceRemovalTarget>> & {
  id: string; actorId: string; installationId: string; teamId: string; createdAt: string;
  workspaceName: string; connectionId: string; inventory: InstallationRemovalInventory; siteOrigin: string;
}): WorkspaceRemovalReview {
  const { id, target, pin, site, actorId, installationId, teamId, createdAt, connectionId, inventory, workspaceName, siteOrigin } = input;
  const expiresAt = new Date(Date.parse(createdAt) + 30 * 60_000).toISOString();
  const digest = 'sha256:' + createHash('sha256').update(JSON.stringify([id, actorId, installationId, teamId, createdAt, expiresAt,
    target, pin.releaseId, connectionId, inventory.digest])).digest('hex');
  const evidence: Plan['evidence'] = [{ source: 'provider', freshness: 'current', observedAt: createdAt, result: 'verified',
    reference: target.projectId }, { source: 'provider', freshness: 'current', observedAt: createdAt, result: 'verified',
    reference: workspaceName }, { source: 'platfolio', freshness: 'current', observedAt: createdAt,
    link: { rel: 'review-private-apps-and-backups', href: site } }];
  return { kind: 'workspace-removal', target, inventoryDigest: inventory.digest, createdAt,
    plan: { id, digest, expiresAt, action: 'remove_private_workspace', approval: 'human', expected: pin, targetConnection: connectionId,
      scope: { installationId, teamId, spokeId: target.id, environment: 'production' }, blockers: [], evidence,
      changes: [`Remove ${target.name} and its attached volumes in ${workspaceName}.`,
        'The local accounts, workspace records, registry, and secret storage in this project will be deleted.',
        'Review separate app projects and export any data you need in the private workspace before confirming.',
        ...inventory.volumes.slice(0, 97).map((volume) => ('Delete volume ' + volume).slice(0, 500))],
      review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href },
    },
  };
}

export function workspaceRemovalResult(review: WorkspaceRemovalReview, row: InstallationJournal, siteOrigin: string, authorized: boolean) {
  const { id, scope, action, expected } = review.plan;
  const running = row.state === 'running' && Date.parse(row.leaseUntil) > Date.now();
  const state = row.removedAt ? 'succeeded' : running ? 'applying' : 'uncertain';
  const blocker: Issue = authorized
    ? { code: 'provider_state_uncertain', message: 'Railway has not confirmed the reviewed project is gone. Check the saved removal.' }
    : { code: 'provider_authorization_required', message: 'Reconnect the original Railway workspace to check this saved removal.' };
  const href = new URL('/dashboard/operations/' + id, siteOrigin).href;
  const body: Operation = { id, scope, action, state, planId: id, createdAt: review.createdAt,
    link: { rel: 'operation', href }, ...(expected ? { before: expected } : {}),
    evidence: row.events.map(({ at, step, state }) => ({ source: 'provider', freshness: 'current', observedAt: at,
      result: state === 'READY' ? 'verified' : state === 'FAILED' ? 'unknown' : 'pending', reference: step })),
    blockers: state === 'uncertain' ? [blocker] : [], retryable: state === 'uncertain',
  };
  return { status: 202, body, location: href } as const;
}
