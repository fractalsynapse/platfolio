import { randomUUID } from 'node:crypto';
import { validateAgainst, validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { railwayProjectConnectionId, type workspaceConnections } from '@platfolio/workspaces/connections';
import { workspaceServiceAddress } from '@platfolio/workspaces/domains';
import { hubUpdateKey, managedUpdateReplyHeader, managedUpdateSelectionDigest, readManagedUpdateProof, signUpdateReply, updateDigest, verifyManagedUpdateProof }
  from '@platfolio/workspaces/managed-update-proof';
import { createWorkspaceReview, presentWorkspaceReview, type WorkspaceReview } from '@platfolio/workspaces/plan-review';
import { workspacePackages } from '@platfolio/workspaces/spoke-packages';
import type { InstallationJournal } from '../../../packages/contracts/src/installation-journal.ts';
import type { StoredWorkspaceReview } from '../../../packages/contracts/src/workspace-review.ts';
import { productProblem } from './product-problem.ts';
import { declaredParameters, operationPath, validateParameters, type Groups } from './public-operations.ts';
import type { bindWorkspaceLaunch } from './workspace-launch.ts';

type Schemas = components['schemas'];
type Review = Extract<WorkspaceReview, { target: object }>;
type Failure = { status: 401 | 403 | 404 | 409 | 422 | 503; reason?: string };
type Result = Failure | { status: 200 | 201 | 202; body: object };
type Approval = Schemas['ManagedWorkspaceUpdateApproval'];
type Release = Schemas['WorkspaceUpdateRelease'];

export function isManagedWorkspaceUpdate(doc: object | undefined): doc is Review & Required<Pick<Review, 'managedUpdate'>> {
  return Boolean(doc && !('kind' in doc) && 'target' in doc && 'managedUpdate' in doc && doc.managedUpdate);
}

function releaseEvidence(version: string, pin: Schemas['Pin'], build?: string): Release | undefined {
  return pin.kind === 'release' && pin.releaseId && pin.recipeDigest ? {
    releaseId: pin.releaseId, version, packageDigest: pin.digest, recipeDigest: pin.recipeDigest, ...(build ? { buildEvidenceDigest: build } : {}),
  } : undefined;
}

const now = () => new Date().toISOString();
const scope = (row: InstallationJournal) => ({ teamId: row.teamId, personId: row.personId });
const byVersion = new Intl.Collator('en', { numeric: true });
function newer(version: string, installed: string) {
  if (version === installed) return false;
  const [next, nextPre] = version.split(/-(.*)/s);
  const [prior, priorPre] = installed.split(/-(.*)/s);
  if (!/^\d+\.\d+\.\d+$/.test(next ?? '') || !/^\d+\.\d+\.\d+$/.test(prior ?? '')) return false;
  const order = byVersion.compare(next!, prior!);
  return order > 0 || order === 0 && Boolean(priorPre) &&
    (!nextPre || byVersion.compare(nextPre, priorPre!) > 0);
}

export function bindManagedWorkspaceUpdates(contract: ProductContract, context: KernelContext, config: BootConfig,
  installationId: string, siteOrigin: string, apiOrigin: string, connections: ReturnType<typeof workspaceConnections>,
  launch: ReturnType<typeof bindWorkspaceLaunch>) {
  const secret = config.hubBootstrapKey;
  if (!secret) return;
  const signingKey = hubUpdateKey(secret);
  const { store } = context;
  const packages = workspacePackages(store, config.installation?.configuration, config.build);
  const route = (suffix: string, id: string) => new URL('/dashboard/' + suffix + '/' + encodeURIComponent(id), siteOrigin).href;

  async function verifiedInstalled(row: InstallationJournal) {
    const selected = await packages.installedPin(scope(row), row.packageReleaseId);
    const production = row.environments.find(({ name }) => name === 'production');
    if (!selected || !production || production.revision !== selected.sourceCommit || !row.projectId) return;
    const saved = await store.readWorkspaceReview(row.updateOperationId ?? row.id, row.personId);
    const recorded = saved?.document as WorkspaceReview | undefined;
    const fromReview = recorded?.release?.pin.digest === selected.digest && saved?.operation?.id === row.id ? recorded?.release : undefined;
    const savedPackage = row.packageReleaseId && await packages.get(scope(row), row.packageReleaseId, true);
    const current = fromReview || (savedPackage ? savedPackage.release : undefined);
    const installed = releaseEvidence(current?.version ?? 'Build ' + selected.sourceCommit?.slice(0, 12), current?.pin ?? selected,
      current?.buildEvidence?.digest);
    return installed && { installed, pin: current?.pin ?? selected };
  }

  async function eligible(row: InstallationJournal) {
    const installed = await verifiedInstalled(row);
    if (!installed) return;
    const firstParty = !installed.installed.releaseId.startsWith('spoke-custom-');
    const choices = firstParty ? (packages.standard ? [packages.standard] : [])
      : (await packages.list(scope(row), { limit: 100 }))?.items.filter(({ id }) => id.startsWith('spoke-custom-')) ?? [];
    const offers = choices.flatMap((release) => {
      if (release.id === installed.installed.releaseId || !release.pin.images?.length ||
          installed.pin.images?.some(({ service }) => !release.pin.images?.some((image) => image.service === service))) return [];
      const versionFits = newer(release.version, installed.installed.version) || firstParty &&
        (release.version.startsWith('Build ') || installed.installed.version.startsWith('Build '));
      const evidence = versionFits && releaseEvidence(release.version, release.pin, release.buildEvidence?.digest);
      return evidence ? [evidence] : [];
    }).sort((a, b) => byVersion.compare(b.version, a.version));
    return { ...installed, offers };
  }

  const access = (review: Review) => {
    const owner = { teamId: review.teamId, personId: review.actorId };
    return connections.projectGrant(owner, railwayProjectConnectionId(owner, review.target), review.target)?.maintain;
  };
  const reconnect = (kind: 'changes' | 'operations', id: string) =>
    ({ rel: 'reconnect_railway', href: route(kind, id), label: 'Reconnect Railway' });
  const blocked = { code: 'provider_authorization_required', message: 'Reconnect the original Railway project to continue.' } as const;

  function browserReturn(row: InstallationJournal, kind: 'changes' | 'operations', id: string) {
    const site = workspaceServiceAddress(row, 'site')?.url ?? row.environments.find(({ name }) => name === 'production')?.origin;
    return site && { rel: 'return_to_spoke', href: new URL('/dashboard/' + kind + '/' + encodeURIComponent(id), site).href };
  }

  function planView(review: Review, row: InstallationJournal): Schemas['Plan'] {
    const base = presentWorkspaceReview(review, siteOrigin);
    const back = browserReturn(row, 'changes', review.id);
    const needsGrant = !access(review);
    return { ...base,
      ...(back ? { evidence: [{ source: 'platfolio', freshness: 'current', result: 'verified', link: back }] } : {}),
      ...(needsGrant ? { blockers: [blocked], workspaceUpdate: { ...review.managedUpdate!.details,
        reconnectRailway: reconnect('changes', review.id) } } : {}),
    };
  }

  function operationView(review: Review, saved: StoredWorkspaceReview, row: InstallationJournal): Schemas['Operation'] {
    const existing = saved.operation && launch.operation(review, saved.operation).body;
    const applied = existing?.state === 'succeeded' && existing.observed?.digest === review.release.pin.digest;
    const waiting = !applied && (!existing || existing.retryable) && !access(review);
    const phase = applied ? saved.completedAt ? 'verified' : 'awaiting_owner_check'
      : waiting ? 'awaiting_railway' : existing?.retryable || !existing ? 'needs_attention' : 'applying';
    const state = phase === 'verified' ? 'succeeded' : phase === 'awaiting_owner_check' ? 'verifying'
      : phase === 'awaiting_railway' ? 'waiting' : phase === 'needs_attention' ? 'uncertain' : 'applying';
    const href = route('operations', review.id);
    const back = browserReturn(row, 'operations', review.id);
    return { ...existing, id: review.id, planId: review.id,
      scope: { installationId, teamId: row.teamId, spokeId: row.id, environment: 'production' },
      action: 'update_private_workspace', state, createdAt: review.createdAt,
      before: review.expected, ...(applied ? { observed: review.release.pin } : {}),
      cancellable: false, retryable: phase === 'awaiting_railway' || phase === 'needs_attention',
      link: { rel: 'operation', href }, blockers: waiting ? [blocked] : existing?.blockers ?? [],
      workspaceUpdate: { phase, hubProgress: { rel: 'hub_progress', href }, ...(waiting ? { reconnectRailway: reconnect('operations', review.id) } : {}) },
      evidence: [...(existing?.evidence ?? []), ...(back ? [{ source: 'platfolio' as const, freshness: 'current' as const,
        result: 'verified' as const, link: back }] : [])],
    };
  }

  async function readBoundReview(row: InstallationJournal, id: string) {
    const saved = await store.readWorkspaceReview(id, row.personId);
    const review = saved?.document;
    if (!saved || !isManagedWorkspaceUpdate(review) || review.target.id !== row.id || review.target.name !== row.name ||
        review.target.projectId !== row.projectId || review.target.workspaceId !== row.workspaceId || review.teamId !== row.teamId ||
        review.installationId !== installationId) return;
    return { saved, review };
  }

  async function discover(row: InstallationJournal): Promise<Result> {
    const list = await eligible(row);
    if (!list) return { status: 409, reason: 'Wait for the Hub to verify the installed release.' };
    const body: Schemas['WorkspaceUpdateAvailability'] = {
      deploymentControl: 'hub_managed', status: list.offers.length ? 'update_available' : 'up_to_date',
      installed: list.installed, lastCheckedAt: now(), ...(list.offers.length ? { releases: list.offers } : {}),
    };
    return { status: 200, body };
  }

  async function preview(row: InstallationJournal, key: string, input: Schemas['WorkspaceUpdateSelection']): Promise<Result> {
    const requestKey = updateDigest([row.id, 'managed-update-preview', key]).slice(7);
    const intentDigest = managedUpdateSelectionDigest(input);
    const previous = await store.findWorkspaceReviewByRequest(row.teamId, row.personId, requestKey);
    if (previous) {
      const prior = await readBoundReview(row, previous.id);
      return prior && previous.intentDigest === intentDigest ? { status: 201, body: planView(prior.review, row) } : { status: 409 };
    }
    const list = await eligible(row);
    const selected = list?.offers.find(({ releaseId }) => releaseId === input.releaseId);
    const release = selected && await packages.get(scope(row), selected.releaseId);
    if (!list || !selected || !release || !row.projectId || row.state !== 'ready' ||
        input.expectedReleaseId !== list.installed.releaseId || input.expectedPackageDigest !== list.installed.packageDigest ||
        input.packageDigest !== selected.packageDigest || input.recipeDigest !== selected.recipeDigest ||
        input.buildEvidenceDigest !== selected.buildEvidenceDigest) return { status: 409, reason: 'The installed or offered release changed. Check for updates again.' };
    const connectionId = railwayProjectConnectionId(scope(row), { id: row.id, projectId: row.projectId, workspaceId: row.workspaceId });
    const original = await store.readWorkspaceReview(row.id, row.personId);
    const label = connections.list(scope(row)).find(({ id }) => id === connectionId)?.label ??
      (original?.document as WorkspaceReview | undefined)?.workspaceName ?? row.workspaceId;
    const record = createWorkspaceReview({ id: randomUUID(), installationId, actorId: row.personId, teamId: row.teamId,
      release: release.release, ...(release.recipe ? { recipe: release.recipe } : {}), createdAt: now(),
      intent: { action: 'update', spokeId: row.id, expectedReleaseId: input.expectedReleaseId, packageReleaseId: selected.releaseId,
        ...(selected.buildEvidenceDigest ? { packageEvidenceDigest: selected.buildEvidenceDigest } : {}) },
      workspaceName: label, expected: list.pin, hostingConnectionId: connectionId,
      target: { id: row.id, projectId: row.projectId, workspaceId: row.workspaceId, name: row.name, requested: ['production'] },
      managedUpdate: { details: { installed: list.installed, proposed: selected,
        target: { provider: 'railway', workspaceId: row.workspaceId, workspaceName: label,
          projectId: row.projectId, projectName: row.name, environment: 'production' } } },
    });
    const saved = await store.reserveWorkspaceReview({ id: record.id, digest: record.digest, teamId: row.teamId, actorId: row.personId,
      requestKey, intentDigest, expiresAt: record.expiresAt, document: record });
    if (!saved || !isManagedWorkspaceUpdate(saved.document)) return { status: 409 };
    return { status: 201, body: planView(saved.document, row) };
  }

  async function resume(row: InstallationJournal, review: Review, saved: StoredWorkspaceReview, retry: boolean): Promise<Result> {
    if (!saved.managedUpdateSubmission || !saved.approvalId) return { status: 404 };
    if (saved.operation && !retry || !access(review)) return { status: 202, body: operationView(review, saved, row) };
    const outcome = await launch.executeManaged(review, saved, retry);
    if (outcome.status === 202) {
      const recorded = await store.readWorkspaceReview(saved.id, saved.actorId);
      return { status: 202, body: operationView(review, recorded ?? saved, row) };
    }
    if (outcome.status === 422 && !access(review)) return { status: 202, body: operationView(review, saved, row) };
    return outcome.status === 412 ? { status: 409, reason: outcome.reason } : outcome;
  }

  async function apply(row: InstallationJournal, review: Review, saved: StoredWorkspaceReview, key: string, approval: Approval): Promise<Result> {
    const intentDigest = updateDigest([key, approval]).slice(7);
    if (saved.managedUpdateSubmission) {
      return saved.managedUpdateSubmission.intentDigest === intentDigest ? resume(row, review, saved, false) : { status: 409 };
    }
    const approvedAt = Date.parse(approval.approvedAt);
    const expiresAt = Date.parse(approval.approvalExpiresAt);
    if (approval.digest !== saved.digest || !Number.isFinite(approvedAt) || !Number.isFinite(expiresAt) ||
        approvedAt > Date.now() + 5000 || approvedAt >= expiresAt || expiresAt <= Date.now() ||
        expiresAt !== Date.parse(saved.expiresAt) || !/^[0-9a-f-]{36}$/.test(approval.approvalId)) return { status: 409 };
    const offer = (await eligible(row))?.offers.find(({ releaseId }) => releaseId === review.release.id);
    if (offer?.packageDigest !== review.release.pin.digest || row.packageReleaseId !== review.expected.releaseId) {
      return { status: 409, reason: 'The installed or offered release changed. Check for updates again.' };
    }
    const claim = await store.approveWorkspaceReview(saved.id, row.personId, saved.digest, approval.approvalId, now());
    if (claim?.approvalId !== approval.approvalId) return { status: 409 };
    const submitted = await store.submitManagedWorkspaceUpdate(saved.id, row.personId, approval.approvalId,
      { submittedAt: now(), intentDigest, actorRef: approval.actorRef });
    return submitted ? resume(row, review, submitted, false) : { status: 409 };
  }

  const bind = (name: string, execute: (row: InstallationJournal, groups: Groups, body: unknown, key: string) => Promise<Result>) => {
    const operation = contract.operations.get(name)!;
    const params = declaredParameters(contract.api, operation);
    return { method: operation.method, path: operationPath(contract.base, operation), async request(request: Request, groups: Groups) {
      try {
        const bearer = request.headers.get('authorization')?.match(/^Bearer ([^\s,]+)$/i)?.[1];
        const proof = bearer && readManagedUpdateProof(bearer);
        if (!proof) return productProblem(401);
        const row = await store.managedUpdateJournal(proof.claims.sub);
        if (!row?.projectId || !row.managedUpdateKey) return productProblem(404);
        const url = new URL(request.url);
        const body = new Uint8Array(await request.arrayBuffer());
        const key = request.headers.get('Idempotency-Key') ?? undefined;
        if (url.search || !verifyManagedUpdateProof(proof, row.managedUpdateKey, {
          issuer: row.projectId, audience: apiOrigin, method: request.method, path: url.pathname, body, requestKey: key,
        })) return productProblem(401);
        const signed = async (result: Response) => {
          const text = await result.text();
          const headers = new Headers(result.headers);
          headers.set(managedUpdateReplyHeader, signUpdateReply(signingKey, proof.claims, result.status, text));
          return new Response(text, { status: result.status, headers });
        };
        const member = await store.getTeamMember(row.teamId, row.personId);
        if (!member.ok || member.value.role !== 'owner') return signed(productProblem(404));
        if (request.method === 'GET' && !await store.claimManagedUpdateRead(row.id, proof.claims.jti,
          new Date(proof.claims.exp * 1000).toISOString())) return signed(productProblem(401));
        const checked = validateParameters(contract.api, params.filter(({ in: place }) => place !== 'header'), groups);
        if (!checked.valid || params.some((param) => param.in === 'header' && !validateAgainst(contract.api, param.schema, key).ok)) {
          return signed(productProblem(400));
        }
        let input: unknown;
        const spec = contract.api.paths[operation.path][operation.method.toLowerCase()];
        if (spec.requestBody) {
          try { input = JSON.parse(Buffer.from(body).toString()); } catch { return signed(productProblem(400)); }
          if (!validateRequestBody(contract.api, name, input).ok) return signed(productProblem(400));
        } else if (body.length) return signed(productProblem(400));
        const result = await execute(row, checked.input, input, key ?? '');
        if (!('body' in result)) return signed(productProblem(result.status, result.reason));
        if (!validateResponse(contract.api, name, result.status, result.body).ok) return signed(productProblem(503));
        return signed(Response.json(result.body, { status: result.status, headers: { 'Cache-Control': 'no-store' } }));
      } catch {
        return productProblem(503);
      }
    } };
  };

  return {
    planView, operationView, readBoundReview,
    routes: [
      bind('getManagedWorkspaceUpdates', discover),
      bind('planManagedWorkspaceUpdate', (row, _scope, input, key) => preview(row, key, input as Schemas['WorkspaceUpdateSelection'])),
      bind('applyManagedWorkspaceUpdate', async (row, { path }, input, key) => {
        const target = await readBoundReview(row, String(path.planId));
        return target ? apply(row, target.review, target.saved, key, input as Approval) : { status: 404 };
      }),
      bind('getManagedWorkspaceUpdateOperation', async (row, { path }) => {
        const target = await readBoundReview(row, String(path.operationId));
        return target?.saved.managedUpdateSubmission ? { status: 200, body: operationView(target.review, target.saved, row) } : { status: 404 };
      }),
      bind('retryManagedWorkspaceUpdate', async (row, { path }, _input, key) => {
        const target = await readBoundReview(row, String(path.operationId));
        if (!target?.saved.managedUpdateSubmission) return { status: 404 };
        if (!access(target.review)) return { status: 202, body: operationView(target.review, target.saved, row) };
        const claimed = await store.claimManagedUpdateRetry(target.saved.id, updateDigest(key).slice(7));
        return claimed ? resume(row, target.review, target.saved, true)
          : { status: 202, body: operationView(target.review, target.saved, row) };
      }),
      bind('verifyManagedWorkspaceUpdate', async (row, { path }, input) => {
        const target = await readBoundReview(row, String(path.operationId));
        if (!target?.saved.approvalId || !target.saved.operation) return { status: 409 };
        const progress = operationView(target.review, target.saved, row);
        if (target.saved.completedAt && progress.observed?.digest === (input as Schemas['ManagedWorkspaceUpdateVerification']).packageDigest) {
          return { status: 200, body: progress };
        }
        if (row.packageReleaseId !== target.review.release.id || row.updateOperationId !== target.review.id) return { status: 409 };
        if (progress.workspaceUpdate?.phase !== 'awaiting_owner_check' && progress.workspaceUpdate?.phase !== 'verified' ||
            (input as Schemas['ManagedWorkspaceUpdateVerification']).packageDigest !== progress.observed?.digest) return { status: 409 };
        const saved = await store.finishManagedWorkspaceUpdate(target.review.id, row.personId, target.saved.approvalId, now());
        return saved ? { status: 200, body: operationView(target.review, saved, row) } : { status: 409 };
      }),
    ],
  };
}
