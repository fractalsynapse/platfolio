import { createHash, randomUUID } from 'node:crypto';
import { paginateById } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import type { AppDraft } from '../../contracts/src/app-draft.ts';
import { inspectComposeSource, type ComposeIssue } from '@platfolio/manifest';

type App = components['schemas']['App'];
type AppCreate = components['schemas']['AppCreate'];
type Definition = components['schemas']['AppDeploymentDefinition'];
type Operation = components['schemas']['Operation'];
export type AppDraftScope = { teamId: string; personId: string };
type DraftStore = Pick<Store, 'getTeamMember' | 'reserveAppDraft' | 'findAppDraft' | 'listAppDrafts' | 'findAppDraftByOperation' | 'listAppEnvironments'>;

const sha256 = (text: string) => 'sha256:' + createHash('sha256').update(text).digest('hex');

function projectedIssues(issues: ComposeIssue[]): Definition['issues'] {
  return issues.slice(0, 100).map(({ path, message, code }) => ({
    code: code === 'compose-unsupported' || code === 'compose-bind-mount' || code === 'compose-unknown-field'
      ? 'unsupported_capability' : 'invalid_request',
    field: path.slice(0, 160), message: message.slice(0, 1000),
  }));
}

function definition(draft: AppDraft): Definition {
  const { filename, digest, text } = draft.compose;
  const inspected = inspectComposeSource(text);
  return { sourceKind: 'compose_document', definitionDigest: digest, compose: { filename, digest },
    services: inspected.services.slice(0, 100), issues: projectedIssues(inspected.issues) };
}

export function appDrafts(store: DraftStore, siteOrigin: string, installationId: string) {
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
    return { id: draft.id, teamId: draft.teamId, slug: draft.slug, displayName: draft.displayName, kind: draft.kind,
      state: definition(draft).issues.length ? 'preparing' : 'ready', environments: environments.map(({ name }) => name), latestOperationId: draft.operationId };
  }

  async function prepare(scope: AppDraftScope, input: AppCreate, requestKey: string) {
    const member = await store.getTeamMember(scope.teamId, scope.personId);
    if (!member.ok) return { status: 404 } as const;
    if (member.value.role !== 'owner') return { status: 403 } as const;
    const selected = input.source;
    if (selected.kind !== 'compose_document' || selected.source) {
      return { status: 422, reason: 'Upload a Compose file from this workspace to prepare this app.' } as const;
    }
    const { text, filename } = selected;
    if (Buffer.byteLength(text) > 1_048_576 || Buffer.from(text).toString('utf8') !== text || /[\u0000-\u001f\u007f/\\]/.test(filename)) {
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
    const inputDigest = sha256(JSON.stringify([input.slug, input.displayName, filename, text]));
    const saved = await store.reserveAppDraft({ id: randomUUID(), teamId: scope.teamId, authorId: scope.personId,
      operationId: randomUUID(), slug: input.slug, displayName: input.displayName, kind: 'hosted_application',
      requestDigest: sha256(requestKey), inputDigest, createdAt: new Date().toISOString(),
      compose: { filename, text, digest: sha256(text) } });
    if (!saved) return { status: 409, reason: 'The app name or request key already belongs to a different draft.' } as const;
    const body = operation(saved);
    return { status: 202, body, location: body.link.href } as const;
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
      const { filename, text, digest } = draft.compose;
      return { status: 200, body: { source: { filename, digest }, text } } as const;
    },
    async readOperation(personId: string, operationId: string) {
      const draft = await store.findAppDraftByOperation(operationId);
      if (!draft || !(await store.getTeamMember(draft.teamId, personId)).ok) return;
      const body = operation(draft);
      return { status: 202, body, location: body.link.href } as const;
    },
  };
}
