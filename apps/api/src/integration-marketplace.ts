import { productContributionPolicy } from './product-contribution.ts';
import { bindStagingIntegrationCandidates, candidateCompatibility } from './staging-integration-candidates.ts';
import { publicNativeDistribution } from './server-native-release.ts';
import { treeSeedIntegrationPackage, type RuntimeIntegrationManifest } from '../../../packages/contracts/src/runtime-integration.ts';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { paginateById, scopedCursor, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import { integrationCatalog } from '@platfolio/catalog';
import type { RemoteCatalog } from './public-operations.ts';
import {
  admissibleIntegration, effectiveIntegration, integrationReleaseId,
} from '../../../packages/contracts/src/integration-state.ts';
import type {
  IntegrationRelease, IntegrationRevision, IntegrationScope, IntegrationSubmission, IntegrationSwitch, PublishedIntegrationRelease,
} from '../../../packages/contracts/src/integration-state.ts';
import {
  fetchIntegrationPackage, IntegrationPackageUnavailable, IntegrationPackageInvalid, verifyNpmControlChallenge,
  type IntegrationPackageIdentity, type IntegrationPackageArtifact,
} from '../../../packages/integration-marketplace/src/index.ts';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import type { StoredWorkspaceReview } from '../../../packages/contracts/src/workspace-review.ts';
import { bindOperatorReader } from './operator-reader.ts';
import type { Operator } from './operator.ts';
import { bindProtectedOperation, type OperatorInput } from './protected-operation.ts';
import { bindRecordTool } from './record-tool.ts';

type Schemas = components['schemas'];
type Failure = { status: 403 | 404 | 409 | 412 | 422 | 503; reason?: string };
type Result<T> = Promise<Failure | T>;
type Preview = Schemas['IntegrationActivationPreview'];
type Role = IntegrationRevision['installationRole'];
type Query = Record<string, unknown>;

export interface IntegrationReview {
  kind: 'integration-activation';
  plan: Schemas['Plan'];
  change: IntegrationSwitch;
  validationId?: string;
  stagingFleetDigest?: string;
  createdAt: string;
}

export interface IntegrationMarketplaceOptions {
  role: Role;
  installationId: string;
  siteOrigin: string;
  workspaceTeam?: string;
  runtime: ReturnType<typeof runtimeIntegrations>;
  isAdministrator(operator: Operator): Promise<boolean>;
  registryRequest?: typeof fetch;
  knowledgeStorageConfigured?: boolean;
  hubCatalog?: RemoteCatalog | undefined;
  privateIntake?(teamId: string, selection: IntegrationPackageIdentity): Promise<IntegrationPackageArtifact | undefined>;
  activated?(revision: IntegrationRevision, teamId: string, actor: string): Promise<boolean>;
  stagingCandidates?: ReturnType<typeof import('../../../packages/integration-marketplace/src/staging-candidate.ts').configuredStagingCandidates>;
  stagingDeliveryStatus?(teamId: string, receiptId: string): Promise<Schemas['StagingDeliveryRehearsal'] | undefined>;
  observeStagingRollout?(teamId: string, revision: IntegrationRevision): Promise<
    { id: string; complete: boolean; firstBlocker?: Schemas['Issue'] | undefined } | undefined>;
  reviewStagingRollout?(teamId: string, release: IntegrationRelease, trustedFleets: readonly string[]): Promise<
    { digest: string; descriptions: readonly string[] } | { blocker: string }>;
  verifyNative?(manifest: RuntimeIntegrationManifest): Promise<boolean>;
  verifyProvenance?(submission: IntegrationSubmission): Promise<IntegrationSubmission['verified']>;
}

const hash = (value: unknown) => 'sha256:' + createHash('sha256').update(JSON.stringify(value)).digest('hex');
const timestamp = () => new Date().toISOString();
const catalogAliases: Record<string, string> = {
  'custom-domains': '@platfolio/cloudflare', 'railway-backups': '@platfolio/railway',
  'oci-registry': '@platfolio/github', 'codex-support': '@platfolio/codex', ssh: '@platfolio/server',
};

const official = new Map([
  ['@platfolio/railway', 'Railway'], ['@platfolio/github', 'GitHub'], ['@platfolio/cloudflare', 'Cloudflare'],
  ['@platfolio/codex', 'Codex'], ['@platfolio/server', 'Server'], [treeSeedIntegrationPackage, 'TreeSeed'],
]);
function catalogId(name: string) {
  return official.has(name) ? name.slice('@platfolio/'.length) : 'npm-' + hash(name).slice(7);
}

const capabilityCategory: Record<string, Schemas['Integration']['category']> = {
  hosting: 'hosting', installation: 'hosting', 'volume-backup': 'backup_storage', 'source-control': 'source_control_ci',
  workflow: 'source_control_ci', 'workload-identity': 'identity', 'app-identity': 'identity',
  registry: 'registry', dns: 'dns_domains', 'object-storage': 'backup_storage', 'agent-runtime': 'support_ai',
  'support-issues': 'support_ai',
};

function catalogEntry(release: PublishedIntegrationRelease): Schemas['Integration'] {
  const { manifest } = release.evidence;
  const { name, version, platfolioIntegration } = manifest;
  const id = catalogId(name);
  const legacy = integrationCatalog.get(id === 'server' ? 'ssh' : id);
  const displayedName = (official.get(name) ?? name).slice(0, 120);
  const capabilities = platfolioIntegration.capabilities.map(capability => capability.name);
  const permissions = [...new Set(platfolioIntegration.capabilities.flatMap(capability =>
    capability.permissions.map(permission => permission.access + ' ' + permission.resource)))].slice(0, 100);
  const readiness = release.placement === 'spokes_only' ? 'pilot' : 'available';
  return { ...legacy, id, name: displayedName, readiness, version: version.slice(0, 64), maintainer: release.publisher.slice(0, 120),
    category: legacy?.category ?? capabilityCategory[capabilities[0]!] ?? 'hosting',
    capabilities: legacy?.capabilities ?? capabilities, permissions };
}

function publicRelease(release: PublishedIntegrationRelease): Schemas['IntegrationPackageRelease'] {
  const { manifest, bundleDigest } = release.evidence;
  const nativeDistribution = publicNativeDistribution(manifest);
  const product = manifest.platfolioIntegration.productContribution;
  return {
    id: release.id, package: manifest.name, version: manifest.version, bundleDigest,
    sdk: manifest.platfolioIntegration.sdk, capabilities: manifest.platfolioIntegration.capabilities.map(({ name }) => name),
    placement: release.placement, publisher: release.publisher, publishedAt: release.publishedAt,
    ...(nativeDistribution ? { nativeDistribution } : {}),
    ...(product ? { productContribution: { namespace: product.namespace, sdk: product.sdk,
      schemaDigest: product.schemaDigest, routeIds: product.routeIds, operationIds: product.operationIds, tools: product.tools,
      ...(product.cliCommands ? { cliCommands: product.cliCommands } : {}) } } : {}),
  };
}

function submissionView(record: IntegrationSubmission): Schemas['IntegrationSubmission'] {
  const { manifest, bundleDigest } = record.release.evidence;
  const nativeDistribution = publicNativeDistribution(manifest);
  return {
    ...(nativeDistribution ? { nativeDistribution } : {}),
    id: record.id, package: manifest.name, version: manifest.version, bundleDigest,
    ...(record.release.candidate ? { candidate: record.release.candidate, candidateCompatibility: candidateCompatibility(manifest) } : {}),
    status: record.status, submittedAt: record.submittedAt, proofStatus: record.verified || record.release.candidate ? 'verified' : 'pending',
    ...(record.status === 'published' || record.status === 'withdrawn' || record.status === 'admitted' ? { releaseId: record.release.id } : {}),
    ...(record.reviewNote ? { reviewNote: record.reviewNote } : {}),
    ...(record.challenge && record.status === 'in_review' ? {
      ownerInstruction: ('Point the npm dist-tag ' + record.challenge + ' at version ' + manifest.version + ' to verify package control.'),
    } : {}),
  };
}

function page(query: Query, key: unknown) {
  const { cursor, limit = 30 } = query as { cursor?: string; limit?: number };
  const token = scopedCursor(key);
  const after = cursor ? token.decode(cursor) : undefined;
  return { after, limit, results<T extends { id: string }>(matches: T[]) {
    const items = matches.slice(0, limit);
    return { items, ...(items.length && matches.length > limit ? { nextCursor: token.encode(items.at(-1)!.id) } : {}) };
  } };
}

export function bindIntegrationMarketplace(contract: ProductContract, context: KernelContext, options: IntegrationMarketplaceOptions) {
  const { store } = context;
  const state = store.runtimeIntegrations;
  const acceptsContribution = productContributionPolicy(contract);
  const contributionMismatch = { status: 422, reason: 'The package does not match the approved product contribution contract.' } as const;
  const { installationId, role, runtime } = options;
  const link = (kind: 'changes' | 'operations', id: string) => new URL('/dashboard/' + kind + '/' + id, options.siteOrigin).href;
  const request = options.registryRequest ?? fetch;
  const permitsCandidate = (release: { candidate?: IntegrationSubmission['release']['candidate'] }, teamId?: string) =>
    role === 'hub' && Boolean(release.candidate && (!teamId || release.candidate.teamId === teamId) &&
      options.stagingCandidates?.allows(release.candidate));
  const workspaceScope = { kind: 'workspace' } as const;

  async function packageName(routeId: string) {
    const officialName = '@platfolio/' + routeId;
    return catalogAliases[routeId] ?? (official.has(officialName) ? officialName :
      (await state.catalogPackages()).find(row => catalogId(row.evidence.manifest.name) === routeId)?.evidence.manifest.name ?? routeId);
  }

  async function localCatalog() {
    const items = new Map(integrationCatalog.list({ limit: 100 }).items.map(entry => [entry.id, entry]));
    for (const release of await state.catalogPackages()) {
      const entry = catalogEntry(release);
      items.set(entry.id, entry);
    }
    if (items.has('server')) items.delete('ssh');
    return [...items.values()];
  }

  async function retainHubRelease(name: string, releaseId: string) {
    if (!options.hubCatalog || role !== 'spoke') return;
    const remote = await options.hubCatalog('/integrations/' + catalogId(name) + '/releases/' + releaseId, {});
    if (!validateResponse(contract.api, 'getIntegrationPackageRelease', 200, remote).ok) return;
    const selected = remote as Schemas['IntegrationPackageRelease'];
    if (selected.id !== releaseId || selected.package !== name ||
        selected.placement === 'hub_and_spokes' && !name.startsWith('@platfolio/')) return;
    const artifact = await fetchIntegrationPackage({ name, version: selected.version }, { fetch: request });
    if (!acceptsContribution(artifact.evidence.manifest) || artifact.evidence.manifest.platfolioIntegration.productContribution &&
        selected.placement !== 'hub_and_spokes' || artifact.evidence.bundleDigest !== selected.bundleDigest || integrationReleaseId(artifact.evidence) !== selected.id) return;
    const release = await state.retain(artifact);
    await state.retainPublication({ ...release, placement: selected.placement,
      publisher: selected.publisher, publishedAt: selected.publishedAt });
  }

  async function teamAccess(teamId: string, actorId: string, owner = false) {
    const member = await store.getTeamMember(teamId, actorId);
    return !member.ok ? 404 : owner && member.value.role !== 'owner' ? 403 : 200;
  }
  async function canOwnScope(scope: IntegrationScope, personId: string) {
    if (scope.kind === 'workspace' || await teamAccess(scope.teamId, personId, true) !== 200) return false;
    return scope.kind !== 'platform' || (await store.listAppDrafts(scope.teamId)).some(({ id }) => id === scope.platformId);
  }
  async function canReview(review: IntegrationReview, operator: Operator) {
    return review.plan.scope.installationId === installationId && review.change.installationRole === role &&
      (!(review.change.candidate || review.stagingFleetDigest) || Boolean(review.plan.scope.teamId &&
        options.stagingCandidates?.allows({ installationId, teamId: review.plan.scope.teamId }))) &&
      (review.change.scope.kind === 'workspace' ? await options.isAdministrator(operator) : await canOwnScope(review.change.scope, operator.person.id));
  }
  async function activationView(row: IntegrationRevision, platformId?: string): Promise<Schemas['IntegrationActivation'] | undefined> {
    const release = await state.release(row.releaseId);
    if (!release) throw new Error('Retained release unavailable');
    if (release.candidate && (row.scope.kind !== 'team' || !permitsCandidate(release, row.scope.teamId))) return;
    const withdrawn = role === 'hub' && row.state === 'enabled' && (release.candidate
      ? !await state.candidateAdmission(row.releaseId)
      : !await state.publication(row.releaseId));
    return {
      id: platformId && row.scope.kind === 'workspace' ? 'effective-' + hash([row.id, platformId]).slice(7) : row.id,
      package: row.package, version: release.evidence.manifest.version, releaseId: release.id,
      bundleDigest: release.evidence.bundleDigest, scope: row.scope.kind, revision: row.revision,
      ...(release.candidate && permitsCandidate(release) ? { candidate: release.candidate } : {}),
      state: withdrawn ? 'blocked' : row.state, observedAt: row.changedAt, ...(platformId ? { platformId } : {}),
      ...(withdrawn ? { blocker: 'Hub approval for this release was withdrawn.' } : {}),
      ...(row.previousReleaseId ? { rollbackReleaseId: row.previousReleaseId } : {}),
    };
  }
  async function preview(scope: IntegrationScope, teamId: string, actor: string, input: Preview, key: string):
    Result<{ status: 201; body: Schemas['Plan']; location: string }> {
    const id = randomUUID();
    const createdAt = timestamp();
    const ttl = 15 * 60_000;
    const expiresAt = new Date(Date.parse(createdAt) + ttl).toISOString();
    const requestKey = hash(['integration_activation', key]);
    const intentDigest = hash([installationId, scope, input]);
    const existing = await store.findWorkspaceReviewByRequest(teamId, actor, requestKey);
    if (existing) {
      if (existing.intentDigest !== intentDigest) return { status: 409, reason: 'This request key belongs to a different integration change' };
      const saved = (existing.document as IntegrationReview).plan;
      return { status: 201, body: saved, location: saved.review!.href };
    }
    const current = await state.current(scope, input.package);
    if ((current?.revision ?? 0) !== input.expectedRevision) return { status: 409, reason: 'Reload the installed revision before requesting a new review' };
    if (input.releaseId && input.validationId || input.action === 'disable' && (input.releaseId || input.validationId)) return { status: 422 };
    const inherited = !current && scope.kind === 'platform' && await effectiveIntegration(state, scope, input.package) || undefined;
    const selected = input.validationId
      ? await state.validation(input.validationId, teamId, actor) : undefined;
    if (input.validationId && (role !== 'spoke' || !selected || selected.expiresAt <= createdAt)) return { status: 404 };
    const releaseId = input.action === 'disable' ? (current ?? inherited)?.releaseId
      : input.releaseId ?? selected?.releaseId ?? (input.action === 'rollback' ? current?.previousReleaseId : undefined);
    if (!releaseId) return { status: 422, reason: 'Select an exact installed or validated integration release' };
    if (input.action === 'rollback' && releaseId !== current?.previousReleaseId ||
        input.action === 'update' && current?.state !== 'enabled') return { status: 409 };
    if (role === 'spoke' && input.releaseId && !await state.publication(releaseId) &&
        ![current?.releaseId, current?.previousReleaseId, inherited?.releaseId].includes(releaseId)) {
      await retainHubRelease(input.package, releaseId).catch(() => undefined);
    }
    const [release, publication] = await Promise.all([state.release(releaseId), state.publication(releaseId)]);
    if (!release || release.evidence.manifest.name !== input.package ||
        release.candidate && (!permitsCandidate(release, teamId) ||
          release.evidence.manifest.platfolioIntegration.nativeDistribution?.publisherKeyId !== options.stagingCandidates?.publisherKeyId) ||
        role === 'spoke' && !selected && !publication && ![current?.releaseId, current?.previousReleaseId, inherited?.releaseId].includes(releaseId)) {
      return { status: 404 };
    }
    const blockers: Schemas['Issue'][] = [];
    if (input.action !== 'disable') {
      if (!admissibleIntegration(role, scope, release, publication,
        Boolean(release.candidate && await state.candidateAdmission(releaseId)))) {
        blockers.push({ code: 'unsupported_capability', message: 'This release cannot be used in this installation or scope.' });
      } else if (input.package === treeSeedIntegrationPackage && !options.knowledgeStorageConfigured) {
        blockers.push({ code: 'service_unreachable', message: 'Configure the private Knowledge TreeDX service before activation.' });
      } else if (!await runtime.available(role, releaseId, scope).catch(() => false)) {
        blockers.push({ code: 'service_unreachable', message: 'The integration runner is unconfigured or unavailable for a required process.' });
      }
    }
    const change: IntegrationSwitch = {
      scope, package: input.package, expectedRevision: input.expectedRevision, releaseId, action: input.action,
      installationRole: role, actorId: actor, changeId: id,
      ...(release.candidate ? { candidate: { installationId, manifestDigest: release.candidate.manifestDigest } } : {}),
      ...(input.action === 'disable' && inherited ? { expectedDefaultChangeId: inherited.changeId } : {}),
    };
    const predecessor = current && await state.release(current.releaseId);
    const staged = input.action !== 'disable' && options.stagingCandidates && (release.candidate || predecessor?.candidate)
      ? await options.reviewStagingRollout?.(teamId, release, options.stagingCandidates.trustedFleets) ??
        { blocker: 'Staging Server fleet rollout is unavailable.' } : undefined;
    if (staged && 'blocker' in staged) blockers.push({ code: 'service_unreachable', message: staged.blocker });
    const fleetReview = staged && 'digest' in staged ? staged : undefined;
    const capabilities = release.evidence.manifest.platfolioIntegration.capabilities.filter(({ targets }) => targets.some(target => target.role === role));
    const plan: Schemas['Plan'] = {
      id, digest: hash([intentDigest, change, release.evidence, inherited?.changeId, fleetReview?.digest, expiresAt]), action: input.action + '_integration',
      scope: { installationId, ...(role === 'hub' && scope.kind === 'workspace' ? {} : { teamId }),
        ...(scope.kind === 'platform' ? { appId: scope.platformId } : {}) },
      approval: 'human', expiresAt, blockers,
      changes: input.action === 'disable' ? [
        'Stop new use of ' + input.package + ' at this scope.',
        'Allow work already using the package to finish.',
        ...capabilities.map(({ name }) => 'Block new ' + name + ' requests at this scope.'),
      ] : [
        ...(fleetReview?.descriptions ?? []),
        'Select ' + input.package + '@' + release.evidence.manifest.version + ' for this ' + scope.kind + '.',
        ...capabilities.slice(0, fleetReview ? 12 : 100).map(({ name, permissions }) =>
          (name + ' requires ' + permissions.map(p => p.access + ' ' + p.resource).join(', ') + '.').slice(0, 500)),
      ],
      ...(predecessor && (release.candidate || predecessor.candidate) ? { expected: {
        kind: 'release', releaseId: predecessor.id, digest: predecessor.evidence.bundleDigest, recipeDigest: predecessor.evidence.tarballDigest,
      } } : {}),
      proposed: { kind: 'release', releaseId, digest: release.evidence.bundleDigest, recipeDigest: release.evidence.tarballDigest },
      ...(scope.kind === 'workspace' ? { evidence: [{ source: 'platfolio' as const, freshness: 'current' as const,
        result: 'verified' as const, link: { rel: 'integration_marketplace',
          href: new URL('/dashboard/administration/integrations', options.siteOrigin).href } }] } : {}),
      review: { rel: 'review', href: link('changes', id) },
    };
    const document: IntegrationReview = {
      kind: 'integration-activation', plan, change, createdAt,
      ...(fleetReview ? { stagingFleetDigest: fleetReview.digest } : {}), ...(input.validationId ? { validationId: input.validationId } : {}),
    };
    const stored = await store.reserveWorkspaceReview({ id, actorId: actor, teamId, requestKey, intentDigest, expiresAt, digest: plan.digest, document });
    if (!stored) return { status: 409 };
    const saved = (stored.document as IntegrationReview).plan;
    return { status: 201, body: saved, location: saved.review!.href };
  }

  async function teamPlan(teamId: string, actorId: string, input: Preview, key: string): ReturnType<typeof preview> {
    const allowed = await teamAccess(teamId, actorId, true);
    if (allowed !== 200) return { status: allowed };
    if (role === 'hub') return input.platformId ? { status: 422 as const } : preview({ kind: 'team', teamId }, teamId, actorId, input, key);
    if (!input.platformId) return { status: 422 as const, reason: 'Select a hosted platform' };
    const scope = { kind: 'platform', teamId, platformId: input.platformId } as const;
    if (!await canOwnScope(scope, actorId)) return { status: 404 as const };
    return preview(scope, teamId, actorId, input, key);
  }

  const submit = bindProtectedOperation(contract, context, 'submitIntegrationPackage', async ({ path, body, headers, operator }) => {
    const teamId = String(path.teamId);
    const allowed = await teamAccess(teamId, operator.person.id, true);
    if (allowed !== 200) return { status: allowed };
    if (operator.claims.clientId !== 'platfolio-web') return { status: 403 };
    const input = body as Schemas['IntegrationSubmissionInput'];
    if (input.package.startsWith('@platfolio/') && input.proof !== 'provenance') {
      return { status: 422, reason: 'Official packages require a Platfolio release attestation' };
    }
    const artifact = await fetchIntegrationPackage({ name: input.package, version: input.version }, { fetch: request }).catch(error => {
      if (error instanceof IntegrationPackageUnavailable || error instanceof IntegrationPackageInvalid) return error;
      throw error;
    });
    if (artifact instanceof IntegrationPackageInvalid) return { status: 422, reason: artifact.message };
    if (artifact instanceof IntegrationPackageUnavailable) return { status: 422, reason: 'The exact public npm release is unavailable' };
    if (!acceptsContribution(artifact.evidence.manifest)) return contributionMismatch;
    if (await teamAccess(teamId, operator.person.id, true) !== 200) return { status: 403 };
    const release = await state.retain(artifact);
    const submission = await state.submit({
      id: randomUUID(), teamId, actorId: operator.person.id, requestKey: hash(headers.get('Idempotency-Key')),
      release, source: input.source, notes: input.notes, proof: input.proof, submittedAt: timestamp(), status: 'in_review',
      ...(input.proof === 'package_control_challenge' ? { challenge: 'platfolio-proof-' + randomBytes(16).toString('hex') } : {}),
    });
    return submission ? { status: 201, body: submissionView(submission) } : { status: 409, reason: 'This npm version already has a submission' };
  });

  const decide = bindProtectedOperation(contract, context, 'decideIntegrationReview', async ({ path, body, headers, operator }) => {
    if (operator.claims.clientId !== 'platfolio-web' || !await options.isAdministrator(operator)) return { status: 403 };
    const id = String(path.submissionId);
    const record = await state.submission(id);
    if (!record || record.release.candidate) return { status: 404 };
    const input = body as Schemas['IntegrationDecision'];
    let verified: IntegrationSubmission['verified'];
    if (input.action === 'approve_and_publish' && record.status === input.expectedStatus &&
        record.release.evidence.bundleDigest === input.expectedDigest) {
      const manifest = record.release.evidence.manifest;
      if (!acceptsContribution(manifest)) return contributionMismatch;
      const native = publicNativeDistribution(manifest);
      if (native && input.expectedNativeDescriptorDigest !== native.descriptorDigest) return { status: 412 };
      if (native && !await options.verifyNative?.(manifest).catch(() => false)) {
        return { status: 422, reason: 'Verify the native installer and launcher signatures against the approved publisher.' };
      }
      if (record.challenge) {
        const { name, version } = record.release.evidence.manifest;
        if (await verifyNpmControlChallenge({ name, version }, record.challenge, record.release.evidence.integrity, request)
          .catch(error => { if (error instanceof IntegrationPackageUnavailable) return false; throw error; })) {
          verified = { kind: 'npm_tag', evidence: record.challenge };
        }
      } else {
        verified = await options.verifyProvenance?.(record);
      }
      if (!verified && record.status === 'in_review') return { status: 422, reason: 'Verify the exact source and npm release before approving' };
    }
    const result = await state.decide({ id, ...input, actorId: operator.person.id, requestKey: hash(headers.get('Idempotency-Key')),
      ...(verified ? { verified } : {}),
    });
    return result ? { status: 201, body: submissionView(result) } : { status: 409, reason: 'Reload the current review evidence before deciding' };
  });

  const validate = bindProtectedOperation(contract, context, 'validateIntegrationPackage', async ({ path, body, headers, operator }) => {
    const teamId = String(path.teamId);
    const allowed = await teamAccess(teamId, operator.person.id, true);
    if (allowed !== 200) return { status: allowed };
    if (operator.claims.clientId !== 'platfolio-web') return { status: 403 };
    const input = body as Schemas['IntegrationPackageSelection'];
    const selection = { name: input.package, version: input.version };
    const artifact = await fetchIntegrationPackage(selection, { fetch: request }).catch(error => {
      if (error instanceof IntegrationPackageUnavailable) return options.privateIntake?.(teamId, selection);
      throw error;
    }).catch(error => {
      if (error instanceof IntegrationPackageInvalid) return error;
      throw error;
    });
    if (artifact instanceof IntegrationPackageInvalid) return { status: 422, reason: artifact.message };
    if (!artifact) return { status: 422, reason: 'The exact npm release is unavailable' };
    if (!acceptsContribution(artifact.evidence.manifest)) return contributionMismatch;
    if (await teamAccess(teamId, operator.person.id, true) !== 200) return { status: 403 };
    const release = await state.retain(artifact);
    const saved = await state.validate({
      id: randomUUID(), teamId, actorId: operator.person.id, requestKey: hash(headers.get('Idempotency-Key')), releaseId: release.id,
      expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
    });
    if (!saved) return { status: 409 };
    const nativeDistribution = publicNativeDistribution(release.evidence.manifest);
    const nativeTrusted = nativeDistribution && await options.verifyNative?.(release.evidence.manifest).catch(() => false);
    return { status: 201, body: {
      ...(nativeDistribution ? { nativeDistribution, nativePublisherTrust: nativeTrusted ? 'trusted' : 'operator_trust_required' } : {}),
      id: saved.id, package: input.package, version: input.version, tarballIntegrity: release.evidence.integrity,
      bundleDigest: release.evidence.bundleDigest, sdk: release.evidence.manifest.platfolioIntegration.sdk,
      capabilities: release.evidence.manifest.platfolioIntegration.capabilities.map(({ name }) => name), expiresAt: saved.expiresAt,
    } satisfies Schemas['IntegrationPackageValidation'] };
  });

  async function submissionPage(teamId: string | undefined, query: Query) {
    const selected = page(query, ['integration-submissions', teamId]);
    const rows: IntegrationSubmission[] = [];
    let after = selected.after;
    while (rows.length <= selected.limit) {
      const batch = await state.submissions(teamId, after, selected.limit + 1);
      rows.push(...batch.filter(row => !row.release.candidate || !teamId && permitsCandidate(row.release)));
      if (batch.length <= selected.limit) break;
      after = batch.at(-1)!.id;
    }
    return { status: 200 as const, body: selected.results(rows.map(submissionView)) };
  }
  async function admin(operator?: Operator) { return operator ? options.isAdministrator(operator) : false; }
  const planRoute = bindProtectedOperation(contract, context, 'planIntegrationActivation', ({ path, body, operator, headers }) =>
    teamPlan(String(path.teamId), operator.person.id, body as Preview, headers.get('Idempotency-Key')!));
  const defaultPlan = bindProtectedOperation(contract, context, 'planWorkspaceIntegrationDefault', ({ body, operator, headers }: OperatorInput) =>
    (async () => {
      if (!options.workspaceTeam || !await admin(operator)) return { status: 403 };
      const input = body as Preview;
      if (input.platformId) return { status: 422 };
      return preview(workspaceScope, options.workspaceTeam, operator.person.id, input, headers.get('Idempotency-Key')!);
    })());

  const knowledgePin = bindProtectedOperation(contract, context, 'getKnowledgeIntegrationPin', async ({ operator }) => {
    if (role !== 'hub') return { status: 404 };
    if (!await admin(operator)) return { status: 403 };
    const pin = await state.current(workspaceScope, treeSeedIntegrationPackage);
    if (!pin) return { status: 200, body: { state: 'disabled', revision: 0 } satisfies Schemas['KnowledgeIntegrationPin'] };
    const view = await activationView(pin);
    if (!view) return { status: 503 };
    return { status: 200, body: {
      state: view.state === 'blocked' || pin.state === 'enabled' && !options.knowledgeStorageConfigured ? 'blocked' : pin.state,
      revision: pin.revision, releaseId: pin.releaseId,
    } satisfies Schemas['KnowledgeIntegrationPin'] };
  });
  const knowledgePlan = bindProtectedOperation(contract, context, 'planKnowledgeIntegrationActivation', async ({ operator, body, headers }) => {
    if (role !== 'hub') return { status: 404 };
    if (!await admin(operator)) return { status: 403 };
    const input = body as Schemas['KnowledgeActivationInput'];
    const pin = await state.current(workspaceScope, treeSeedIntegrationPackage);
    const selected = input.releaseId ?? (input.action === 'rollback' ? pin?.previousReleaseId : pin?.releaseId);
    const published = selected && await state.publication(selected);
    // The shared review journal is team-backed. Its ownership does not determine installation-wide activation authority.
    const publisherTeam = published && published.evidence.manifest.name === treeSeedIntegrationPackage && published.publisher;
    const journalTeam = publisherTeam && (await store.getTeam(publisherTeam)).ok ? publisherTeam
      : (await store.readTeamDirectory(operator.person.id)).map(entry => entry.team.id).sort()[0];
    if (!journalTeam || !(await store.getTeam(journalTeam)).ok) {
      return { status: 412, reason: 'A publisher or administrator team is required to retain the activation review' };
    }
    const planned = await preview(workspaceScope, journalTeam, operator.person.id, {
      ...input, package: treeSeedIntegrationPackage,
    }, headers.get('Idempotency-Key')!);
    return planned.status === 422 ? { ...planned, status: 412 } : planned;
  });

  async function operation(review: IntegrationReview, revision: IntegrationRevision): Promise<Schemas['Operation']> {
    const staged = Boolean(review.stagingFleetDigest && options.stagingCandidates);
    const teamId = review.plan.scope.teamId;
    const rollout = staged && teamId ? await options.observeStagingRollout?.(teamId, revision) : undefined;
    const team = rollout && teamId ? await store.getTeam(teamId) : undefined;
    const fleetLink = rollout && team?.ok ? { rel: 'fleet-rollout',
      href: new URL('/dashboard/teams/' + encodeURIComponent(team.value.name) +
        '/connections/server-runners/updates/' + encodeURIComponent(rollout.id), options.siteOrigin).href } : undefined;
    const completed = !staged || rollout?.complete;
    return {
      id: review.plan.id, planId: review.plan.id, scope: review.plan.scope, action: review.plan.action,
      state: completed ? 'succeeded' : rollout?.firstBlocker ? 'failed' : 'verifying',
      createdAt: review.createdAt, updatedAt: revision.changedAt,
      blockers: rollout?.firstBlocker ? [rollout.firstBlocker] : [],
      evidence: staged ? [{ source: 'worker', freshness: rollout ? 'current' : 'unknown',
        result: completed ? 'verified' : rollout?.firstBlocker ? 'failed' : 'pending',
        reference: 'Native runner and proxy release', ...(fleetLink ? { link: fleetLink } : {}) }] : [],
      link: { rel: 'operation', href: link('operations', review.plan.id) },
      ...(review.plan.proposed ? { observed: review.plan.proposed } : {}),
    };
  }

  const staging = role === 'hub' && options.stagingCandidates
    ? bindStagingIntegrationCandidates(contract, context, installationId, options.stagingCandidates, options.isAdministrator,
      options.verifyNative, acceptsContribution, submissionView, options.stagingDeliveryStatus) : undefined;
  return {
    stagingDelivery: staging?.delivery,
    publicOperations: {
      async listIntegrations({ query }: { query: Query }) {
        const remote = await options.hubCatalog?.('/integrations', query).catch(() => undefined);
        if (remote) return remote;
        const { category, q, cursor, limit = 30 } = query as { category?: string; q?: string; cursor?: string; limit?: number };
        const search = q?.trim().toLowerCase();
        const selected = (await localCatalog()).filter(entry => (!category || entry.category === category) &&
          (!search || [entry.name, entry.category, ...entry.capabilities].some(text => text.toLowerCase().includes(search))));
        return paginateById(selected, limit, cursor, ['integrations', category, search]);
      },
      async getIntegration({ path }: { path: Query }) {
        const id = String(path.integrationId);
        const remote = await options.hubCatalog?.('/integrations/' + encodeURIComponent(id), {}).catch(() => undefined);
        if (remote) return remote;
        return (await localCatalog()).find(item => item.id === id || id === 'ssh' && item.id === 'server');
      },
      async listIntegrationPackageReleases({ path, query }: { path: Query; query: Query }) {
        const id = String(path.integrationId);
        const remote = await options.hubCatalog?.('/integrations/' + encodeURIComponent(id) + '/releases', query).catch(() => undefined);
        if (remote) return remote;
        const name = await packageName(id);
        const selected = page(query, ['integration-releases', name]);
        const rows = await state.catalog(name, selected.after, selected.limit + 1);
        return selected.results(rows.map(publicRelease));
      },
      async getIntegrationPackageRelease({ path }: { path: Query }) {
        const id = String(path.integrationId);
        const releaseId = String(path.releaseId);
        const remote = await options.hubCatalog?.('/integrations/' + encodeURIComponent(id) + '/releases/' + encodeURIComponent(releaseId), {}).catch(() => undefined);
        if (remote) return remote;
        const release = await state.publication(releaseId);
        return release?.evidence.manifest.name === await packageName(id) ? publicRelease(release) : undefined;
      },
    },
    readers: [
      ...(staging ? [staging.reader] : []),
      bindOperatorReader(contract, context, 'listIntegrationActivations', async (personId, { path, query }) => {
        const teamId = String(path.teamId);
        const allowed = await teamAccess(teamId, personId);
        if (allowed !== 200) return { status: allowed };
        let entries: (Schemas['IntegrationActivation'] | undefined)[];
        if (role === 'hub') entries = await Promise.all((await state.list({ kind: 'team', teamId })).map(row => activationView(row)));
        else {
          const [apps, defaults] = await Promise.all([store.listAppDrafts(teamId), state.list(workspaceScope)]);
          entries = (await Promise.all(apps.map(async ({ id }) => {
            const specific = await state.list({ kind: 'platform', teamId, platformId: id });
            const visible = new Map(defaults.map(row => [row.package, row]));
            for (const row of specific) visible.set(row.package, row);
            return Promise.all([...visible.values()].map(row => activationView(row, id)));
          }))).flat();
        }
        const { cursor, limit = 30 } = query as { cursor?: string; limit?: number };
        return { status: 200, body: paginateById(entries.filter(entry => entry !== undefined).sort((a, b) => a.id.localeCompare(b.id)), limit, cursor, ['integration-activations', teamId]) };
      }),
      bindOperatorReader(contract, context, 'listWorkspaceIntegrationDefaults', async (_personId, { query }, operator) => {
        if (!await admin(operator)) return { status: 403 };
        const entries = await Promise.all((await state.list(workspaceScope)).map(row => activationView(row)));
        const { cursor, limit = 30 } = query as { cursor?: string; limit?: number };
        return { status: 200, body: paginateById(entries.filter(entry => entry !== undefined).sort((a, b) => a.id.localeCompare(b.id)), limit, cursor, ['integration-defaults', installationId]) };
      }),
      bindOperatorReader(contract, context, 'listIntegrationSubmissions', async (personId, { path, query }) => {
        const teamId = String(path.teamId);
        const allowed = await teamAccess(teamId, personId);
        return allowed === 200 ? submissionPage(teamId, query) : { status: allowed };
      }),
      bindOperatorReader(contract, context, 'getIntegrationSubmission', async (personId, { path }) => {
        const teamId = String(path.teamId);
        const allowed = await teamAccess(teamId, personId);
        if (allowed !== 200) return { status: allowed };
        const submission = await state.submission(String(path.submissionId), teamId);
        return submission && !submission.release.candidate ? { status: 200, body: submissionView(submission) } : { status: 404 };
      }),
      bindOperatorReader(contract, context, 'listIntegrationReviews', async (_personId, { query }, operator) =>
        await admin(operator) ? submissionPage(undefined, query) : { status: 403 }),
      bindOperatorReader(contract, context, 'getIntegrationReview', async (_personId, { path }, operator) => {
        if (!await admin(operator)) return { status: 403 };
        const submission = await state.submission(String(path.submissionId));
        return submission && (!submission.release.candidate || permitsCandidate(submission.release))
          ? { status: 200, body: submissionView(submission) } : { status: 404 };
      }),
    ],
    routes: [submit, decide, validate, planRoute, defaultPlan,
      ...(role === 'hub' ? [knowledgePin, knowledgePlan] : []), ...(staging?.routes ?? [])],
    tool: bindRecordTool(contract, 'planIntegrationActivation', (args, actor) =>
      teamPlan(String(args.teamId), actor, args.input as Preview, String(args.requestKey)), 'preview'),
    async readPlan(review: IntegrationReview, operator: Operator | undefined) {
      return operator && await canReview(review, operator) ? { status: 200 as const, body: review.plan } : { status: 404 as const };
    },
    async approve(review: IntegrationReview, operator: Operator): Promise<Failure | undefined> {
      if (operator.claims.clientId !== 'platfolio-web' || !await canReview(review, operator)) return { status: 403 };
      const release = await state.release(review.change.releaseId);
      if (release?.candidate && (!permitsCandidate(release, review.plan.scope.teamId) ||
          review.change.action !== 'disable' && !await state.candidateAdmission(release.id))) return { status: 412 };
      if (review.change.package === treeSeedIntegrationPackage && review.change.action !== 'disable' && !options.knowledgeStorageConfigured) {
        return { status: 412, reason: 'The private Knowledge TreeDX service is unavailable.' };
      }
      if (review.plan.blockers.length) return { status: 422, reason: review.plan.blockers[0]!.message };
    },
    async apply(review: IntegrationReview, saved: StoredWorkspaceReview, operator: Operator):
      Result<{ status: 202; body: Schemas['Operation']; location: string }> {
      const blocker = await this.approve(review, operator);
      if (blocker) return blocker;
      let row = await state.applied(review.change);
      if (!row) {
        if (review.stagingFleetDigest) {
          const target = await state.release(review.change.releaseId);
          const current = target && options.stagingCandidates &&
            await options.reviewStagingRollout?.(saved.teamId, target, options.stagingCandidates.trustedFleets);
          if (!current || !('digest' in current) || current.digest !== review.stagingFleetDigest) {
            return { status: 412, reason: 'The reviewed fleet or installed artifact pins changed. Review the change again.' };
          }
        }
        if (!saved.approvalId || !saved.approvedAt || Date.parse(saved.expiresAt) <= Date.now()) return { status: 412 };
        if (review.validationId) {
          const validation = await state.validation(review.validationId, saved.teamId, saved.actorId);
          if (!validation || validation.releaseId !== review.change.releaseId || validation.expiresAt <= timestamp()) return { status: 412 };
        }
        const result = await runtime.change(review.change, async () =>
          Date.parse(saved.expiresAt) > Date.now() && await canReview(review, operator));
        if (!('revision' in result)) return result.kind === 'unavailable'
          ? { status: 503, reason: 'A required integration binding did not become ready' }
          : { status: 409, reason: 'The integration revision or release changed' };
        row = result.revision;
      }
      if (row.package !== treeSeedIntegrationPackage && options.activated && !await options.activated(row, saved.teamId, operator.person.id)) {
        return { status: 503, reason: 'Retry this approved change to finish assigning the enabled release to its consumers.' };
      }
      const body = await operation(review, row);
      return { status: 202, body, location: body.link.href };
    },
    async observe(review: IntegrationReview, personId: string) {
      if (review.plan.scope.installationId !== installationId || review.change.actorId !== personId ||
          review.change.scope.kind !== 'workspace' && !await canOwnScope(review.change.scope, personId)) return;
      const row = await state.applied(review.change);
      if (!row) return;
      const body = await operation(review, row);
      return { status: 202 as const, body, location: body.link.href };
    },
  };
}
