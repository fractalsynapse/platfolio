import { createPrivateKey, type KeyObject } from 'node:crypto';
import { paginateById } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { bootstrapDisclosureExpiry } from '@platfolio/workspaces/bootstrap';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import { runnerJobState, runnerWorkspace, revokeRunner, type RunnerWork } from '../../../integrations/server/src/fleet/server-runner-jobs.ts';
import { missing, presentRunner, serverRunnerState } from '../../../integrations/server/src/fleet/server-runner-state.ts';
import { projectWorkspaceIngress } from '../../../integrations/server/src/fleet/workspace-ingress.ts';
import { runnerDocumentDigest, type RunnerSchemas as Model } from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import type { Groups } from './public-operations.ts';
import { bindServerOwnerSetup } from './server-owner-setup.ts';
import { serverRunnerBridge } from './server-runner-bridge.ts';
import { activeServerAdapter, bindServerSpokeReviews, runnerInstallers } from './server-spoke-reviews.ts';
import { workspaceFabricReviews } from './server-fabric-workspace-reviews.ts';

function page<T extends { id: string }>(rows: T[], query: Groups['query'], scope: string[]) {
  return paginateById(rows.sort((a, b) => a.id.localeCompare(b.id)), typeof query.limit === 'number' ? query.limit : 30,
    typeof query.cursor === 'string' ? query.cursor : undefined, scope);
}

export function configureServerRunnerKey(encoded: string) {
  const key = createPrivateKey({ key: Buffer.from(encoded, 'base64url'), format: 'der', type: 'pkcs8' });
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('Configure an Ed25519 Server runner signing key');
  return key;
}

export function bindServerRunners(contract: ProductContract, context: KernelContext, config: BootConfig, hubId: string,
  site: string, api: string, key: KeyObject, runtime: ReturnType<typeof runtimeIntegrations>, inventory: string | undefined,
  clock = Date.now, request: typeof fetch = fetch) {
  const state = serverRunnerState(context.store.serverRunners, hubId, api, clock);
  const adapter = activeServerAdapter(runtime);
  const ownerSetup = bindServerOwnerSetup(contract, context, state, config, site, api, key, request, clock);
  const installers = runnerInstallers(contract, inventory);
  const reviews = bindServerSpokeReviews(contract, context, config, state, hubId, site, adapter, installers, clock);
  const fabric = workspaceFabricReviews(contract, context, config, state, hubId, site, adapter, installers, clock);
  const teamName = async (id: string) => {
    const team = await context.store.getTeam(id);
    return team.ok ? team.value.name : undefined;
  };
  const access = async (team: string, person: string) => {
    const membership = await context.store.getTeamMember(team, person);
    return !membership.ok ? 404 : membership.value.role === 'owner' ? 200 : 403;
  };
  const reads = ['listServerRunners', 'getServerRunner'].map(name =>
    bindOperatorReader(contract, context, name, async (person, { path, query }, operator) => {
      const team = String(path.teamId);
      const status = await access(team, person);
      if (status !== 200) return { status };
      if (operator && operator.claims.clientId !== 'platfolio-web' && !operator.claims.scope.includes('server-runners:read')) return { status: 403 };
      const rows = (await state.read(team)).runners;
      if (name === 'getServerRunner') {
        const runner = rows[String(path.runnerId)]?.runner;
        return runner ? { status: 200, body: presentRunner(runner, clock()) } : missing;
      }
      const items = Object.values(rows).flatMap(({ runner }) => runner ? [presentRunner(runner, clock())] : []);
      return { status: 200, body: page(items, query, ['server-runners', hubId, team, person]) };
    }));
  const names = ['listServerRunnerRegistrations', 'getServerRunnerRegistration',
    'decideServerRunnerRegistration', 'revokeServerRunner'] as const;
  const routes = names.map(name => bindProtectedOperation(contract, context, name, async ({ path, query, body, headers, operator }) => {
    const team = String(path.teamId);
    const person = operator.person.id;
    const status = await access(team, person);
    if (status !== 200) return { status };
    const runnerId = String(path.runnerId);
    if (name === 'listServerRunnerRegistrations' || name === 'getServerRunnerRegistration') {
      const rows = (await state.read(team)).runners;
      if (name === 'getServerRunnerRegistration') {
        const row = rows[runnerId];
        return row ? { status: 200, body: row.registration } : missing;
      }
      const entries = Object.values(rows).map(({ registration }) => ({ ...registration, id: registration.runnerId }));
      const result = page(entries, query, ['server-runner-registrations', hubId, team, person]);
      return { status: 200, body: { ...result, items: result.items.map(({ id: _id, ...registration }) => registration) } };
    }
    if (!bootstrapDisclosureExpiry(operator.claims.authenticatedAt, clock())) return { status: 403, code: 'verification_required', reason: 'Confirm your hub sign-in before recording this decision.' };
    if (name === 'decideServerRunnerRegistration') {
      return state.decide(team, runnerId, person, body as Model['ServerRunnerRegistrationDecision'], headers.get('Idempotency-Key')!);
    }
    const request = body as Model['ServerRunnerRevocation'];
    return await state.change(team, person, (rows, now) => {
      const runner = rows.runners[runnerId]?.runner;
      if (!runner) return missing;
      const requestKey = runnerDocumentDigest(['revoke', person, headers.get('Idempotency-Key')!]);
      const digest = runnerDocumentDigest([runnerId, request]);
      const replay = rows.requests[requestKey];
      if (replay) return replay.digest === digest
        ? { status: 200, body: replay.reply as Model['ServerRunner'] } as const : { status: 409, code: 'idempotency_conflict' } as const;
      if (runner.bindingRevision !== request.expectedBindingRevision) return { status: 412 } as const;
      revokeRunner(rows, runner, now);
      rows.revocations[runnerId] = { actor: person, reason: request.reason, at: new Date(now).toISOString(),
        bindingRevision: runner.bindingRevision };
      rows.requests[requestKey] = { digest, reply: runner, expiresAt: now + 15 * 60_000 };
      return { status: 200, body: runner } as const;
    }) ?? missing;
  }));
  function spoke(work: RunnerWork, latest: RunnerWork, ledger: Awaited<ReturnType<typeof state.read>>, isOwner: boolean, setup?: Model['ServerSpokePlacement']['ownerSetup']): Model['Spoke'] {
    const live = runnerJobState(latest, clock());
    const placement: Model['ServerSpokePlacement'] = { ...work.intent.reviewed.placement };
    const { origins, installer } = work.intent.reviewed;
    if (work.state === 'succeeded' && work.report?.observed &&
        Object.values(work.report.observed.services).every(check => check === 'passed')) {
      placement.origins = origins;
    }
    const fleet = ledger.managed.sharedFleet;
    if (installer.provenance && fleet) {
      const ingress = projectWorkspaceIngress(fleet, ledger.managed, clock(), isOwner);
      const matches = ingress && Object.values(origins).every(origin =>
        new URL(origin).hostname.endsWith('.' + ingress.workspaceDomain));
      placement.ingress = matches ? {
        state: ingress.state === 'degraded' || ingress.state === 'verifying' ? 'unavailable' : ingress.state,
        ...(ingress.dnsRecord ? { dnsRecord: ingress.dnsRecord } : {}),
      } : { state: 'unavailable' };
    }
    if (setup) placement.ownerSetup = setup;
    const recovery = isOwner ? work.report?.recoveryPoint : undefined;
    if (recovery) placement.rollbackRecoveryPointId = recovery.id;
    const releaseLink = recovery && new URL('/dashboard/operations/' + work.intent.id, site);
    releaseLink && releaseLink.searchParams.set('release', recovery.sourceReleaseId);
    return { id: work.intent.spokeId, name: new URL(work.intent.reviewed.origins.site).hostname.split('.')[0]!, state: live,
      packageReleaseId: work.intent.reviewed.installer.packageReleaseId, launchOperationId: latest.intent.operationId, serverRunner: placement,
      ...(work.state === 'succeeded' ? { site: work.intent.reviewed.origins.site } : {}),
      ...(releaseLink ? { evidence: [{ source: 'provider' as const, freshness: 'current' as const, result: 'verified' as const,
        reference: 'Verified recovery point', link: { rel: 'server-rollback', href: releaseLink.href } }] } : {}) };
  }
  return { ...reviews, adapter, fabric, reads, routes: [...routes, reviews.route, fabric.route, ownerSetup.route], bridge: serverRunnerBridge(contract, state, hubId, api, key, adapter, teamName, clock),
    async spokes(teamId: string, person: string, id?: string) {
      const permitted = await access(teamId, person);
      if (permitted === 404) return [];
      const ledger = await state.read(teamId);
      const jobs = Object.values(ledger.jobs).sort((a, b) => b.createdAt - a.createdAt);
      const records = new Map<string, Model['Spoke']>();
      for (const latest of jobs) {
        if (records.has(latest.intent.spokeId) || id && id !== latest.intent.spokeId) continue;
        const observed = runnerWorkspace(ledger, latest.intent.spokeId) ?? latest;
        const setup = id && permitted === 200 && await ownerSetup.originalOwner(ledger, id, teamId, person)
          ? await ownerSetup.status(ledger, id) : undefined;
        records.set(latest.intent.spokeId, spoke(observed, latest, ledger, permitted === 200, setup));
      }
      return [...records.values()];
    },
  };
}
