import { createHash, randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import { paginateById } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import { composeDependencies } from '../../manifest/src/deployment-dependencies.ts';
import type { Store } from '@platfolio/contracts';
import { GithubComposePathSchema, GithubTaggedComposeSourceSchema, type GithubComposeRead, type GithubComposeFile } from '../../contracts/src/github-connection.ts';
import { appDraftDefinitionDigest, composeRuntimeSource, hashComposeDefinition, type AppDraft } from '../../contracts/src/app-draft.ts';
import type { SpokeAcquiredRelease } from '../../contracts/src/spoke-acquisition.ts';
import { acquiredDeployment } from './acquired-release.ts';
import { validateMaintainerHosting } from './maintainer-hosting.ts';
import { exactAcquiredRecipe } from './acquired-recipe.ts';
import { composeDefinition, inspectComposeSource, type ComposeIssue } from '@platfolio/manifest';

type App = components['schemas']['App'];
type AppCreate = components['schemas']['AppCreate'];
type Definition = components['schemas']['AppDeploymentDefinition'];
type Operation = components['schemas']['Operation'];
export type AppDraftScope = { teamId: string; personId: string };
type DraftStore = Pick<Store, 'getTeamMember' | 'reserveAppDraft' | 'findAppDraft' | 'listAppDrafts' | 'findAppDraftByOperation' | 'listAppWork' |
  'withAppDeploymentExecution' | 'latestAppDeployment' |
  'findAppDraftByRequest' | 'listAppEnvironments' | 'readSpokeAcquisition' | 'workspaceReviewCompleted' | 'reviseAppDraft' | 'findAppDefinition'>;
export type ReadCompose = (scope: AppDraftScope & { appId?: string }, source: GithubComposeRead) => Promise<GithubComposeFile | undefined>;

export type VerifyAcquisition = (scope: AppDraftScope, target: { id: string; name: string }, receipt: SpokeAcquiredRelease['acquisition']) => Promise<boolean>;
export type AppDraftInputs = { readCompose?: ReadCompose | undefined; verifyAcquisition?: VerifyAcquisition | undefined };

const sha256 = (text: string) => 'sha256:' + createHash('sha256').update(text).digest('hex');

function projectedIssues(issues: ComposeIssue[]): Definition['issues'] {
  return issues.slice(0, 100).map(({ path, message, code }) => ({
    code: code === 'compose-unsupported' || code === 'compose-bind-mount' || code === 'compose-unknown-field'
      ? 'unsupported_capability' : 'invalid_request',
    field: path.slice(0, 160), message: message.slice(0, 1000),
  }));
}

function sourceReference(compose: NonNullable<AppDraft['compose']>): components['schemas']['ComposeSourceReference'] {
  const { filename, text, repositorySource } = compose;
  return { filename, digest: sha256(text), ...(repositorySource ? { repository: repositorySource.repository, commit: repositorySource.commit, ...(repositorySource.tag ? { tag: repositorySource.tag } : {}) } : {}) };
}

export function appSourcePin(compose: AppDraft['compose']): App['source'] {
  if (!compose?.repositorySource) return;
  const { digest: composeDigest, repositorySource: { repository, commit, composePath, tag } } = compose;
  return { kind: 'source', sourceCommit: commit, ...(tag ? { sourceTag: tag } : {}), composeDigest,
    digest: sha256(JSON.stringify([repository, commit, composePath, composeDigest])) };
}

function inspectCompose(draft: NonNullable<AppDraft['compose']>): Definition {
  const { digest, repositorySource } = draft;
  const source = composeRuntimeSource(draft);
  const inspected = inspectComposeSource(source);
  let dependencies: Definition['dependencies'];
  if (!inspected.issues.some(({ code }) => code === 'compose-yaml')) {
    try {
      const declared = composeDependencies(source);
      if (declared.length) dependencies = declared;
    } catch {
      inspected.issues.push({ path: 'x-platfolio.dependencies', code: 'compose-dependencies',
        message: 'Review the deployment dependency declarations and their runtime inputs.' });
    }
  }
  const compose = sourceReference(draft);
  const defaults = draft.hostingDefaults;
  const hostingDefaults = defaults && { ...compose, filename: defaults.filename, digest: defaults.digest };
  return { sourceKind: repositorySource ? 'compose' : 'compose_document', definitionDigest: digest, compose, ...(hostingDefaults ? { hostingDefaults } : {}),
    ...(draft.overrides?.length ? { overrides: draft.overrides.map(({ filename, digest }) => ({ ...compose, filename, digest })) } : {}),
    ...(draft.availableProfiles?.length ? { availableProfiles: draft.availableProfiles } : {}),
    ...(draft.profiles?.length ? { profiles: draft.profiles } : {}),
    ...(dependencies ? { dependencies } : {}),
    services: inspected.services.slice(0, 100).map(({ pullPolicy: _policy, ...service }) => service), issues: projectedIssues(inspected.issues) };
}

export function appDrafts(store: DraftStore, siteOrigin: string, installationId: string, inputs: AppDraftInputs = {}) {
  async function receiptDefinition(draft: AppDraft) {
    if (!draft.acquisition) return;
    const acquired = await store.readSpokeAcquisition(draft.teamId, draft.acquisition.receiptId);
    const release = acquired && acquiredDeployment(acquired);
    if (release?.definition.definitionDigest === draft.acquisition.recipeDigest &&
      release.definition.releaseId === draft.acquisition.releaseId) return release;
    throw new Error('The app no longer matches its verified acquisition');
  }

  async function definition(draft: AppDraft) {
    if (draft.compose) return inspectCompose(draft.compose);
    return (await receiptDefinition(draft))!.definition;
  }

  async function operation(draft: AppDraft): Promise<Operation> {
    const inspection = await definition(draft);
    const blockers = inspection.issues;
    return {
      id: draft.operationId, scope: { installationId, teamId: draft.teamId, appId: draft.id },
      action: 'prepare_app', state: blockers.length ? 'failed' : 'succeeded', createdAt: draft.createdAt, blockers,
      evidence: [{ source: 'platfolio', freshness: 'current', observedAt: draft.createdAt, result: blockers.length ? 'failed' : 'verified',
        reference: appDraftDefinitionDigest(draft) }],
      link: { rel: 'operation', href: new URL('/dashboard/operations/' + draft.operationId, siteOrigin).href },
    };
  }

  async function isArchived(draft: AppDraft, environments: readonly { name: string }[]) {
    if (!environments.length) return false;
    const latest = await Promise.all(environments.map(({ name }) =>
      store.latestAppDeployment({ teamId: draft.teamId, appId: draft.id, environment: name })));
    return latest.every(record => record?.action === 'remove');
  }

  async function present(draft: AppDraft, knownArchived?: boolean): Promise<App> {
    const [environments, release, starter] = await Promise.all([
      store.listAppEnvironments(draft.teamId, draft.id), receiptDefinition(draft),
      draft.starterReviewId ? store.workspaceReviewCompleted(draft.teamId, draft.starterReviewId) : undefined,
    ]);
    const archived = knownArchived ?? await isArchived(draft, environments);
    const pending = draft.starterReviewId && !starter;
    const source = release?.source ?? appSourcePin(draft.compose);
    return { id: draft.id, teamId: draft.teamId, slug: draft.slug, displayName: draft.displayName, kind: draft.kind,
      state: archived ? 'archived' : pending || draft.compose && inspectCompose(draft.compose).issues.length ? 'preparing' : 'ready',
      environments: environments.map(({ name }) => name), latestOperationId: draft.operationId, ...(source ? { source } : {}) };
  }

  async function accepted(draft: AppDraft) {
    const body = await operation(draft);
    return { status: 202, body, location: body.link.href } as const;
  }

  function conflict() {
    return { status: 409, reason: 'The app name or request key already belongs to a different draft.' } as const;
  }

  async function prepareAcquisition(scope: AppDraftScope, input: AppCreate, selected: components['schemas']['AcquiredInput'], key: string) {
    const current = input.appId ? await store.findAppDraft(scope.teamId, { id: input.appId }) : undefined;
    if (input.appId && !current?.acquisition) return { status: 404 } as const;
    const slug = current?.slug ?? input.slug;
    const displayName = current?.displayName ?? input.displayName;
    if (!slug || !displayName) return { status: 422, reason: 'Choose a name for the new acquired app.' } as const;
    const requestDigest = sha256(key);
    const inputDigest = sha256(JSON.stringify([slug, displayName, selected.receiptId, selected.releaseId, ...(current ? [current.id] : [])]));
    const prior = await store.findAppDraftByRequest(scope.teamId, scope.personId, requestDigest);
    if (prior) return prior.inputDigest === inputDigest ? accepted(prior) : conflict();
    const record = await store.readSpokeAcquisition(scope.teamId, selected.receiptId);
    if (!record || record.receipt.releaseId !== selected.releaseId) return { status: 404 } as const;
    let release: ReturnType<typeof acquiredDeployment>;
    try { release = acquiredDeployment(record); }
    catch { return { status: 422, reason: 'The saved release recipe could not be verified.' } as const; }
    if (!release) return { status: 422, reason: 'Start a source project to use this starter template.' } as const;
    if (current && (release.kind !== current.kind ||
        (await receiptDefinition(current))?.definition.listingId !== release.definition.listingId)) {
      return { status: 422, reason: 'Choose an acquired release from this app’s existing Platforms listing.' } as const;
    }
    const id = current?.id ?? randomUUID();
    if (!await inputs.verifyAcquisition?.(scope, { id, name: slug }, record.acquisition)) {
      return { status: 503, reason: 'Platfolio couldn’t verify the acquired images. Check registry access and retry.' } as const;
    }
    const draft = { id, teamId: scope.teamId, authorId: scope.personId, operationId: randomUUID(),
      slug, displayName, kind: release.kind, requestDigest, inputDigest, createdAt: new Date().toISOString(),
      acquisition: { receiptId: selected.receiptId, releaseId: selected.releaseId, recipeDigest: release.definition.definitionDigest } };
    if (current) {
      const revised = await store.withAppDeploymentExecution(id, async () => {
        const work = await store.listAppWork({ ...scope, appId: id, limit: 1 });
        if (work.length) return { status: 409, reason: 'Use a reviewed release update for an app with deployment history.' } as const;
        const saved = await store.reviseAppDraft(draft, current.operationId);
        return saved ? accepted(saved) : conflict();
      });
      return revised ?? conflict();
    }
    const saved = await store.reserveAppDraft(draft);
    return saved ? accepted(saved) : conflict();
  }

  async function prepare(scope: AppDraftScope, input: AppCreate, requestKey: string) {
    const member = await store.getTeamMember(scope.teamId, scope.personId);
    if (!member.ok) return { status: 404 } as const;
    if (member.value.role !== 'owner') return { status: 403 } as const;
    const selected = input.source;
    if (selected.kind === 'acquisition') return prepareAcquisition(scope, input, selected, requestKey);
    if (selected.kind !== 'compose' && selected.kind !== 'compose_document') {
      return { status: 422, reason: 'Choose Compose source to prepare this app.' } as const;
    }
    const current = input.appId ? await store.findAppDraft(scope.teamId, { id: input.appId }) : undefined;
    if (input.appId && !current?.compose) return { status: 404 } as const;
    const slug = current?.slug ?? input.slug;
    const displayName = current?.displayName ?? input.displayName;
    if (!slug || !displayName) return { status: 422, reason: 'Provide the app name and URL name.' } as const;
    const linked = selected.kind === 'compose' ? selected : selected.source;
    const source = linked && GithubTaggedComposeSourceSchema.safeParse({
      repository: linked.repository, tag: linked.tag, composePath: linked.composePath,
    });
    if (linked && (linked.connectionId && linked.connectionId !== 'github' || !source?.success)) {
      return { status: 422, reason: 'Choose a GitHub connection, repository, existing Git tag, and relative Compose path.' } as const;
    }
    const sourceInput = source?.success ? source.data : undefined;
    const uploaded = selected.kind === 'compose_document' ? { filename: selected.filename, text: selected.text } : undefined;
    const attachment = selected.kind === 'compose_document' ? selected.hostingDefaults : undefined;
    const requestedDefaults = linked?.hostingDefaultsPath;
    const defaultsPath = sourceInput && requestedDefaults !== null
      ? requestedDefaults ?? posix.join(posix.dirname(sourceInput.composePath), '.platfolio/hosting.yaml') : undefined;
    if ((linked && attachment) || (defaultsPath && (!GithubComposePathSchema.safeParse(defaultsPath).success ||
        !/\.ya?ml$/i.test(defaultsPath) || defaultsPath === sourceInput?.composePath || linked?.overrides?.includes(defaultsPath)))) {
      return { status: 422, reason: 'Choose a separate hosting YAML file in the selected Compose project.' } as const;
    }
    const overrides = linked?.overrides ?? [];
    const profiles = linked?.profiles ?? [];
    if (overrides.includes(sourceInput?.composePath ?? '') || overrides.some((path) => !GithubComposePathSchema.safeParse(path).success) ||
      new Set(overrides).size !== overrides.length || new Set(profiles).size !== profiles.length) {
      return { status: 422, reason: 'Choose each relative Compose file and profile once.' } as const;
    }
    const requestDigest = sha256(requestKey);
    const inputDigest = sha256(JSON.stringify([slug, displayName, uploaded ?? null, sourceInput
      ? [sourceInput.repository.toLowerCase(), sourceInput.tag, sourceInput.composePath] : null,
      ...(current || overrides.length || profiles.length ? [current?.id, overrides, profiles] : []),
      ...(requestedDefaults !== undefined || attachment ? [requestedDefaults, attachment] : [])]));
    const prior = await store.findAppDraftByRequest(scope.teamId, scope.personId, requestDigest);
    if (prior) return prior.inputDigest === inputDigest ? accepted(prior) : conflict();
    const found = sourceInput && await inputs.readCompose?.(scope, { ...sourceInput, ...(defaultsPath ? { hostingDefaultsPath: defaultsPath } : {}) });
    if (sourceInput && !found) {
      return { status: 422, reason: 'Check GitHub repository access, the selected Git tag, and the Compose path, then retry.' } as const;
    }
    if (uploaded && found && uploaded.text !== found.text) {
      return { status: 422, reason: 'The uploaded file differs from the file at the selected GitHub tag.' } as const;
    }
    const text = found?.text ?? uploaded?.text ?? '';
    const filename = found?.composePath ?? uploaded?.filename ?? '';
    if (!text || Buffer.byteLength(text) > 1_048_576 || Buffer.from(text).toString('utf8') !== text ||
      !filename || (!found && /[\u0000-\u001f\u007f/\\]/.test(filename))) {
      return { status: 422, reason: 'Choose a UTF-8 Compose file up to 1 MiB and provide its filename.' } as const;
    }
    const files = found && overrides.length ? await Promise.all(overrides.map((composePath) => inputs.readCompose?.(scope,
      { repository: found.repository, commit: found.commit, ...(found.tag ? { tag: found.tag } : {}), composePath }))) : [];
    if (files.some((file) => !file || file.commit !== found?.commit) ||
      Buffer.byteLength(text) + files.reduce((size, file) => size + Buffer.byteLength(file?.text ?? ''), 0) > 1_048_576) {
      return { status: 422, reason: 'Choose readable Compose files from the same tag with at most 1 MiB of combined content.' } as const;
    }
    const documents = [text, ...files.flatMap((file) => file ? [file.text] : [])];
    const inlineCredential = documents.flatMap((document) => inspectComposeSource(document).issues)
      .find(({ code }) => code === 'compose-inline-credential');
    if (inlineCredential) {
      return { status: 422, reason: `${inlineCredential.path} contains a credential value or default. Choose the repository’s hosting Compose file, or use a variable reference without a default and set the value in the workspace Vault.` } as const;
    }
    const resolved = composeDefinition(documents, filename, profiles, Boolean(found));
    if (resolved.issues.length) {
      const { path, message } = resolved.issues[0]!;
      return { status: 422, reason: path + ': ' + message } as const;
    }
    const inspected = inspectComposeSource(resolved.text);
    if (!inspected.services.length || inspected.issues.some(({ code, path }) => code === 'compose-yaml' || code === 'compose-shape' && path.startsWith('file'))) {
      return { status: 422, reason: inspected.issues.find(({ path }) => path === 'include')?.message ??
        'Provide a valid Compose document with at least one service.' } as const;
    }
    if (inspected.services.length > 100) return { status: 422, reason: 'Choose a Compose definition with up to 100 services.' } as const;
    const repositorySource = found && { repository: found.repository, commit: found.commit, composePath: found.composePath, ...(found.tag ? { tag: found.tag } : {}) };
    const repositoryDefaults = found?.hostingDefaults;
    if (defaultsPath && (repositoryDefaults?.filename !== defaultsPath ||
        repositoryDefaults?.state === 'unreadable' || typeof requestedDefaults === 'string' && repositoryDefaults?.state !== 'read')) {
      return { status: 422, reason: 'Check the selected hosting YAML file and GitHub access, or continue without defaults.' } as const;
    }
    const attached = attachment ?? (defaultsPath && repositoryDefaults?.state === 'read' ? repositoryDefaults : undefined);
    let hostingDefaults;
    if (attached) {
      const { filename: path, text: yaml } = attached;
      if (!GithubComposePathSchema.safeParse(path).success || !/\.ya?ml$/i.test(path) || path === filename ||
          Buffer.byteLength(yaml) > 131072 || Buffer.from(yaml).toString('utf8') !== yaml) {
        return { status: 422, reason: 'Choose a separate UTF-8 hosting YAML file up to 128 KiB.' } as const;
      }
      const error = validateMaintainerHosting(yaml, resolved.text);
      if (error) return { status: 422, reason: error } as const;
      hostingDefaults = { filename: path, text: yaml, digest: sha256(yaml) };
    }
    const versioned = current || files.length || resolved.availableProfiles.length || hostingDefaults;
    const definition = { filename, text, ...(hostingDefaults ? { hostingDefaults } : {}), ...(repositorySource ? { repositorySource } : {}),
      ...(versioned ? { versioned: true as const, effective: resolved.text, profiles, availableProfiles: resolved.availableProfiles,
        overrides: files.flatMap((file) => file ? [{ filename: file.composePath, text: file.text, digest: sha256(file.text) }] : []) } : {}) };
    const draft = { id: current?.id ?? randomUUID(), teamId: scope.teamId, authorId: scope.personId,
      operationId: randomUUID(), slug, displayName, kind: current?.kind ?? 'hosted_application' as const,
      requestDigest, inputDigest, createdAt: new Date().toISOString(),
      compose: { ...definition, digest: hashComposeDefinition(definition) } };
    const saved = current ? await store.reviseAppDraft(draft, current.operationId) : await store.reserveAppDraft(draft);
    return saved ? accepted(saved) : conflict();
  }

  return {
    prepare,
    async list(scope: AppDraftScope, query: { kind?: string; q?: string; limit?: number; cursor?: string }) {
      if (!(await store.getTeamMember(scope.teamId, scope.personId)).ok) return;
      const q = query.q?.trim().toLowerCase();
      const drafts = (await store.listAppDrafts(scope.teamId)).filter(({ slug, displayName, kind }) =>
        (!query.kind || query.kind === kind) && (!q || slug.includes(q) || displayName.toLowerCase().includes(q)));
      const visible = await Promise.all(drafts.map(async draft => await isArchived(draft,
        await store.listAppEnvironments(draft.teamId, draft.id)) ? undefined : draft));
      const page = paginateById(visible.filter(draft => draft !== undefined), query.limit ?? 30, query.cursor,
        [scope.teamId, scope.personId, query.kind, q]);
      return { ...page, items: await Promise.all(page.items.map(draft => present(draft, false))) };
    },
    async read(scope: AppDraftScope, address: { id: string } | { slug: string }) {
      if (!(await store.getTeamMember(scope.teamId, scope.personId)).ok) return;
      const draft = await store.findAppDraft(scope.teamId, address);
      return draft && present(draft);
    },
    async inspect(scope: AppDraftScope, appId: string, digest?: string) {
      if (!(await store.getTeamMember(scope.teamId, scope.personId)).ok) return;
      const draft = digest ? await store.findAppDefinition(scope.teamId, appId, digest) : await store.findAppDraft(scope.teamId, { id: appId });
      return draft && definition(draft);
    },
    async source(scope: AppDraftScope, appId: string, digest?: string, path?: string) {
      const member = await store.getTeamMember(scope.teamId, scope.personId);
      if (!member.ok) return { status: 404 } as const;
      if (member.value.role !== 'owner') return { status: 403 } as const;
      const draft = digest ? await store.findAppDefinition(scope.teamId, appId, digest) : await store.findAppDraft(scope.teamId, { id: appId });
      if (!draft?.compose || hashComposeDefinition(draft.compose) !== draft.compose.digest) return { status: 404 } as const;
      const source = sourceReference(draft.compose);
      const file = path && path !== source.filename ? [...(draft.compose.overrides ?? []), ...(draft.compose.hostingDefaults ? [draft.compose.hostingDefaults] : [])].find(({ filename }) => filename === path) : undefined;
      if (path && path !== source.filename && !file) return { status: 404 } as const;
      return { status: 200, body: file ? { source: { ...source, filename: file.filename, digest: file.digest }, text: file.text }
        : { source, text: draft.compose.text } } as const;
    },
    async releaseRecipe(scope: AppDraftScope, appId: string, digest: string) {
      const member = await store.getTeamMember(scope.teamId, scope.personId);
      if (!member.ok) return { status: 404 } as const;
      if (member.value.role !== 'owner') return { status: 403 } as const;
      const draft = await store.findAppDefinition(scope.teamId, appId, digest);
      if (!draft?.acquisition || draft.acquisition.recipeDigest !== digest) return { status: 404 } as const;
      const saved = await store.readSpokeAcquisition(scope.teamId, draft.acquisition.receiptId);
      if (!saved) return { status: 503, reason: 'The retained recipe is unavailable. Open the acquisition and check its saved release.' } as const;
      const body = (() => {
        try { return exactAcquiredRecipe(saved); }
        catch { return undefined; }
      })();
      if (body?.definitionDigest !== digest || body.releaseId !== draft.acquisition.releaseId) {
        return { status: 409, reason: 'The retained recipe no longer matches the saved release.' } as const;
      }
      return { status: 200, body } as const;
    },
    async readOperation(personId: string, operationId: string) {
      const draft = await store.findAppDraftByOperation(operationId);
      if (!draft || !(await store.getTeamMember(draft.teamId, personId)).ok) return;
      return accepted(draft);
    },
  };
}
