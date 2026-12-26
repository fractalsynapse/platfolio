import { createHash, randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import type { GithubStarterPreview, GithubStarterPublish, GithubStarterSource } from '../../contracts/src/github-connection.ts';
import type { StoredWorkspaceReview } from '../../contracts/src/workspace-review.ts';
import { composeDefinition, inspectComposeSource } from '@platfolio/manifest';
import { hashComposeDefinition, type AppDraft } from '../../contracts/src/app-draft.ts';
import type { AppDraftScope } from './app-drafts.ts';

type StarterStore = Pick<Store, 'getTeamMember' | 'listSpokeAcquisitions' | 'reserveAppDraft' | 'findAppDraft' |
  'reserveWorkspaceReview' | 'findWorkspaceReviewByRequest' | 'readWorkspaceReview' | 'completeWorkspaceReview'>;
type AppInput = Required<Pick<components['schemas']['AppCreate'], 'slug' | 'displayName'>>;
type StarterInput = components['schemas']['StarterInput'];
type Plan = components['schemas']['Plan'];
type Operation = components['schemas']['Operation'];
export type StarterReview = {
  kind: 'starter';
  plan: Plan;
  createdAt: string;
  app: AppInput;
  source: GithubStarterSource;
  snapshot: GithubStarterPreview;
  creationKey?: string;
};
export type StarterRepository = {
  inspect(scope: AppDraftScope, input: GithubStarterSource): Promise<GithubStarterPreview | undefined>;
  publish(scope: AppDraftScope, input: GithubStarterPublish): Promise<string | undefined>;
};

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function starterReviews(store: StarterStore, siteOrigin: string, installationId: string, repository?: StarterRepository) {
  function operation(review: StarterReview, completedAt?: string) {
    const url = new URL(completedAt ? '/dashboard/operations/' + review.plan.id : '/dashboard/changes/' + review.plan.id, siteOrigin);
    const body: Operation = {
      id: review.plan.id, planId: review.plan.id, scope: review.plan.scope, action: review.plan.action,
      state: completedAt ? 'succeeded' : 'waiting', createdAt: review.createdAt, blockers: [],
      ...(completedAt ? { updatedAt: completedAt } : {}),
      evidence: completedAt ? [{ source: 'provider', freshness: 'current', result: 'verified', observedAt: completedAt,
        reference: 'Starter source verified', link: { rel: 'branch', href: 'https://github.com/' +
          review.snapshot.destination.repository + '/commit/' + review.snapshot.commit } }] : [],
      link: { rel: completedAt ? 'operation' : 'review', href: url.href },
    };
    return { status: 202, body, location: url.href } as const;
  }

  async function prepare(scope: AppDraftScope, app: AppInput, input: StarterInput, requestKey: string) {
    const member = await store.getTeamMember(scope.teamId, scope.personId);
    if (!member.ok) return { status: 404 } as const;
    if (member.value.role !== 'owner') return { status: 403 } as const;
    if (input.connectionId !== 'github') return { status: 422, reason: 'Select an approved GitHub repository.' } as const;
    const key = hash(requestKey);
    const intentDigest = hash([installationId, app.slug, app.displayName, input.releaseId, input.repository.toLowerCase(), input.connectionId,
      ...(input.createRepository ? [input.createRepository.visibility] : [])]);
    const earlier = await store.findWorkspaceReviewByRequest(scope.teamId, scope.personId, key);
    if (earlier) {
      if (earlier.intentDigest !== intentDigest) return { status: 409, reason: 'This request key already belongs to another app review.' } as const;
      return operation(earlier.document as StarterReview, earlier.completedAt);
    }
    if (await store.findAppDraft(scope.teamId, { slug: app.slug })) return { status: 409, reason: 'This app URL name is already in use.' } as const;
    const acquired = (await store.listSpokeAcquisitions(scope.teamId)).find(({ receipt }) => receipt.releaseId === input.releaseId);
    const reference = acquired?.acquisition.release.source;
    const pin = acquired?.receipt.pin;
    if (!acquired || !reference || pin?.kind !== 'source' || acquired.acquisition.variant !== 'starter-template') {
      return { status: 404 } as const;
    }
    const createdAt = new Date().toISOString();
    const source: GithubStarterSource = {
      sourceRepository: reference.repo, commit: pin.sourceCommit, composeDigest: pin.composeDigest,
      repository: input.repository, reviewedAt: createdAt, ...(reference.materials ? { materials: reference.materials } : {}),
      ...(input.createRepository ? { createRepository: input.createRepository } : {}),
    };
    const snapshot = await repository?.inspect(scope, source);
    if (!snapshot) {
      return { status: 422, reason: input.createRepository
        ? 'Choose an unused name in the connected organization and verify that GitHub has approved repository creation.'
        : 'Choose a repository approved for this spoke and a starter with a pinned Compose file and CI workflow.' } as const;
    }
    const target = snapshot.destination;
    const creation = 'organization' in target ? target : undefined;
    if (input.createRepository?.visibility !== creation?.visibility) return { status: 422,
      reason: 'Review the organization and repository visibility again.' } as const;
    if ('sha256:' + createHash('sha256').update(snapshot.compose).digest('hex') !== source.composeDigest) {
      return { status: 422, reason: 'The starter Compose file differs from the acquired digest.' } as const;
    }
    const resolved = composeDefinition([snapshot.compose, ...(snapshot.overrides?.map(({ text }) => text) ?? [])],
      source.materials?.compose.path ?? 'compose.yaml', source.materials?.profiles ?? [], true);
    const compose = inspectComposeSource(resolved.text);
    if (!compose.services.length || resolved.issues.length || compose.issues.length) {
      return { status: 422, reason: 'The starter Compose file requires changes before it can be used.' } as const;
    }
    const id = randomUUID();
    const creationKey = creation ? randomUUID() : undefined;
    const expiresAt = new Date(Date.parse(createdAt) + 30 * 60_000).toISOString();
    const plan: Plan = {
      id, scope: { installationId, teamId: scope.teamId, appId: id }, action: 'prepare_starter', approval: 'human',
      digest: 'sha256:' + hash([id, scope, intentDigest, pin.digest, target, creationKey, snapshot.commit, snapshot.tree, expiresAt]),
      expiresAt, blockers: [], targetConnection: 'github',
      proposed: { kind: 'source', digest: pin.digest, sourceCommit: snapshot.commit, composeDigest: pin.composeDigest },
      changes: [
        'Copy the released source from ' + reference.repo + ' at ' + acquired.acquisition.release.version + '.',
        'branch' in target
          ? 'Create the starter commit on ' + target.repository + ' · ' + target.branch + '. A branch with other commits is refused.'
          : 'Create ' + target.repository + ' as a ' + target.visibility + ' repository and seed the GitHub default branch.',
        ...snapshot.workflows.map((path) => 'Include ' + path + '.'),
      ],
      review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href },
    };
    const review: StarterReview = { kind: 'starter', plan, createdAt, app, source, snapshot, ...(creationKey ? { creationKey } : {}) };
    const stored = await store.reserveWorkspaceReview({ id, actorId: scope.personId, teamId: scope.teamId,
      requestKey: key, intentDigest, digest: plan.digest, expiresAt, document: review });
    if (!stored) return { status: 409, reason: 'This request key already belongs to another app review.' } as const;
    return operation(stored.document as StarterReview, stored.completedAt);
  }

  async function apply(initial: StoredWorkspaceReview, approvalId: string) {
    const saved = await store.readWorkspaceReview(initial.id, initial.actorId);
    if (!saved) return { status: 404 } as const;
    const scope = { teamId: saved.teamId, personId: saved.actorId };
    const member = await store.getTeamMember(scope.teamId, scope.personId);
    if (!member.ok || member.value.role !== 'owner') return { status: 404 } as const;
    const review = saved.document as StarterReview;
    if (saved.completedAt) return operation(review, saved.completedAt);
    if (new Date().toISOString() >= saved.expiresAt) return { status: 412, reason: 'Review the starter and destination again.' } as const;
    const { source, snapshot } = review;
    const composePath = source.materials?.compose.path ?? 'compose.yaml';
    const overrides = snapshot.overrides ?? [];
    const profiles = source.materials?.profiles ?? [];
    const resolved = composeDefinition([snapshot.compose, ...overrides.map(({ text }) => text)], composePath, profiles, true);
    if (resolved.issues.length) return { status: 412, reason: 'Review the starter Compose files again.' } as const;
    const definition: Omit<NonNullable<AppDraft['compose']>, 'digest'> = {
      filename: composePath, text: snapshot.compose,
      repositorySource: { repository: snapshot.destination.repository, commit: snapshot.commit, composePath },
      ...(overrides.length || resolved.availableProfiles.length ? { versioned: true, overrides, profiles,
        effective: resolved.text, availableProfiles: resolved.availableProfiles } : {}),
    };
    const draft = await store.reserveAppDraft({ id: saved.id, teamId: saved.teamId, authorId: saved.actorId,
      operationId: saved.id, slug: review.app.slug, displayName: review.app.displayName, kind: 'starter_template',
      requestDigest: 'sha256:' + hash(['starter', saved.id]), inputDigest: review.plan.digest,
      createdAt: review.createdAt, starterReviewId: saved.id,
      compose: { ...definition, digest: hashComposeDefinition(definition) },
    });
    if (!draft) return { status: 409, reason: 'This app URL name is already in use.' } as const;
    const published = await repository?.publish(scope, { source, expected: {
      destination: snapshot.destination, commit: snapshot.commit, tree: snapshot.tree,
    }, ...(review.creationKey ? { creationKey: review.creationKey } : {}) });
    if (published !== snapshot.commit) {
      return { status: 503, reason: review.creationKey
        ? 'Check that GitHub still allows repository creation and workflow writes. If another repository claimed this name, return to Add app and choose a different repository name and app URL name.'
        : 'Verify the selected repository permits workflow writes and its destination branch is empty, then retry.' } as const;
    }
    const completed = await store.completeWorkspaceReview(saved.id, saved.actorId, approvalId, new Date().toISOString());
    return completed?.completedAt ? operation(review, completed.completedAt) : { status: 503 } as const;
  }

  const inFlight = new Map<string, ReturnType<typeof apply>>();
  return {
    prepare, operation,
    apply(saved: StoredWorkspaceReview, approvalId: string) {
      const running = inFlight.get(saved.id);
      if (running) return running;
      const completion = apply(saved, approvalId).finally(() => inFlight.delete(saved.id));
      inFlight.set(saved.id, completion);
      return completion;
    },
  };
}
