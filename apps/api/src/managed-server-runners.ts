import { decideDiscoveredRunner, discoveredRunnerProposal, prepareRunnerDiscovery, providedRunnerCertificate } from '../../../packages/workspaces/src/server-runner-discovery.ts';
import { runnerTlsPreferenceAvailable } from './runner-dns-runtime.ts';
import { managedRunnerDnsOAuth } from './managed-runner-dns-oauth.ts';
import type { cloudflareRunnerOAuth } from './cloudflare-runner-oauth.ts';
import { managedRunnerDns } from './managed-runner-dns.ts';
import type { runnerDnsRuntime } from './runner-dns-runtime.ts';
import { randomUUID, type KeyObject } from 'node:crypto';
import { BlockList, isIP } from 'node:net';
import { paginateById } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { KernelContext } from '@platfolio/kernel';
import { bootstrapDisclosureExpiry } from '@platfolio/workspaces/bootstrap';
import {
  decideManagedRunner, prepareManagedInstallers, type ManagedServerRunners,
} from '../../../packages/workspaces/src/managed-server-runners.ts';
import { missing, serverRunnerState, stamp } from '../../../packages/workspaces/src/server-runner-state.ts';
import { defaultRunnerFleet, runnerDiscoveryPlatforms, runnerDiscoveryProtocol, runnerDocumentDigest, type RunnerSchemas as Model } from '../../../packages/workspaces/src/server-runner-wire.ts';
import { bindRecordTool } from './record-tool.ts';
import { managedRunnerReviews } from './managed-runner-reviews.ts';
import { serverNativeRelease } from './server-native-release.ts';
import { managedRunnerBridge } from './managed-runner-bridge.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import type { Groups } from './public-operations.ts';

type Issuer = Omit<Model['ServerRunnerIssuerScope'], 'teamId'>;
type Dependencies = Omit<Parameters<typeof managedRunnerBridge>[5], 'teamForCredential'> & { nativePublishers?: NonNullable<Parameters<typeof serverNativeRelease>[1]>;
    dnsChoices?: (scope: Model['ServerRunnerIssuerScope']) => Promise<Model['ServerRunnerDnsChoice'][]>;
    useDns?: ReturnType<typeof runnerDnsRuntime>;
    oauth?: ReturnType<typeof cloudflareRunnerOAuth>;
  };
const privateRanges = new BlockList();
privateRanges.addSubnet('10.0.0.0', 8, 'ipv4');
privateRanges.addSubnet('172.16.0.0', 12, 'ipv4');
privateRanges.addSubnet('192.168.0.0', 16, 'ipv4');
privateRanges.addSubnet('fc00::', 7, 'ipv6');

function validRanges(ranges: string[]) {
  return ranges.every(range => {
    const [address, bits] = range.split('/') as [string, string];
    const family = isIP(address);
    const prefix = Number(bits);
    if (family === 6) return prefix >= 7 && prefix <= 128 && privateRanges.check(address, 'ipv6');
    if (family !== 4 || prefix > 32 || !privateRanges.check(address, 'ipv4')) return false;
    const floor = address.startsWith('10.') ? 8 : address.startsWith('172.') ? 12 : 16;
    const value = address.split('.').reduce((sum, part) => sum * 256 + Number(part), 0);
    return prefix >= floor && value % 2 ** (32 - prefix) === 0;
  });
}

function projectPolicy(managed: ManagedServerRunners, scope: Model['ServerRunnerIssuerScope']): Model['ServerRunnerTlsPolicy'] {
  return managed.tls ?? { scope, revision: 0, defaultPreference: providedRunnerCertificate, dnsChoices: [] };
}

function projectOverride(managed: ManagedServerRunners, scope: Model['ServerRunnerIssuerScope'], runnerId: string): Model['ServerRunnerTlsOverride'] | undefined {
  const runner = managed.runners[runnerId];
  if (!runner?.receipt.bindingRevision) return;
  const policy = projectPolicy(managed, scope);
  const saved = managed.tlsOverrides[runnerId];
  return { scope, runnerId, bindingRevision: runner.receipt.bindingRevision, revision: saved?.revision ?? 0,
    teamRevision: policy.revision, source: saved?.override ? 'runner_override' : 'team_default', override: saved?.override ?? null,
    desired: saved?.override ?? policy.defaultPreference, applied: runner.target.tls,
    ...(runner.observed ? { observed: runner.observed.tls } : {}) };
}

const member = (managed: ManagedServerRunners, runner: ManagedServerRunners['runners'][string], now: number): Model['ServerFabricMember'] => {
  const { runnerId, state, bindingRevision } = runner.receipt;
  const age = runner.receiptEvidenceAt ? now - runner.receiptEvidenceAt : Infinity;
  return { runnerId, label: runner.target.label, bindingRevision: bindingRevision!, host: runner.host,
    privateAddress: runner.target.privateAddress, state: state === 'revoked' ? 'revoked' : age >= 90_000 ? 'offline' :
      state === 'ready' ? 'ready' : 'checking',
    placementCount: Object.values(managed.placements).filter(placement => placement.verified && placement.attempt?.assignment.runnerId === runnerId).length,
    ...(runner.observed ? { tls: runner.observed.tls, observedCapacity: runner.observed.capacity } : {}),
    ...(runner.receiptEvidenceAt ? { lastHeartbeatAt: stamp(runner.receiptEvidenceAt) } : {}) };
};

export function bindManagedServerRunners(contract: ProductContract, context: KernelContext, issuer: Issuer,
  site: string, api: string, key: KeyObject, dependencies: Dependencies, clock = Date.now) {
  const store = context.store.serverRunners;
  const ledger = serverRunnerState(store, issuer.installationId, site, api, clock);
  const oauth = dependencies.oauth && dependencies.dnsChoices && dependencies.useDns ?
    managedRunnerDnsOAuth(contract, context, ledger, site, dependencies.oauth, dependencies.useDns, dependencies.dnsChoices, clock) : undefined;
  const scope = (teamId: string) => ({ ...issuer, teamId });
  async function owner(team: string, actor: string) {
    const membership = await context.store.getTeamMember(team, actor);
    return !membership.ok ? 404 as const : membership.value.role !== 'owner' ? 403 as const : 200 as const;
  }
  function page<T extends { id: string }>(rows: T[], query: Groups['query'], identity: string[]) {
    return paginateById(rows.sort((a, b) => a.id.localeCompare(b.id)), typeof query.limit === 'number' ? query.limit : 30,
      typeof query.cursor === 'string' ? query.cursor : undefined, identity);
  }
  const reads = ['listServerRunnerDiscovery', 'listServerFabrics', 'getServerFabric', 'getServerRunnerTlsPolicy', 'getServerRunnerTlsOverride', 'getServerRunnerRollout'].map(name =>
    bindOperatorReader(contract, context, name, async (person, { path, query }, operator) => {
      const team = String(path.teamId);
      const access = await owner(team, person);
      if (access !== 200) return { status: access };
      if (operator && operator.claims.clientId !== 'platfolio-web' && !operator.claims.scope.includes('server-runners:read')) return { status: 403 };
      const { managed } = await ledger.read(team);
      if (name === 'getServerRunnerTlsPolicy') {
        const policy = projectPolicy(managed, scope(team));
        const dnsChoices = await dependencies.dnsChoices?.(scope(team)).catch(() => undefined);
        return { status: 200, body: { ...policy, dnsChoices: dnsChoices ?? [] } };
      }
      if (name === 'getServerRunnerTlsOverride') {
        const body = projectOverride(managed, scope(team), String(path.runnerId));
        return body ? { status: 200, body } : missing;
      }
      if (name === 'getServerRunnerRollout') {
        const body = managed.rollouts[String(path.rolloutId)];
        return body ? { status: 200, body: oauth?.view(managed, body) ?? body } : missing;
      }
      if (name === 'listServerRunnerDiscovery') {
        const registrations = Object.keys(managed.discovery.registrations).map(id => discoveredRunnerProposal(managed, id)!.view);
        return { status: 200, body: { defaultFabricId: defaultRunnerFleet,
          ...page(registrations, query, [issuer.installationId, name, team, person]) } };
      }
      const fabrics = [...Object.values(managed.fabrics), ...(managed.discovery.defaultFleet ? [managed.discovery.defaultFleet] : [])].map(fabric => ({ ...fabric, runnerCount: Object.values(managed.runners)
        .filter(runner => runner.target.fabricId === fabric.id && runner.receipt.bindingRevision).length }));
      if (name === 'listServerFabrics') return { status: 200, body: page(fabrics, query, [issuer.installationId, name, team, person]) };
      const fabric = fabrics.find(row => row.id === path.fabricId);
      if (!fabric) return missing;
      const entries = Object.values(managed.runners).filter(row => row.target.fabricId === fabric.id && row.receipt.bindingRevision)
        .map(row => ({ id: row.receipt.runnerId, ...member(managed, row, clock()) }));
      const { items, nextCursor } = page(entries, query, [issuer.installationId, name, team, fabric.id, person]);
      return { status: 200, body: { fabric, members: items.map(({ id: _id, ...row }) => row), ...(nextCursor ? { nextCursor } : {}) } };
    }));

  const names = ['createServerFabric', 'updateServerFabric', 'setServerRunnerTlsPolicy', 'setServerRunnerTlsOverride',
    'prepareServerRunnerInstallers', 'decideServerRunnerRolloutTarget', 'revokeServerRunnerProfileBinding'] as const;
  const routes = names.map(name => bindProtectedOperation(contract, context, name, async ({ operator, path, body, headers }) => {
    const team = String(path.teamId);
    const actor = operator.person.id;
    const access = await owner(team, actor);
    if (access !== 200) return { status: access };
    if (!bootstrapDisclosureExpiry(operator.claims.authenticatedAt, clock())) {
      return { status: 403, code: 'verification_required', reason: 'Confirm your sign-in to change this Server fabric.' };
    }
    const idempotency = runnerDocumentDigest([name, actor, headers.get('Idempotency-Key')]);
    const digest = runnerDocumentDigest([path, body]);
    const rolloutId = String(path.rolloutId);
    const stored = name === 'prepareServerRunnerInstallers' ? await context.store.readWorkspaceReview(rolloutId, actor) : undefined;
    const choices = name === 'setServerRunnerTlsPolicy' || name === 'setServerRunnerTlsOverride'
      ? await dependencies.dnsChoices?.(scope(team)).catch(() => undefined) : undefined;
    const outcome = await ledger.change(team, actor, ({ managed, requests, revocations }, now) => {
      const previous = requests[idempotency];
      if (previous) return previous.digest === digest ? previous.reply as { status: 200 | 201; body: object } : { status: 409 } as const;
      const save = <T extends object>(result: T, status: 200 | 201 = 200) => {
        const reply = { status, body: result };
        requests[idempotency] = { digest, reply, expiresAt: now + 15 * 60_000 };
        return reply;
      };
      if (name === 'createServerFabric' || name === 'updateServerFabric') {
        const input = body as Model['ServerFabricUpdate'];
        const settings = name === 'createServerFabric' ? body as Model['ServerFabricSettings'] : input.settings;
        if (!validRanges(settings.privateRanges)) return { status: 422 } as const;
        const id = name === 'createServerFabric' ? randomUUID() : String(path.fabricId);
        const prev = managed.fabrics[id];
        if (name === 'updateServerFabric' && !prev) return missing;
        if (prev && prev.revision !== input.expectedRevision) return { status: 412 } as const;
        if (Object.values(managed.fabrics).some(row => row.id !== id && row.settings.name.toLowerCase() === settings.name.toLowerCase())) return { status: 409 } as const;
        const count = Object.values(managed.runners).filter(runner => runner.target.fabricId === id && runner.receipt.bindingRevision).length;
        if (prev && count && runnerDocumentDigest(settings.privateRanges) !== runnerDocumentDigest(prev.settings.privateRanges)) return { status: 409 } as const;
        const updated = { id, scope: scope(team), settings, revision: (prev?.revision ?? 0) + 1, runnerCount: count };
        managed.fabrics[id] = updated;
        return save(updated, prev ? 200 : 201);
      }
      const policy = { ...projectPolicy(managed, scope(team)), dnsChoices: choices ?? [] };
      if (name === 'setServerRunnerTlsPolicy') {
        const write = body as Model['ServerRunnerTlsPolicyWrite'];
        if (policy.revision !== write.expectedRevision) return { status: 412 } as const;
        if (!runnerTlsPreferenceAvailable(policy.dnsChoices, issuer.installationRole, write.preference)) return { status: 422 } as const;
        managed.tls = { ...policy, revision: policy.revision + 1, defaultPreference: write.preference };
        return save(managed.tls);
      }
      const runnerId = String(path.runnerId);
      if (name === 'setServerRunnerTlsOverride') {
        const write = body as Model['ServerRunnerTlsOverrideWrite'];
        const current = projectOverride(managed, scope(team), runnerId);
        if (!current) return missing;
        if (current.revision !== write.expectedRevision || current.bindingRevision !== write.expectedBindingRevision) return { status: 412 } as const;
        if (write.override && !runnerTlsPreferenceAvailable(policy.dnsChoices, issuer.installationRole, write.override)) return { status: 422 } as const;
        const updated: Model['ServerRunnerTlsOverride'] = { ...current, revision: current.revision + 1, override: write.override,
          source: write.override ? 'runner_override' : 'team_default', desired: write.override ?? policy.defaultPreference };
        managed.tlsOverrides[runnerId] = updated;
        return save(updated);
      }
      if (name === 'prepareServerRunnerInstallers') {
        if (!stored || stored.teamId !== team || !stored.approvalId || !('plan' in stored.document)) return missing;
        const saved = stored.document as { plan: Model['Plan'] };
        return prepareManagedInstallers(managed, rolloutId, saved.plan, body as Model['ServerRunnerInstallerWrite'], idempotency, key, now);
      }
      if (name === 'decideServerRunnerRolloutTarget') {
        const decision = decideManagedRunner(managed, rolloutId, String(path.targetId), body as Model['ServerRunnerRegistrationDecision']);
        return 'body' in decision ? save(decision.body) : decision;
      }
      const runner = managed.runners[runnerId];
      if (!runner?.receipt.bindingRevision) return missing;
      const input = body as Model['ServerRunnerRevocation'];
      if (runner.receipt.bindingRevision !== input.expectedBindingRevision) return { status: 412 } as const;
      runner.receipt.state = 'revoked';
      runner.receipt.bindingRevision++;
      revocations[runnerId] = { actor, reason: input.reason, at: stamp(now), bindingRevision: runner.receipt.bindingRevision };
      for (const rollout of Object.values(managed.rollouts)) {
        const target = rollout.targets.find(row => row.runnerId === runnerId);
        if (!target) continue;
        target.state = 'revoked';
        delete managed.issuances[target.target.targetId];
        if (rollout.state !== 'succeeded' && rollout.state !== 'cancelled') rollout.state = 'paused';
        rollout.revision++;
      }
      return save(runner.receipt);
    }) ?? missing;
    if (name === 'revokeServerRunnerProfileBinding' && outcome.status === 200) {
      await oauth?.revoke(team, String(path.runnerId)).catch(() => undefined);
    }
    return outcome;
  }));

  const native = serverNativeRelease(context.store.runtimeIntegrations, dependencies.nativePublishers);
  const prepareDiscovery = bindProtectedOperation(contract, context, 'prepareServerRunnerDiscoveryInstallers', async ({ operator, path, body, headers }) => {
    const team = String(path.teamId);
    const actor = operator.person.id;
    const access = await owner(team, actor);
    if (access !== 200) return { status: access };
    if (!bootstrapDisclosureExpiry(operator.claims.authenticatedAt, clock())) {
      return { status: 403, code: 'verification_required', reason: 'Confirm your sign-in to download private installers.' };
    }
    const input = body as Model['ServerRunnerDiscoveryInstallerInput'];
    const packages = (await Promise.all(runnerDiscoveryPlatforms.map(platform => native(scope(team), input.integrationReleaseId, platform))))
      .filter((pkg): pkg is Model['ServerRunnerNativePackage'] => pkg !== undefined && pkg.protocol === runnerDiscoveryProtocol);
    const requestKey = runnerDocumentDigest(['discovery-download', actor, headers.get('Idempotency-Key')]);
    return await ledger.change(team, actor, ({ managed }, now) => prepareRunnerDiscovery(managed, input,
      { issuer: site, api, scope: scope(team), packages }, requestKey, key, now)) ?? missing;
  });
  const decideDiscovery = bindProtectedOperation(contract, context, 'decideDiscoveredServerRunner', async ({ operator, path, body, headers }) => {
    const team = String(path.teamId);
    const actor = operator.person.id;
    const access = await owner(team, actor);
    if (access !== 200) return { status: access };
    if (!bootstrapDisclosureExpiry(operator.claims.authenticatedAt, clock())) {
      return { status: 403, code: 'verification_required', reason: 'Confirm your sign-in to decide this runner registration.' };
    }
    const id = String(path.runnerId);
    const decision = body as Model['ServerRunnerRegistrationDecision'];
    const requestKey = runnerDocumentDigest(['discovery-decision', actor, headers.get('Idempotency-Key')]);
    const digest = runnerDocumentDigest([id, decision]);
    const ledgerView = await ledger.read(team);
    const prior = ledgerView.requests[requestKey];
    if ((!prior || prior.expiresAt <= clock()) && decision.action === 'approve') {
      const proposal = discoveredRunnerProposal(ledgerView.managed, id);
      if (!proposal) return missing;
      if (proposal.view.reviewDigest !== decision.expectedDigest) return { status: 412 };
      const { tls, workspaceDomain, row } = proposal;
      if (tls.mode === 'dns_01') {
        const choices = await dependencies.dnsChoices?.(scope(team)).catch(() => undefined);
        if (!workspaceDomain || !runnerTlsPreferenceAvailable(choices ?? [], issuer.installationRole, tls) ||
            issuer.installationRole === 'hub' && !await dependencies.oauth?.resolve(team, tls, '_acme-challenge.' + workspaceDomain)) {
          return { status: 422, reason: 'Choose a team DNS policy that authorizes this certificate suffix.' };
        }
      }
      const recorded = row.profile.packages.find(pkg => pkg.artifactDigest === row.host.artifactDigest);
      const current = recorded && await native(scope(team), recorded.integrationReleaseId, recorded.platform);
      if (!current || runnerDocumentDigest(current) !== runnerDocumentDigest(recorded)) {
        return { status: 422, reason: 'Enable the reviewed Server release again or register from a current installer.' };
      }
    }
    return await ledger.change(team, actor, ({ managed, requests }, now) => {
      const replay = requests[requestKey];
      if (replay) return replay.digest === digest ? replay.reply as { status: 200; body: Model['ServerRunnerDiscoveryRegistration'] } : { status: 409 } as const;
      const result = decideDiscoveredRunner(managed, id, decision, actor, key, now);
      if (result.status === 200) requests[requestKey] = { digest, expiresAt: now + 15 * 60_000, reply: result };
      return result;
    }) ?? missing;
  });
  const reviews = managedRunnerReviews(context, ledger, issuer, site, api,
    native, dependencies.dnsChoices, dependencies.oauth?.resolve, clock);
  const preview = bindProtectedOperation(contract, context, 'planServerRunnerRollout', ({ operator, path, body, headers }) => {
    if (operator.claims.clientId !== 'platfolio-web' && !operator.claims.scope.includes('server-runners:plan')) return Promise.resolve({ status: 403 });
    return reviews.preview(String(path.teamId), operator.person.id, String(path.fabricId), body as Model['ServerRunnerRolloutInput'],
      headers.get('Idempotency-Key')!);
  });
  const tool = bindRecordTool(contract, 'planServerRunnerRollout', (args, actor) =>
    reviews.preview(String(args.teamId), actor, String(args.fabricId), args.input as Model['ServerRunnerRolloutInput'], String(args.requestKey)), 'preview');
  const bridge = managedRunnerBridge(contract, ledger, issuer, api, key, { ...dependencies,
    ...(oauth ? { dns: managedRunnerDns(ledger, oauth.use), observedDns: oauth.observed } :
      issuer.installationRole === 'spoke' && dependencies.useDns ? { dns: managedRunnerDns(ledger, dependencies.useDns) } : {}),
    teamForCredential: verifier => store.teamForCode(issuer.installationId, verifier) }, clock);
  return { reads, routes: [...routes, prepareDiscovery, decideDiscovery, preview, ...oauth?.routes ?? []], bridge, reviews, tool, oauth };
}
