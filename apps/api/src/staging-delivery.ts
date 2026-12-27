import { randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import type { IntegrationSwitch } from '../../../packages/contracts/src/integration-state.ts';
import { CandidateInvalid, CandidateUnavailable, type configuredStagingCandidates, type StagingDeliveryBuild }
  from '../../../packages/integration-marketplace/src/staging-candidate.ts';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import type { bindServerSpokeReviews } from './server-spoke-reviews.ts';
import type { bindSharedServerFleet } from './shared-server-fleet.ts';
import { stagingDeliveryActor, type bindStagingIntegrationCandidates } from './staging-integration-candidates.ts';

type Model = components['schemas'];
type Status = Model['StagingDeliveryRehearsal'];
type Source = NonNullable<ReturnType<typeof configuredStagingCandidates>['delivery']>;
type Workspace = ReturnType<typeof bindServerSpokeReviews>['stagingWorkspace'];
type Selection = NonNullable<Awaited<ReturnType<Workspace['select']>>>;
type Admission = NonNullable<ReturnType<typeof bindStagingIntegrationCandidates>['delivery']>;
type DeliveryRecord = {
  build: StagingDeliveryBuild;
  status: Status;
  started: number;
  updated: number;
  retryAfter?: number;
  workspaceJob: string;
  verifiedWorkspaceJob?: string;
  selection?: Selection;
  change?: IntegrationSwitch;
  fleetDigest?: string;
  rolloutId?: string;
};
type Journal = {
  active?: string;
  records: { [receipt: string]: DeliveryRecord };
  lease?: { token: string; expires: number };
  discoverAfter?: number;
};
const packageName = '@platfolio/server';
const discoveryInterval = 150_000;
const retryInterval = 60_000;
const attemptLimit = 25 * 60_000;

const terminal = ({ state }: Status) => state === 'verified' || state === 'blocked';
export const stagingDeliveryOperationId = (receiptId: string) => 'staging-delivery-' + receiptId;
const workspaceOperationPrefix = 'staging-delivery-workspace-';

export function stagingDeliveryJournal(store: Store['serverRunners'], installationId: string, source: Source,
  clock = Date.now) {
  const namespace = installationId + ':staging-delivery';
  const team = source.target.teamId;
  const snapshot = async () => (await store.read(namespace, team) ?? {}) as Partial<Journal>;
  async function change<T>(act: (journal: Journal) => T) {
    return store.change(namespace, team, undefined, document => {
      const journal = { records: {}, ...document as Partial<Journal> };
      return { result: act(journal), document: journal };
    });
  }
  return {
    async status(teamId: string, receiptId: string) {
      if (teamId === team) return (await snapshot()).records?.[receiptId]?.status;
    },
    async record(operationId: string) {
      const prefix = stagingDeliveryOperationId('');
      if (operationId.startsWith(prefix + 'server-')) return (await snapshot()).records?.[operationId.slice(prefix.length)];
    },
    async workspaceRecord(operationId: string) {
      if (operationId.startsWith(workspaceOperationPrefix + 'server-')) {
        return (await snapshot()).records?.[operationId.slice(workspaceOperationPrefix.length)];
      }
    },
    snapshot, change,
    async claim(token: string) {
      return change(journal => {
        if (journal.lease && journal.lease.expires > clock()) return false;
        const active = journal.active && journal.records[journal.active];
        if (active && !terminal(active.status) && (active.retryAfter ?? 0) > clock()) return false;
        if ((!active || terminal(active.status)) && (journal.discoverAfter ?? 0) > clock()) return false;
        journal.lease = { token, expires: clock() + 5 * 60_000 };
        return true;
      });
    },
  };
}

export function stagingDeliveryReconciler(input: {
  source: Source;
  store: Pick<Store, 'runtimeIntegrations' | 'getTeam' | 'getTeamMember'>;
  journal: ReturnType<typeof stagingDeliveryJournal>;
  runtime: Pick<ReturnType<typeof runtimeIntegrations>, 'change' | 'available'>;
  admission: Admission;
  fleet: Pick<ReturnType<typeof bindSharedServerFleet>, 'activated' | 'reviewStagingRollout' | 'observeStagingRollout'>;
  workspace: Workspace;
  installationId: string;
  site: string;
  clock?: () => number;
}) {
  const { source, store, journal, runtime, admission, fleet, workspace, installationId, site } = input;
  const clock = input.clock ?? Date.now;
  const { target } = source;
  const { teamId, fleetId } = target;
  const scope = { kind: 'team', teamId } as const;
  const state = store.runtimeIntegrations;
  let ticking = false;

  async function advance(record: DeliveryRecord, save: () => Promise<boolean>, fence: () => Promise<boolean>) {
    const { build, status } = record;
    function block(message: string): void {
      status.state = 'blocked';
      status.firstBlocker = { code: 'verification_required', message };
    }

    function wait(message: string): void {
      record.retryAfter = clock() + retryInterval;
      status.firstBlocker = { code: 'service_unreachable', message: message + ' Verification will retry.' };
    }

    if (clock() - record.started >= attemptLimit) return block('The rehearsal did not verify before its deadline. Check the fleet and workspace operation.');
    if (status.state === 'verifying') {
      if (!await source.current(build)) return block('A newer staging commit superseded this build.');
      if (!(await store.getTeam(teamId)).ok) return block('The configured staging team is unavailable.');
      if (!await workspace.ready(target)) return wait('Waiting for the configured Server fleet and rehearsal workspace to verify.');
      const candidate = await admission.prepare(build);
      if (!candidate?.release.candidate) return block('The signed staging candidate could not be retained.');
      const { release, release: { candidate: evidence } } = candidate;
      if (await source.workspaceRequired(build)) {
        const selected = await workspace.select(target, build.commit);
        if (!selected) return wait('Waiting for the matching signed workspace installer and verified placement.');
        await source.workspace(build, selected.installer, selected.installer.pin);
        record.selection = selected;
      }
      const prior = await state.current(scope, packageName);
      if (prior?.state !== 'enabled') return block('Enable the reviewed predecessor for this staging fleet first.');
      const review = await fleet.reviewStagingRollout(teamId, release, [fleetId]);
      if ('blocker' in review) return block(review.blocker);
      if (!await fence()) return block('The staging delivery lease or branch changed during verification.');
      if (!await admission.admit(candidate)) return block('The candidate is no longer eligible for staging admission.');
      record.change = {
        scope, package: packageName, releaseId: release.id, action: 'update', expectedRevision: prior.revision,
        installationRole: 'hub', actorId: stagingDeliveryActor, changeId: status.operationId,
        candidate: { installationId, manifestDigest: evidence.manifestDigest },
      };
      record.fleetDigest = review.digest;
      status.state = 'updating_runners';
      if (!await save()) return;
    }

    if (!record.change || !record.fleetDigest) return block('The approved staging rollout evidence is missing.');
    const { change, fleetDigest } = record;
    if (status.state === 'updating_runners') {
      let revision = await state.applied(change);
      if (!revision) {
        const artifact = await state.release(change.releaseId);
        const review = artifact && await fleet.reviewStagingRollout(teamId, artifact, [fleetId]);
        if (!review || !('digest' in review) || review.digest !== fleetDigest) return block('The staging fleet or installed predecessor changed.');
        if (!await runtime.available('hub', change.releaseId, scope)) return block('The signed Server package is no longer available to staging.');
        const applied = await runtime.change(change, fence);
        if (!('revision' in applied)) return block('The staging activation changed or could not be verified.');
        revision = applied.revision;
      }
      if ((await state.current(scope, packageName))?.changeId !== revision.changeId) {
        return block('Another activation replaced this staging candidate.');
      }
      let rollout = await fleet.observeStagingRollout(teamId, revision);
      if (!rollout) {
        if (!await fence() || !await fleet.activated(revision, teamId, undefined, { fleetId, digest: fleetDigest })) {
          return block('The reviewed fleet changed before it could accept the native update.');
        }
        rollout = await fleet.observeStagingRollout(teamId, revision);
      }
      if (rollout?.firstBlocker) {
        status.state = 'blocked';
        status.firstBlocker = rollout.firstBlocker;
        return;
      }
      if (rollout) record.rolloutId = rollout.id;
      if (!rollout?.complete) return;
      if (!record.selection) {
        if (!await workspace.ready(target)) return wait('Waiting for the rehearsal workspace to verify after the fleet update.');
        status.state = 'verified';
        return;
      }
      status.state = 'updating_workspace';
      if (!await save()) return;
    }

    if (status.state === 'updating_workspace') {
      const selected = record.selection!;
      let result = await workspace.observe(target, record.workspaceJob);
      if (!result) {
        if (!await source.current(build)) return block('A newer staging commit superseded this build.');
        if ((await state.current(scope, packageName))?.changeId !== change.changeId) {
          return block('Another activation replaced this staging candidate.');
        }
        const current = await workspace.select(target, build.commit);
        if (!current) return wait('Waiting for the reviewed workspace placement to verify.');
        if (current.installer.installerDigest !== selected.installer.installerDigest) {
          return block('The reviewed workspace installer changed during the fleet update.');
        }
        if (current.verifiedOperationId && current.placementId === selected.placementId) {
          record.verifiedWorkspaceJob = current.verifiedOperationId;
          status.state = 'verified';
          return;
        }
        if (current.predecessor !== selected.predecessor) {
          return block('The reviewed workspace placement changed during the fleet update.');
        }
        result = await workspace.enqueue(target, record.workspaceJob, change.changeId, selected, fence);
        if (!result) return wait('The rehearsal workspace has not accepted the reviewed update yet.');
      }
      if (result.body.state === 'succeeded') {
        if (result.body.observed?.sourceCommit !== build.commit || result.body.observed.digest !== selected.installer.pin.digest) {
          return block('The workspace verified a different build or release pin.');
        }
        status.state = 'verified';
      } else if (['failed', 'cancelled', 'uncertain'].includes(result.body.state)) {
        return block('The original Server runner could not verify the rehearsal workspace. Open its operation to reconcile the placement.');
      }
    }
  }

  async function tick() {
    if (ticking) return;
    ticking = true;
    const token = randomUUID();
    let claimed = false;
    try {
      claimed = await journal.claim(token) === true;
      if (!claimed) return;
      const snapshot = await journal.snapshot();
      let record = snapshot.active ? snapshot.records?.[snapshot.active] : undefined;
      if (!record || terminal(record.status)) {
        await journal.change(rows => { if (rows.lease?.token === token) rows.discoverAfter = clock() + discoveryInterval; });
        const build = await source.latest();
        if (!build || snapshot.records?.[build.receiptId] || !await source.current(build)) return;
        record = { build, started: clock(), updated: clock(), workspaceJob: workspaceOperationPrefix + build.receiptId,
          status: { receiptId: build.receiptId, commit: build.commit, operationId: stagingDeliveryOperationId(build.receiptId), state: 'verifying' } };
      }
      const attempt = record;
      const ownsLease = async () => {
        const lease = (await journal.snapshot()).lease;
        return lease?.token === token && lease.expires > clock();
      };
      const save = async () => {
        attempt.updated = clock();
        return Boolean(await journal.change(rows => {
          if (rows.lease?.token !== token || rows.lease.expires <= clock()) return false;
          rows.active = attempt.build.receiptId;
          rows.records[attempt.build.receiptId] = attempt;
          return true;
        }));
      };
      if (!await save()) return;
      try {
        delete attempt.retryAfter;
        delete attempt.status.firstBlocker;
        await advance(attempt, save, async () => await ownsLease() && await source.current(attempt.build));
      } catch (error) {
        if (error instanceof CandidateUnavailable) {
          attempt.retryAfter = clock() + retryInterval;
          attempt.status.firstBlocker = { code: 'service_unreachable',
            message: 'The staging artifact source is temporarily unavailable. Verification will retry.' };
        } else {
          attempt.status.state = 'blocked';
          attempt.status.firstBlocker = { code: 'verification_required',
            message: error instanceof CandidateInvalid ? error.message : 'Staging delivery could not verify the build or its target.' };
        }
      }
      await save();
    } finally {
      try {
        if (claimed) await journal.change(rows => { if (rows.lease?.token === token) delete rows.lease; });
      } finally {
        ticking = false;
      }
    }
  }

  return {
    tick,
    async operation(personId: string, operationId: string): Promise<{ status: 202; body: Model['Operation']; location: string } | undefined> {
      const record = await journal.record(operationId);
      if (!record) {
        if (!await journal.workspaceRecord(operationId)) return;
        const member = await store.getTeamMember(teamId, personId);
        if (!member.ok || member.value.role !== 'owner') return;
        return workspace.observe(target, operationId);
      }
      if (!(await store.getTeamMember(teamId, personId)).ok) return;
      const { status } = record;
      const operation = new URL('/dashboard/operations/' + status.operationId, site).href;
      const team = record.rolloutId && await store.getTeam(teamId);
      const phase: Record<Status['state'], string> = {
        verifying: 'Verifying signed staging artifacts', updating_runners: 'Updating enrolled Server runners',
        updating_workspace: 'Updating the rehearsal workspace', verified: 'Staging delivery verified', blocked: 'Staging delivery paused',
      };
      const evidence: Model['Operation']['evidence'] = [{
        source: 'worker', freshness: 'current', result: status.state === 'verified' ? 'verified' : status.state === 'blocked' ? 'failed' : 'pending',
        reference: phase[status.state] + ' · ' + status.commit.slice(0, 12),
      }];
      if (team && team.ok && record.rolloutId) evidence.push({ source: 'worker', freshness: 'current',
        result: status.state === 'updating_workspace' || status.state === 'verified' ? 'verified' : 'pending',
        link: { rel: 'fleet-rollout', href: new URL('/dashboard/teams/' + encodeURIComponent(team.value.name) +
          '/connections/server-runners/updates/' + encodeURIComponent(record.rolloutId), site).href } });
      const workspaceJob = record.verifiedWorkspaceJob ?? record.workspaceJob;
      if (record.selection && (status.state === 'updating_workspace' || terminal(status)) &&
          await workspace.observe(target, workspaceJob)) evidence.push({
        source: 'worker', freshness: 'current', result: status.state === 'verified' ? 'verified' : status.state === 'blocked' ? 'failed' : 'pending',
        link: { rel: 'staging-workspace-operation', href: new URL('/dashboard/operations/' + workspaceJob, site).href },
      });
      return { status: 202, location: operation, body: { id: status.operationId, planId: status.operationId, action: 'deliver_staging_integration',
        scope: { installationId, teamId, spokeId: target.spokeId, environment: 'staging' },
        state: status.state === 'verified' ? 'succeeded' : status.state === 'blocked' ? 'failed' : 'verifying',
        createdAt: new Date(record.started).toISOString(), updatedAt: new Date(record.updated).toISOString(),
        blockers: status.firstBlocker ? [status.firstBlocker] : [], evidence, link: { rel: 'operation', href: operation } } };
    },
  };
}
