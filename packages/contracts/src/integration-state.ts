import { createHash, randomUUID } from 'node:crypto';
import { knowledgeMarketplaceCapability, treeSeedIntegrationPackage, type IntegrationPackageArtifact, type IntegrationPackageEvidence } from './runtime-integration.ts';

export interface StagingIntegrationEvidence {
  channel: 'staging_candidate';
  receiptId: string;
  installationId: string;
  teamId: string;
  commit: string;
  validationRunId: string;
  validationAttempt: number;
  buildRunId: string;
  buildAttempt: number;
  manifestDigest: string;
  tarballDigest: string;
}

export interface IntegrationRelease {
  id: string;
  evidence: IntegrationPackageEvidence;
  candidate?: StagingIntegrationEvidence;
}
export interface PublishedIntegrationRelease extends IntegrationRelease {
  placement: 'hub_and_spokes' | 'spokes_only';
  publisher: string;
  publishedAt: string;
}
export type IntegrationScope = { kind: 'workspace' } | { kind: 'team'; teamId: string } |
  { kind: 'platform'; teamId: string; platformId: string };

export interface IntegrationRevision {
  id: string;
  scope: IntegrationScope;
  package: string;
  revision: number;
  releaseId: string;
  previousReleaseId?: string;
  state: 'enabled' | 'disabled';
  installationRole: 'hub' | 'spoke';
  changedAt: string;
  actorId: string;
  changeId: string;
}
export interface IntegrationSwitch {
  scope: IntegrationScope;
  package: string;
  expectedRevision: number;
  expectedDefaultChangeId?: string;
  candidate?: { installationId: string; manifestDigest: string };
  releaseId: string;
  action: 'enable' | 'update' | 'rollback' | 'disable';
  installationRole: IntegrationRevision['installationRole'];
  actorId: string;
  changeId: string;
}
export type IntegrationSwitchResult =
  { kind: 'changed' | 'replayed'; revision: IntegrationRevision } |
  { kind: 'stale' | 'inadmissible' };

export interface IntegrationValidation {
  id: string;
  releaseId: string;
  teamId: string;
  actorId: string;
  requestKey: string;
  expiresAt: string;
}
export interface IntegrationSubmission {
  id: string;
  teamId: string;
  actorId: string;
  requestKey: string;
  release: IntegrationRelease;
  source: string;
  notes: string;
  proof: 'provenance' | 'package_control_challenge';
  challenge?: string;
  submittedAt: string;
  status: 'in_review' | 'changes_requested' | 'published' | 'admitted' | 'withdrawn';
  verified?: { kind: 'npm_tag' | 'platfolio_attestation' | 'npm_provenance'; evidence: string };
  reviewNote?: string;
}
interface PublicIntegrationDecision {
  id: string;
  actorId: string;
  requestKey: string;
  expectedDigest: string;
  expectedStatus: 'in_review' | 'published';
  action: 'request_changes' | 'approve_and_publish' | 'withdraw';
  reason: string;
  verified?: NonNullable<IntegrationSubmission['verified']>;
}

export interface StagingIntegrationDecision {
  id: string;
  actorId: string;
  requestKey: string;
  expectedStatus: 'in_review' | 'admitted';
  expectedManifestDigest: string;
  action: 'request_changes' | 'approve_for_staging' | 'withdraw';
  reason: string;
}
export type IntegrationDecision = PublicIntegrationDecision | StagingIntegrationDecision;

export function reviewIntegrationSubmission(record: IntegrationSubmission, decision: IntegrationDecision): IntegrationSubmission | undefined {
  if (record.status !== decision.expectedStatus) return;
  const candidate = record.release.candidate;
  if ('expectedManifestDigest' in decision) {
    if (!candidate || candidate.manifestDigest !== decision.expectedManifestDigest ||
        decision.action === 'withdraw' && record.status !== 'admitted' ||
        decision.action !== 'withdraw' && record.status !== 'in_review') return;
    return { ...record, reviewNote: decision.reason,
      status: decision.action === 'approve_for_staging' ? 'admitted' : decision.action === 'withdraw' ? 'withdrawn' : 'changes_requested' };
  }
  if (candidate || record.release.evidence.bundleDigest !== decision.expectedDigest) return;
  if (decision.action === 'withdraw' && record.status !== 'published' ||
      decision.action !== 'withdraw' && record.status !== 'in_review') return;
  const official = record.release.evidence.manifest.name.startsWith('@platfolio/');
  if (decision.action === 'approve_and_publish' &&
      (!decision.verified || official && decision.verified.kind !== 'platfolio_attestation')) return;
  return { ...record, reviewNote: decision.reason,
    status: decision.action === 'approve_and_publish' ? 'published' : decision.action === 'withdraw' ? 'withdrawn' : 'changes_requested',
    ...(decision.verified ? { verified: decision.verified } : {}),
  };
}

export function integrationPublication(submission: IntegrationSubmission, publishedAt: string): PublishedIntegrationRelease {
  return { ...submission.release, publisher: submission.teamId,
    placement: submission.verified?.kind === 'platfolio_attestation' ? 'hub_and_spokes' : 'spokes_only', publishedAt };
}

export function sameCandidateEvidence(a: StagingIntegrationEvidence | undefined, b: StagingIntegrationEvidence | undefined) {
  return a?.manifestDigest === b?.manifestDigest && a?.receiptId === b?.receiptId &&
    a?.installationId === b?.installationId && a?.teamId === b?.teamId;
}

export function sameIntegrationSubmission(a: IntegrationSubmission, b: IntegrationSubmission) {
  return a.release.id === b.release.id && a.source === b.source && a.notes === b.notes && a.proof === b.proof;
}

export function sameIntegrationDecision(a: IntegrationDecision, b: IntegrationDecision) {
  return a.id === b.id && a.action === b.action && a.expectedStatus === b.expectedStatus && a.reason === b.reason &&
    ('expectedManifestDigest' in a
      ? 'expectedManifestDigest' in b && a.expectedManifestDigest === b.expectedManifestDigest
      : 'expectedDigest' in b && a.expectedDigest === b.expectedDigest);
}

export interface IntegrationState {
  retain(artifact: IntegrationPackageArtifact, candidate?: StagingIntegrationEvidence): Promise<IntegrationRelease>;
  candidateAdmission(releaseId: string): Promise<boolean>;
  admittedCandidates(installationId: string, teamId: string, after: string | undefined, limit: number): Promise<IntegrationRelease[]>;
  artifact(releaseId: string): Promise<IntegrationPackageArtifact | undefined>;
  release(releaseId: string): Promise<IntegrationRelease | undefined>;
  publication(releaseId: string): Promise<PublishedIntegrationRelease | undefined>;
  catalogPackages(): Promise<PublishedIntegrationRelease[]>;
  retainPublication(release: PublishedIntegrationRelease): Promise<void>;
  catalog(packageName: string, after: string | undefined, limit: number): Promise<PublishedIntegrationRelease[]>;
  list(scope: IntegrationScope): Promise<IntegrationRevision[]>;
  current(scope: IntegrationScope, packageName: string): Promise<IntegrationRevision | undefined>;
  switch(change: IntegrationSwitch): Promise<IntegrationSwitchResult>;
  applied(change: IntegrationSwitch): Promise<IntegrationRevision | undefined>;
  recorded(scope: IntegrationScope, name: string, revision: number): Promise<IntegrationRevision | undefined>;
  validate(record: IntegrationValidation): Promise<IntegrationValidation | undefined>;
  validation(id: string, teamId: string, actorId: string): Promise<IntegrationValidation | undefined>;
  submit(record: IntegrationSubmission): Promise<IntegrationSubmission | undefined>;
  submission(id: string, teamId?: string): Promise<IntegrationSubmission | undefined>;
  submissions(teamId: string | undefined, after: string | undefined, limit: number): Promise<IntegrationSubmission[]>;
  decide(decision: IntegrationDecision): Promise<IntegrationSubmission | undefined>;
}

export function integrationReleaseId(evidence: IntegrationPackageEvidence): string {
  return 'integration-' + createHash('sha256')
    .update(JSON.stringify([evidence.manifest.name, evidence.manifest.version, evidence.integrity])).digest('hex');
}

export function integrationScopeKey(scope: IntegrationScope): string {
  switch (scope.kind) {
    case 'workspace': return scope.kind;
    case 'team': return JSON.stringify([scope.kind, scope.teamId]);
    case 'platform': return JSON.stringify([scope.kind, scope.teamId, scope.platformId]);
  }
}

export function admissibleIntegration(role: IntegrationRevision['installationRole'], scope: IntegrationScope,
  release: IntegrationRelease, publication: PublishedIntegrationRelease | undefined, candidateAdmitted = false) {
  const { name, platfolioIntegration } = release.evidence.manifest;
  const candidate = release.candidate;
  if (name === treeSeedIntegrationPackage) {
    return !candidate && role === 'hub' && scope.kind === 'workspace' && publication?.placement === 'hub_and_spokes' &&
      platfolioIntegration.capabilities.some(({ name, targets }) => name === knowledgeMarketplaceCapability &&
        targets.some(target => target.role === 'hub' && target.process === 'api' && !target.optional));
  }
  if (candidate && (!candidateAdmitted || role !== 'hub' || scope.kind !== 'team' || scope.teamId !== candidate.teamId)) return false;
  return (role === 'hub'
    ? scope.kind === 'team' && name.startsWith('@platfolio/') && (candidateAdmitted && candidate || publication?.placement === 'hub_and_spokes')
    : scope.kind !== 'team') &&
    platfolioIntegration.capabilities.some(({ targets }) => targets.some(target => target.role === role && !target.optional));
}

export function nextIntegrationRevision(change: IntegrationSwitch, current: IntegrationRevision | undefined, release: IntegrationRelease,
  publication: PublishedIntegrationRelease | undefined, now: string, candidateAdmitted = false): IntegrationSwitchResult {
  if ((current?.revision ?? 0) !== change.expectedRevision) return { kind: 'stale' };
  const candidate = release.candidate;
  if (candidate && (change.installationRole !== 'hub' || change.scope.kind !== 'team' ||
      change.scope.teamId !== candidate.teamId || change.candidate?.installationId !== candidate.installationId ||
      change.candidate.manifestDigest !== candidate.manifestDigest)) return { kind: 'inadmissible' };
  if ((change.package === treeSeedIntegrationPackage && (change.scope.kind !== 'workspace' || change.installationRole !== 'hub')) ||
      release.evidence.manifest.name !== change.package ||
      (change.action !== 'disable' && !admissibleIntegration(change.installationRole, change.scope, release, publication, candidateAdmitted))) {
    return { kind: 'inadmissible' };
  }
  if (change.action === 'rollback' && change.releaseId !== current?.previousReleaseId ||
      change.action === 'update' && current?.state !== 'enabled' ||
      change.action === 'disable' && current && current.releaseId !== release.id) return { kind: 'stale' };
  const previousReleaseId = current?.releaseId === release.id ? current.previousReleaseId : current?.releaseId;
  return { kind: 'changed', revision: {
    id: current?.id ?? randomUUID(), scope: change.scope, package: change.package, releaseId: release.id,
    revision: change.expectedRevision + 1, state: change.action === 'disable' ? 'disabled' : 'enabled',
    ...(previousReleaseId ? { previousReleaseId } : {}),
    installationRole: change.installationRole, changedAt: now, actorId: change.actorId, changeId: change.changeId,
  } };
}

/** An explicit disabled platform revision masks the workspace default. */
export async function effectiveIntegration(state: IntegrationState, scope: IntegrationScope, name: string) {
  const pinned = await state.current(scope, name);
  return pinned ?? (scope.kind === 'platform' ? state.current({ kind: 'workspace' }, name) : undefined);
}

export function sameIntegrationChange(change: IntegrationSwitch, saved: IntegrationSwitch) {
  return integrationScopeKey(change.scope) === integrationScopeKey(saved.scope) &&
    change.package === saved.package && change.expectedRevision === saved.expectedRevision &&
    change.expectedDefaultChangeId === saved.expectedDefaultChangeId &&
    change.candidate?.manifestDigest === saved.candidate?.manifestDigest &&
    change.candidate?.installationId === saved.candidate?.installationId &&
    change.releaseId === saved.releaseId && change.action === saved.action &&
    change.installationRole === saved.installationRole && change.actorId === saved.actorId && change.changeId === saved.changeId;
}

export function memoryIntegrationState(): IntegrationState {
  const artifacts = new Map<string, IntegrationPackageArtifact>();
  const candidates = new Map<string, StagingIntegrationEvidence>();
  const heads = new Map<string, Map<string, IntegrationRevision>>();
  const published = new Map<string, PublishedIntegrationRelease>();
  const publicationHistory = new Set<string>();
  const validations = new Map<string, IntegrationValidation>();
  const submissions = new Map<string, IntegrationSubmission>();
  const artifactVersions = new Map<string, string>();
  const decisions = new Map<string, { intent: IntegrationDecision; result: IntegrationSubmission }>();
  const changes = new Map<string, { change: IntegrationSwitch; revision: IntegrationRevision }>();
  function release(id: string) {
    const artifact = artifacts.get(id);
    const candidate = candidates.get(id);
    return artifact && { id, evidence: structuredClone(artifact.evidence), ...(candidate ? { candidate: structuredClone(candidate) } : {}) };
  }
  function candidateAdmission(id: string) {
    return [...submissions.values()].some(record => record.release.id === id && record.status === 'admitted');
  }
  return {
    async retain(artifact, candidate) {
      const id = integrationReleaseId(artifact.evidence);
      const { name, version } = artifact.evidence.manifest;
      const key = JSON.stringify([name, version]);
      const retained = artifactVersions.get(key);
      if (retained && retained !== id) throw new Error('The retained npm version has different package bytes');
      if (retained && !sameCandidateEvidence(candidates.get(id), candidate)) throw new Error('Candidate evidence differs');
      if (candidate && [...candidates.entries()].some(([other, evidence]) => other !== id && evidence.receiptId === candidate.receiptId)) {
        throw new Error('Candidate receipt already names different bytes');
      }
      if (!artifacts.has(id)) artifacts.set(id, structuredClone(artifact));
      if (candidate) candidates.set(id, structuredClone(candidate));
      artifactVersions.set(key, id);
      return release(id)!;
    },
    async candidateAdmission(id) { return candidateAdmission(id); },
    async admittedCandidates(installationId, teamId, after, limit) {
      return [...candidates.keys()].sort().filter(id => (!after || id > after) &&
        candidates.get(id)?.installationId === installationId && candidates.get(id)?.teamId === teamId &&
        candidateAdmission(id)).slice(0, limit).map(id => release(id)!);
    },
    async artifact(id) { return structuredClone(artifacts.get(id)); },
    async release(id) { return release(id); },
    async publication(id) { return structuredClone(published.get(id)); },
    async catalogPackages() {
      const packages = new Map<string, PublishedIntegrationRelease>();
      for (const row of published.values()) {
        const key = row.evidence.manifest.name;
        if ((packages.get(key)?.publishedAt ?? '') <= row.publishedAt) packages.set(key, row);
      }
      return structuredClone([...packages.values()]);
    },
    async retainPublication(release) {
      if (artifacts.has(release.id) && !candidates.has(release.id) && !published.has(release.id)) published.set(release.id, structuredClone(release));
    },
    async catalog(packageName, after, limit) {
      return structuredClone([...published.values()]
        .filter(({ id, evidence }) => (!after || id > after) && evidence.manifest.name === packageName)
        .sort((a, b) => a.id.localeCompare(b.id)).slice(0, limit));
    },
    async validate(record) {
      const saved = [...validations.values()].find(item => item.teamId === record.teamId && item.actorId === record.actorId && item.requestKey === record.requestKey);
      if (saved) return saved.releaseId === record.releaseId ? structuredClone(saved) : undefined;
      validations.set(record.id, structuredClone(record));
      return record;
    },
    async validation(id, teamId, actorId) {
      const record = validations.get(id);
      return record?.teamId === teamId && record.actorId === actorId ? structuredClone(record) : undefined;
    },
    async submit(record) {
      const existing = submissions.get(record.id);
      if (existing) return sameIntegrationSubmission(record, existing) ? structuredClone(existing) : undefined;
      const previous = [...submissions.values()].find(
        item => item.teamId === record.teamId && item.actorId === record.actorId && item.requestKey === record.requestKey);
      if (previous) return sameIntegrationSubmission(record, previous) ? structuredClone(previous) : undefined;
      submissions.set(record.id, structuredClone(record));
      return record;
    },
    async submission(id, teamId) {
      const record = submissions.get(id);
      return record && (!teamId || record.teamId === teamId) ? structuredClone(record) : undefined;
    },
    async submissions(teamId, after, limit) {
      return structuredClone([...submissions.values()]
        .filter(item => (!teamId || item.teamId === teamId) && (!after || item.id > after))
        .sort((a, b) => a.id.localeCompare(b.id)).slice(0, limit));
    },
    async decide(decision) {
      const key = JSON.stringify([decision.actorId, decision.requestKey]);
      const previous = decisions.get(key);
      if (previous) return sameIntegrationDecision(decision, previous.intent) ? structuredClone(previous.result) : undefined;
      const record = submissions.get(decision.id);
      const result = record && reviewIntegrationSubmission(record, decision);
      if (!result || result.status === 'published' && publicationHistory.has(result.release.id)) return;
      if (result.status === 'published') publicationHistory.add(result.release.id);
      submissions.set(result.id, structuredClone(result));
      decisions.set(key, { intent: structuredClone(decision), result: structuredClone(result) });
      if (result.status === 'published') published.set(result.release.id, integrationPublication(result, new Date().toISOString()));
      if (result.status === 'withdrawn') published.delete(result.release.id);
      return result;
    },
    async applied(change) {
      const prior = changes.get(change.changeId);
      return prior && sameIntegrationChange(change, prior.change) ? structuredClone(prior.revision) : undefined;
    },
    async recorded(scope, name, sequence) {
      const key = integrationScopeKey(scope);
      const row = [...changes.values()].find(({ revision }) =>
        integrationScopeKey(revision.scope) === key && revision.package === name && revision.revision === sequence);
      return structuredClone(row?.revision);
    },
    async current(scope, name) { return structuredClone(heads.get(integrationScopeKey(scope))?.get(name)); },
    async list(scope) { return structuredClone([...(heads.get(integrationScopeKey(scope))?.values() ?? [])]); },
    async switch(change) {
      const prior = changes.get(change.changeId);
      if (prior) return sameIntegrationChange(change, prior.change)
        ? { kind: 'replayed', revision: structuredClone(prior.revision) } : { kind: 'stale' };
      const selected = release(change.releaseId);
      if (!selected) return { kind: 'inadmissible' };
      const key = integrationScopeKey(change.scope);
      const scope = heads.get(key) ?? new Map();
      if (change.expectedDefaultChangeId && heads.get('workspace')?.get(change.package)?.changeId !== change.expectedDefaultChangeId) {
        return { kind: 'stale' };
      }
      const result = nextIntegrationRevision(change, scope.get(change.package), selected, published.get(selected.id), new Date().toISOString(), candidateAdmission(selected.id));
      if (result.kind === 'changed') {
        scope.set(change.package, structuredClone(result.revision));
        heads.set(key, scope);
        changes.set(change.changeId, { change: structuredClone(change), revision: structuredClone(result.revision) });
      }
      return result;
    },
  };
}
