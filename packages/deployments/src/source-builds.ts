import { createHash, randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import { inspectComposeSource } from '@platfolio/manifest';
import { activeBuild, type AppBuild, type BuildDispatchInput } from '../../contracts/src/app-build.ts';
import { composeRuntimeSource } from '../../contracts/src/app-draft.ts';
import type { AppDeploymentAddress } from '../../contracts/src/app-deployment.ts';
import { GithubBuildRequestSchema, type GithubBuildObservation, type GithubBuildRequest, type GithubBuildResult } from '../../contracts/src/github-build.ts';
import { registryBuildNamespace, type SpokeBuildImages, type SpokeVerifiedBuild } from '../../contracts/src/spoke-registry-key.ts';
import { appSourcePin, type AppDraftScope, type ReadCompose } from './app-drafts.ts';
import { buildArtifactReport, sameBuildArtifactReport } from './build-artifact-report.ts';
import { operationQueue } from './operation-queue.ts';
import { buildSourcePin, verifiedBuildPin } from './verified-build.ts';
import { deploymentRead, type DeploymentRead } from './deployment-evidence.ts';

type Operation = components['schemas']['Operation'];
type Address = AppDraftScope & { appId: string; environment: string };
type BuildStore = Pick<Store, 'reserveAppBuild' | 'readAppBuild' | 'pendingAppBuilds' | 'writeAppBuild' |
  'withAppDeploymentExecution' | 'getTeamMember' | 'findAppDraft' | 'listAppEnvironments' | 'workspaceReviewCompleted'>;
type ReportAssignment = { buildId: string; attempt: number };
export type SourceBuildWorker = {
  readCompose?: ReadCompose | undefined;
  beginWorkflow?(appId: string, start: (pin: NonNullable<AppBuild['githubBinding']>) => Promise<void>): Promise<boolean>;
  dispatch(input: GithubBuildRequest): Promise<GithubBuildResult | undefined>;
  observe(input: GithubBuildObservation): Promise<GithubBuildResult | undefined>;
  verify(input: SpokeBuildImages): Promise<SpokeVerifiedBuild | undefined>;
  releaseImage?(input: { source: NonNullable<Parameters<ReadCompose>[1]>; service: string; singleBuild: boolean }, appId?: string): Promise<string | undefined>;
  resolveImage?(image: string, appId?: string): Promise<string | undefined>;
  collectImage?(input: { app: string; service: string; image: string }, appId?: string): Promise<{
    artifact: SpokeVerifiedBuild['artifacts'][number]; verifiedAt: string; upstream: string;
  } | undefined>;
};

const buildProblems = {
  connection: { label: 'GitHub access needs attention',
    message: 'Check the GitHub connection and grant Actions write to the selected repository before retrying.' },
  source: { label: 'The source definition changed',
    message: 'Check the selected Git tag and saved Compose files. Prepare a new candidate if the source changed.' },
  workflow: { label: 'The build workflow needs attention',
    message: 'Configure the selected workflow for Platfolio dispatch at the approved commit.' },
  run_failed: { label: 'The GitHub build failed',
    message: 'GitHub reported a failed run. Open the run for details or retry this commit.' },
  unconfirmed: { label: 'GitHub has not confirmed the build',
    message: 'GitHub has not confirmed this dispatch. Retry to look up the same run.' },
  registry: { label: 'Build images could not be verified',
    message: 'Check that every reported digest is available in the spoke registry, then retry image verification.' },
} satisfies { [Reason in NonNullable<AppBuild['reason']>]: { label: string; message: string } };

function publicRun({ source, runId }: AppBuild) {
  return runId ? 'https://github.com/' + source.repository + '/actions/runs/' + runId : undefined;
}
export function buildOperationState(state: AppBuild['state']): Operation['state'] {
  if (state === 'dispatching' || state === 'running') return 'applying';
  return state === 'awaiting_artifacts' ? 'verifying' : state;
}

function buildEvidence({ state, reason, source, updatedAt, artifactReport, verifiedArtifacts }: AppBuild,
  github: string | undefined, digest: string | undefined): Operation['evidence'] {
  const result = state === 'succeeded' || state === 'awaiting_artifacts' || reason === 'registry' ? 'verified'
    : state === 'failed' ? 'failed' : state === 'uncertain' ? 'unknown' : 'pending';
  return [{ source: 'ci', freshness: 'current', observedAt: updatedAt, result, reference: source.tag ?? 'Recorded source',
    ...(github ? { link: { rel: 'github-run', href: github } } : {}) }, ...(artifactReport ? [{ source: 'registry' as const,
    freshness: 'current' as const, result: digest ? 'verified' as const : reason === 'registry' ? 'failed' as const : 'pending' as const,
    observedAt: verifiedArtifacts?.verifiedAt ?? updatedAt, ...(digest ? { reference: digest } : {}) }] : [])];
}

function imageProgress(build: AppBuild): Operation['imagePreparation'] {
  return build.preparation?.entries.map(({ service, source, resolved }) => {
    const artifact = build.verifiedArtifacts?.artifacts.find((image) => image.service === service)
      ?? build.preparation?.collected?.find((image) => image.service === service);
    if (artifact) return { service, source, state: 'verified', artifact,
      evidence: { source: 'registry', freshness: 'current', result: 'verified', observedAt: build.updatedAt } };
    const state = build.state === 'failed' ? 'blocked' : build.state === 'queued' ? 'queued'
      : source === 'build' ? build.artifactReport ? 'verifying' : 'building' : resolved ? 'collecting' : 'verifying';
    return { service, source, state };
  });
}

export function sourceBuilds(store: BuildStore, siteOrigin: string, installationId: string, teamId: string, worker: SourceBuildWorker) {
  const now = () => new Date().toISOString();
  const scope = (build: AppBuild) => ({ installationId, teamId, appId: build.appId, environment: build.environment });
  function operation(build: AppBuild) {
    const { id, reason, createdAt, updatedAt, state } = build;
    const href = new URL('/dashboard/operations/' + id, siteOrigin).href;
    const github = publicRun(build);
    const observed = verifiedBuildPin(build);
    const prepared = imageProgress(build);
    const body: Operation = { id, scope: scope(build), action: 'build_source', state: buildOperationState(state), createdAt, updatedAt,
      link: { rel: 'operation', href }, before: buildSourcePin(build), retryable: (state === 'failed' || state === 'uncertain') && reason !== 'source',
      ...(prepared ? { imagePreparation: prepared, definitionDigest: build.composeDigest } : {}),
      ...(observed ? { observed } : {}),
      evidence: buildEvidence(build, github, observed?.digest),
      blockers: reason ? [{ code: reason === 'connection' ? 'provider_authorization_required'
        : reason === 'source' ? 'precondition_failed' : 'provider_unavailable', message: buildProblems[reason].message }] : [],
    };
    return { status: 202, body, location: href } as const;
  }

  async function authorizedApp(build: AppBuild) {
    const { actorId, appId, environment, source, composeDigest, definitionCommit } = build;
    const member = await store.getTeamMember(teamId, actorId);
    if (!member.ok || member.value.role !== 'owner') return false;
    const app = await store.findAppDraft(teamId, { id: appId });
    const definition = app?.compose?.repositorySource;
    if (app?.compose?.digest === composeDigest && definition?.repository === source.repository &&
      definition.commit === definitionCommit && appSourcePin(app.compose)?.digest === build.pinDigest &&
      (await store.listAppEnvironments(teamId, appId)).some(({ name, revision }) =>
        name === environment && (!build.preparation || revision === build.preparation.hostingRevision))) {
      return { ...app, compose: app.compose, definition };
    }
  }

  function write(record: AppBuild, patch: Partial<AppBuild>, delay = 0) {
    return store.writeAppBuild({ ...record, ...patch, revision: record.revision + 1,
      updatedAt: now(), nextCheck: new Date(Date.now() + delay).toISOString() });
  }

  async function collected(record: AppBuild, app: NonNullable<Awaited<ReturnType<typeof authorizedApp>>> & object) {
    const prep = record.preparation;
    if (!prep) return { record, artifacts: [] as SpokeVerifiedBuild['artifacts'] };
    let current = record;
    let collected = prep.collected ?? [];
    const upstream = { ...record.upstream };
    const entries = [...prep.entries];
    for (const [index, item] of entries.entries()) {
      if (item.source === 'build' || collected.some(({ service }) => service === item.service)) continue;
      const reference = item.resolved ?? item.reference ?? (app.definition.tag ? await worker.releaseImage?.({
        source: app.definition, service: item.service,
        singleBuild: inspectComposeSource(composeRuntimeSource(app.compose)).services.filter(({ source }) => source === 'build').length === 1,
      }, record.appId) : undefined);
      const pinned = item.resolved ?? (reference && await worker.resolveImage?.(reference, record.appId));
      if (!pinned || !/@sha256:[a-f0-9]{64}$/.test(pinned)) {
        await write(current, { state: 'failed', reason: 'registry' });
        return;
      }
      if (!item.resolved) {
        entries[index] = { ...item, resolved: pinned };
        const next = await write(current, { preparation: { ...prep, entries, ...(collected.length ? { collected } : {}) } });
        if (!next) return;
        current = next;
      }
      const result = await worker.collectImage?.({ app: app.slug, service: item.service, image: pinned }, record.appId);
      if (!result || result.artifact.service !== item.service || result.artifact.digest !== pinned.split('@')[1] ||
        !result.artifact.repository.endsWith('/' + registryBuildNamespace(teamId, app.slug) + '/' + item.service) || result.upstream !== pinned) {
        await write(current, { state: 'failed', reason: 'registry' });
        return;
      }
      collected = [...collected, result.artifact];
      upstream[item.service] = result.upstream;
      const next = await write(current, { preparation: { ...prep, entries, collected }, upstream });
      if (!next) return;
      current = next;
    }
    return { record: current, artifacts: collected };
  }

  async function execute(id: string) {
    const current = await store.readAppBuild(id);
    if (!current || current.teamId !== teamId || (!activeBuild(current.state) && current.state !== 'awaiting_artifacts') ||
      current.state === 'uncertain' || current.nextCheck > now()) return;
    const app = await authorizedApp(current);
    if (!app) {
      await write(current, { state: 'failed', reason: 'source' });
      return;
    }
    if (current.state === 'queued' && current.preparation?.entries.every(({ source }) => source !== 'build')) {
      const file = await worker.readCompose?.({ teamId, personId: current.actorId, appId: current.appId }, { ...app.definition, tag: current.source.tag });
      if (file?.commit !== current.source.commit || file.text !== app.compose.text) await write(current, { state: 'failed', reason: 'source' });
      else await write(current, { state: 'awaiting_artifacts' });
      return;
    }
    if (current.state === 'awaiting_artifacts') {
      const report = current.artifactReport;
      if (!report && !current.preparation?.entries.every(({ source }) => source !== 'build')) return;
      const verified = report && await worker.verify({ app: app.slug, artifacts: report.artifacts });
      if (report && (!verified || verified.artifacts.length !== report.artifacts.length ||
        verified.artifacts.some((artifact, index) => {
          const selected = report.artifacts[index]!;
          return artifact.service !== selected.service || artifact.digest !== selected.digest ||
            !artifact.repository.endsWith('/' + selected.repository) || selected.mediaType && artifact.mediaType !== selected.mediaType;
        }))) { await write(current, { state: 'failed', reason: 'registry' }); return; }
      const result = await collected(current, app);
      if (!result) return;
      const artifacts = [...(verified?.artifacts ?? []), ...result.artifacts].sort((a, b) => a.service.localeCompare(b.service));
      if (artifacts.length) await write(result.record, { state: 'succeeded', reason: undefined,
        verifiedArtifacts: { artifacts, verifiedAt: now() } });
      return;
    }
    const first = current.state === 'queued';
    if (first && current.source.commit !== current.definitionCommit) {
      const source = { ...app.definition, commit: current.source.commit, tag: current.source.tag };
      const file = await worker.readCompose?.({ teamId, personId: current.actorId, appId: current.appId }, source);
      if (file?.text !== app.compose.text) {
        await write(current, { state: 'failed', reason: 'source' });
        return;
      }
    }
    if (first && worker.beginWorkflow) {
      const started = await worker.beginWorkflow(current.appId, async githubBinding => {
        const row = await write(current, { state: 'dispatching', githubBinding });
        if (row) await dispatch(row, true);
      });
      if (!started) await write(current, { state: 'failed', reason: 'connection' });
      return;
    }
    const row = first ? await write(current, { state: 'dispatching' }) : current;
    if (!row) return;
    await dispatch(row, first);
  }

  async function dispatch(row: AppBuild, first: boolean) {
    const input = { ...row.source, buildId: row.id, attempt: row.attempt };
    const result = first ? await worker.dispatch(input) : await worker.observe({ ...input, ...(row.runId ? { runId: row.runId } : {}) });
    if (!result || result.state === 'unconfirmed') {
      // A known run can still be starting or temporarily unavailable. A dispatch with no run ID requires
      // reconciliation on retry, which searches by its unique workflow title instead of issuing another POST.
      if (!first && row.runId) await write(row, { state: 'running', reason: 'unconfirmed' }, 5000);
      else await write(row, { state: 'uncertain', reason: 'unconfirmed' });
      return;
    }
    if (result.state === 'blocked') {
      await write(row, { state: first || result.reason === 'source' ? 'failed' : 'uncertain', reason: result.reason });
      return;
    }
    if (row.repositoryId && result.repositoryId !== row.repositoryId) {
      await write(row, { state: 'failed', reason: 'source' });
      return;
    }
    const state = result.state === 'built' ? 'awaiting_artifacts' : result.state;
    await write(row, { state, runId: result.runId, repositoryId: result.repositoryId,
      reason: state === 'failed' ? 'run_failed' : undefined }, 5000);
  }

  const queue = operationQueue({
    pending: () => store.pendingAppBuilds(teamId, now()),
    run: ({ appId, id }) => store.withAppDeploymentExecution(appId, () => execute(id)),
    reportFailure: () => console.warn('The spoke could not reconcile a GitHub build.'),
  });
  return {
    async recordArtifacts(assignment: ReportAssignment, accept: (record: AppBuild) => boolean,
      input: components['schemas']['RegistryPushEvidence'], key: string): Promise<200 | 404 | 409 | 422 | 503> {
      const record = await store.readAppBuild(assignment.buildId);
      if (record?.teamId !== teamId || record.attempt !== assignment.attempt) return 404;
      return await store.withAppDeploymentExecution(record.appId, async () => {
        const current = await store.readAppBuild(record.id);
        if (current?.teamId !== teamId || current.attempt !== assignment.attempt) return 404;
        if (!current.runId || !current.repositoryId) return 503;
        if (!accept(current)) return 404;
        const app = await authorizedApp(current);
        if (!app) return 404;
        const report = buildArtifactReport(input, { slug: app.slug, teamId, compose: composeRuntimeSource(app.compose),
          ...(current.preparation ? { buildServices: current.preparation.entries.filter(({ source }) => source === 'build').map(({ service }) => service) } : {}) }, key,
          current.createdAt, Date.now());
        if (!report) return 422;
        if (current.artifactReport) return sameBuildArtifactReport(current.artifactReport, report) ? 200 : 409;
        if (current.state === 'failed') return 409;
        const saved = await write(current, { artifactReport: report });
        if (saved) queue.kick();
        return saved ? 200 : 503;
      }) ?? 503;
    },
    async request(address: Address, input: BuildDispatchInput, key: string) {
      if (address.teamId !== teamId) return { status: 404 } as const;
      const { personId: actorId, appId, environment } = address;
      const member = await store.getTeamMember(teamId, actorId);
      if (!member.ok) return { status: 404 } as const;
      if (member.value.role !== 'owner') return { status: 403 } as const;
      const app = await store.findAppDraft(teamId, { id: appId });
      const settings = (await store.listAppEnvironments(teamId, appId)).find(({ name }) => name === environment);
      if (!app || !settings) return { status: 404 } as const;
      const source = app.compose?.repositorySource;
      const pinned = appSourcePin(app.compose);
      if (!pinned || !source) return { status: 422, reason: 'Choose a saved GitHub Compose source before requesting a build.' } as const;
      if (app.starterReviewId && !await store.workspaceReviewCompleted(teamId, app.starterReviewId)) {
        return { status: 422, reason: 'Finish creating the starter repository before requesting a build.' } as const;
      }
      const tagInput = input.sourceTag ?? source.tag;
      if (!tagInput) return { status: 422, reason: 'Select an existing Git tag.' } as const;
      if (input.definitionDigest && (input.definitionDigest !== app.compose?.digest || input.definitionDigest !== settings.mappings.definitionDigest ||
        input.hostingRevision !== settings.revision || tagInput !== source.tag)) {
        return { status: 409, reason: 'The source or hosting settings changed. Reopen Configuration.' } as const;
      }
      const defaults = app.compose?.hostingDefaults;
      const found = await worker.readCompose?.(address, { repository: source.repository, tag: tagInput, composePath: source.composePath,
        ...(defaults ? { hostingDefaultsPath: defaults.filename } : {}) });
      const taggedDefaults = found?.hostingDefaults;
      const matchesDefaults = !defaults || taggedDefaults?.state === 'read' && taggedDefaults.filename === defaults.filename &&
        taggedDefaults.text === defaults.text && tagInput === source.tag;
      if (!found || !matchesDefaults || found.text !== app.compose!.text || found.tag !== tagInput ||
          (input.definitionDigest || defaults) && found.commit !== source.commit) {
        return { status: 422, reason: 'Choose an existing tag with the saved Compose file. Import again if the Compose definition has changed.' } as const;
      }
      const id = randomUUID();
      const selected = GithubBuildRequestSchema.safeParse({ repository: source.repository, commit: found.commit, tag: found.tag,
        workflow: input.workflowRef?.replace(/^\.github\/workflows\//, '') ?? 'build.yaml', buildId: id, attempt: 1 });
      if (!selected.success) return { status: 422, reason: 'Choose a Git tag and a workflow YAML file from the connected repository.' } as const;
      const { repository, commit, workflow, tag } = selected.data;
      const inspected = inspectComposeSource(composeRuntimeSource(app.compose!));
      const entries: NonNullable<AppBuild['preparation']>['entries'] = [];
      if (input.definitionDigest) for (const service of inspected.services) {
        const mapping = settings.mappings.services.find(({ service: name }) => name === service.name);
        if (!mapping) return { status: 422, reason: 'Save hosting settings for ' + service.name + ' before preparing its image.' } as const;
        if (mapping.placement?.kind === 'omit' || mapping.runtime !== 'container') continue;
        const mode = mapping.imageSource?.kind ?? (service.source === 'build' && (!service.image || service.pullPolicy === 'build')
          ? 'build' : service.source === 'image' || service.image && service.pullPolicy === 'always' ? 'compose_image' : undefined);
        if (!mode || mapping.buildTarget && mode === 'build') {
          return { status: 422, reason: 'Choose a supported image source and build target for ' + service.name + '.' } as const;
        }
        entries.push({ service: service.name, source: mode, ...(mode === 'compose_image' && service.image ? { reference: service.image } : {}) });
      }
      if (input.definitionDigest && !entries.length) return { status: 422, reason: 'Select at least one container to prepare.' } as const;
      const queued = await store.reserveAppBuild({ id, teamId, actorId, appId, environment, createdAt: now(),
        requestKey: createHash('sha256').update(key).digest('hex'), source: { repository, commit, workflow, ...(tag ? { tag } : {}) },
        composeDigest: app.compose!.digest, definitionCommit: source.commit, pinDigest: pinned.digest,
        ...(entries.length ? { preparation: { entries, hostingRevision: settings.revision } } : {}) });
      if (!queued) return { status: 409, reason: 'Check the current build or start a fresh request for this environment.' } as const;
      queue.kick();
      return operation(queued);
    },
    async read(personId: string, id: string) {
      const record = await store.readAppBuild(id);
      if (record?.teamId === teamId && record.actorId === personId && (await store.getTeamMember(teamId, personId)).ok) return operation(record);
    },
    async deployment(address: AppDeploymentAddress): Promise<DeploymentRead | undefined> {
      if (address.teamId !== teamId || !(await store.getTeamMember(teamId, address.personId)).ok) return;
      const record = await store.readAppBuild(address.id);
      if (!record || record.teamId !== teamId || record.appId !== address.appId || record.environment !== address.environment) return;
      const github = publicRun(record);
      const observed = verifiedBuildPin(record);
      return deploymentRead({ id: record.id, scope: scope(record), desired: observed ?? buildSourcePin(record), state: buildOperationState(record.state),
        evidence: buildEvidence(record, github, observed?.digest), ...(github ? { buildRun: github } : {}),
        ...(record.actorId === address.personId ? { operationId: record.id } : {}) }, record, 'build_source',
      record.reason && buildProblems[record.reason].label);
    },
    async retry(personId: string, id: string, key: string) {
      const record = await store.readAppBuild(id);
      if (!record || record.teamId !== teamId || record.actorId !== personId ||
        !(await store.getTeamMember(teamId, personId)).ok) return;
      if (!await authorizedApp(record)) return { status: 409, reason: 'Review the current source and request a fresh build.' } as const;
      const retryKey = createHash('sha256').update(key).digest('hex');
      const retryKeys = record.retryKeys ?? [];
      if (retryKeys.includes(retryKey)) return operation(record);
      if (record.reason === 'source' || record.attempt >= 1000 || retryKeys.length >= 1000) {
        return { status: 409, reason: 'Review the current source and request a fresh build.' } as const;
      }
      if (record.state !== 'failed' && record.state !== 'uncertain') return { status: 409, reason: 'This build has no failure to retry.' } as const;
      const next = record.state === 'uncertain' ? { state: record.runId ? 'running' as const : 'dispatching' as const }
        : record.reason === 'registry' ? { state: 'awaiting_artifacts' as const }
        : { state: 'queued' as const, attempt: record.attempt + 1, runId: undefined, artifactReport: undefined, githubBinding: undefined };
      const saved = await write(record, { ...next, reason: undefined, retryKeys: [...retryKeys, retryKey] });
      if (!saved) {
        const updated = await store.readAppBuild(id);
        if (updated?.retryKeys?.includes(retryKey)) return operation(updated);
        return { status: 409, reason: 'Reload the build to confirm its current state.' } as const;
      }
      queue.kick();
      return operation(saved);
    },
    close: queue.close,
  };
}
