import { createHash, randomUUID } from 'node:crypto';
import { paginateById } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import { GithubComposeSourceSchema, type GithubComposeSource, type GithubComposeFile } from '../../contracts/src/github-connection.ts';
import type { AppDraft } from '../../contracts/src/app-draft.ts';
import { inspectComposeSource, type ComposeIssue } from '@platfolio/manifest';

type App = components['schemas']['App'];
type AppCreate = components['schemas']['AppCreate'];
type Definition = components['schemas']['AppDeploymentDefinition'];
type Operation = components['schemas']['Operation'];
export type AppDraftScope = { teamId: string; personId: string };
type DraftStore = Pick<Store, 'getTeamMember' | 'reserveAppDraft' | 'findAppDraft' | 'listAppDrafts' | 'findAppDraftByOperation' | 'findAppDraftByRequest' | 'listAppEnvironments'>;
export type ReadCompose = (scope: AppDraftScope, source: GithubComposeSource) => Promise<GithubComposeFile | undefined>;

const sha256 = (text: string) => 'sha256:' + createHash('sha256').update(text).digest('hex');

function projectedIssues(issues: ComposeIssue[]): Definition['issues'] {
  return issues.slice(0, 100).map(({ path, message, code }) => ({
    code: code === 'compose-unsupported' || code === 'compose-bind-mount' || code === 'compose-unknown-field'
      ? 'unsupported_capability' : 'invalid_request',
    field: path.slice(0, 160), message: message.slice(0, 1000),
  }));
}

function sourceReference(compose: AppDraft['compose']): components['schemas']['ComposeSourceReference'] {
  const { filename, digest, repositorySource } = compose;
  return { filename, digest, ...(repositorySource ? { repository: repositorySource.repository, commit: repositorySource.commit } : {}) };
}

function definition(draft: AppDraft): Definition {
  const { digest, text, repositorySource } = draft.compose;
  const inspected = inspectComposeSource(text);
  return { sourceKind: repositorySource ? 'compose' : 'compose_document', definitionDigest: digest, compose: sourceReference(draft.compose),
    services: inspected.services.slice(0, 100), issues: projectedIssues(inspected.issues) };
}

export function appDrafts(store: DraftStore, siteOrigin: string, installationId: string, readCompose?: ReadCompose) {
  function operation(draft: AppDraft, inspection: Definition = definition(draft)): Operation {
    const blockers = inspection.issues;
    return {
      id: draft.operationId, scope: { installationId, teamId: draft.teamId, appId: draft.id },
      action: 'prepare_app', state: blockers.length ? 'failed' : 'succeeded', createdAt: draft.createdAt, blockers,
      evidence: [{ source: 'platfolio', freshness: 'current', observedAt: draft.createdAt, result: blockers.length ? 'failed' : 'verified',
        reference: draft.compose.digest }],
      link: { rel: 'operation', href: new URL('/dashboard/operations/' + draft.operationId, siteOrigin).href },
    };
  }

  async function present(draft: AppDraft): Promise<App> {
    const environments = await store.listAppEnvironments(draft.teamId, draft.id);
    const { repositorySource, digest } = draft.compose;
    return { id: draft.id, teamId: draft.teamId, slug: draft.slug, displayName: draft.displayName, kind: draft.kind,
      state: definition(draft).issues.length ? 'preparing' : 'ready', environments: environments.map(({ name }) => name),
      latestOperationId: draft.operationId,
      ...(repositorySource ? { source: { kind: 'source', sourceCommit: repositorySource.commit, composeDigest: digest,
        digest: sha256(JSON.stringify([repositorySource.repository, repositorySource.commit, repositorySource.composePath, digest])) } } : {}),
    };
  }

  function accepted(draft: AppDraft) {
    const body = operation(draft);
    return { status: 202, body, location: body.link.href } as const;
  }

  function conflict() {
    return { status: 409, reason: 'The app name or request key already belongs to a different draft.' } as const;
  }

  async function prepare(scope: AppDraftScope, input: AppCreate, requestKey: string) {
    const member = await store.getTeamMember(scope.teamId, scope.personId);
    if (!member.ok) return { status: 404 } as const;
    if (member.value.role !== 'owner') return { status: 403 } as const;
    const selected = input.source;
    if (selected.kind !== 'compose' && selected.kind !== 'compose_document') {
      return { status: 422, reason: 'Choose Compose source to prepare this app.' } as const;
    }
    const linked = selected.kind === 'compose' ? selected : selected.source;
    const source = linked && GithubComposeSourceSchema.safeParse({
      repository: linked.repository, commit: linked.commit, composePath: linked.composePath,
    });
    if (linked && (linked.connectionId && linked.connectionId !== 'github' || !source?.success)) {
      return { status: 422, reason: 'Choose a GitHub connection, repository, full commit SHA, and relative Compose path.' } as const;
    }
    const sourceInput = source?.success ? source.data : undefined;
    const uploaded = selected.kind === 'compose_document' ? { filename: selected.filename, text: selected.text } : undefined;
    const requestDigest = sha256(requestKey);
    const inputDigest = sha256(JSON.stringify([input.slug, input.displayName, uploaded ?? null, sourceInput
      ? [sourceInput.repository.toLowerCase(), sourceInput.commit, sourceInput.composePath] : null]));
    const prior = await store.findAppDraftByRequest(scope.teamId, scope.personId, requestDigest);
    if (prior) return prior.inputDigest === inputDigest ? accepted(prior) : conflict();
    const found = sourceInput && await readCompose?.(scope, sourceInput);
    if (sourceInput && !found) {
      return { status: 422, reason: 'Check GitHub repository access, the full commit SHA, and the Compose path, then retry.' } as const;
    }
    if (uploaded && found && uploaded.text !== found.text) {
      return { status: 422, reason: 'The uploaded file differs from the file at the selected GitHub commit.' } as const;
    }
    const text = found?.text ?? uploaded?.text ?? '';
    const filename = found?.composePath ?? uploaded?.filename ?? '';
    if (!text || Buffer.byteLength(text) > 1_048_576 || Buffer.from(text).toString('utf8') !== text ||
      !filename || (!found && /[\u0000-\u001f\u007f/\\]/.test(filename))) {
      return { status: 422, reason: 'Choose a UTF-8 Compose file up to 1 MiB and provide its filename.' } as const;
    }
    const inspected = inspectComposeSource(text);
    if (inspected.issues.some(({ code }) => code === 'compose-inline-credential')) {
      return { status: 422, reason: 'Replace inline credentials with references to secret storage before preparing the app.' } as const;
    }
    if (!inspected.services.length || inspected.issues.some(({ code, path }) => code === 'compose-yaml' || code === 'compose-shape' && path.startsWith('file'))) {
      return { status: 422, reason: 'Provide a valid Compose document with at least one service.' } as const;
    }
    if (inspected.services.length > 100) return { status: 422, reason: 'Choose a Compose definition with up to 100 services.' } as const;
    const repositorySource = found && { repository: found.repository, commit: found.commit, composePath: found.composePath };
    const saved = await store.reserveAppDraft({ id: randomUUID(), teamId: scope.teamId, authorId: scope.personId,
      operationId: randomUUID(), slug: input.slug, displayName: input.displayName, kind: 'hosted_application',
      requestDigest, inputDigest, createdAt: new Date().toISOString(),
      compose: { filename, text, digest: sha256(text), ...(repositorySource ? { repositorySource } : {}) } });
    return saved ? accepted(saved) : conflict();
  }

  return {
    prepare,
    async list(scope: AppDraftScope, query: { kind?: string; q?: string; limit?: number; cursor?: string }) {
      if (!(await store.getTeamMember(scope.teamId, scope.personId)).ok) return;
      const q = query.q?.trim().toLowerCase();
      const drafts = (await store.listAppDrafts(scope.teamId)).filter(({ slug, displayName, kind }) =>
        (!query.kind || query.kind === kind) && (!q || slug.includes(q) || displayName.toLowerCase().includes(q)));
      const page = paginateById(drafts, query.limit ?? 30, query.cursor, [scope.teamId, scope.personId, query.kind, q]);
      return { ...page, items: await Promise.all(page.items.map(present)) };
    },
    async read(scope: AppDraftScope, address: { id: string } | { slug: string }) {
      if (!(await store.getTeamMember(scope.teamId, scope.personId)).ok) return;
      const draft = await store.findAppDraft(scope.teamId, address);
      return draft && present(draft);
    },
    async inspect(scope: AppDraftScope, appId: string) {
      if (!(await store.getTeamMember(scope.teamId, scope.personId)).ok) return;
      const draft = await store.findAppDraft(scope.teamId, { id: appId });
      return draft && definition(draft);
    },
    async source(scope: AppDraftScope, appId: string) {
      const member = await store.getTeamMember(scope.teamId, scope.personId);
      if (!member.ok) return { status: 404 } as const;
      if (member.value.role !== 'owner') return { status: 403 } as const;
      const draft = await store.findAppDraft(scope.teamId, { id: appId });
      if (!draft || sha256(draft.compose.text) !== draft.compose.digest) return { status: 404 } as const;
      return { status: 200, body: { source: sourceReference(draft.compose), text: draft.compose.text } } as const;
    },
    async readOperation(personId: string, operationId: string) {
      const draft = await store.findAppDraftByOperation(operationId);
      if (!draft || !(await store.getTeamMember(draft.teamId, personId)).ok) return;
      return accepted(draft);
    },
  };
}
