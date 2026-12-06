import { createHash, randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { InfraPlan, Store } from '@platfolio/contracts';
import { appSourcePin, type AppDraftScope } from './app-drafts.ts';
import { acquiredDeployment } from './acquired-release.ts';
import { compileAcquiredPlan, compileHostingPlan } from './hosting-plan.ts';
import { verifiedBuildPin } from './verified-build.ts';
import { buildImageName, buildImagesMatchPlan } from '../../contracts/src/spoke-registry-key.ts';

type Plan = components['schemas']['Plan'];
type Connection = components['schemas']['Connection'];
type Intent = components['schemas']['LifecyclePlanInput'];
type Address = AppDraftScope & { appId: string; environment: string };
type ReviewStore = Pick<Store, 'getTeamMember' | 'findAppDraft' | 'listAppEnvironments' | 'workspaceReviewCompleted' |
  'readSpokeAcquisition' | 'findVerifiedAppBuild' | 'findWorkspaceReviewByRequest' | 'reserveWorkspaceReview' |
  'latestAppDeployment' | 'readAppDeploymentEvidence'>;
export type ReadConnection = (scope: AppDraftScope) => Promise<Connection | undefined>;

export type DeploymentReview = {
  kind: 'deployment';
  plan: Plan;
  providerPlan?: InfraPlan;
  providerTarget?: string;
  buildId?: string;
  previousDeploymentId?: string;
  redeployService?: string;
  mappingRevision: string;
};

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function projection(plan: InfraPlan): NonNullable<Plan['services']> {
  const target = plan.environments[0]!;
  return [
    ...target.services.map(({ name, digest }) => {
      const visible = target.domains.some(({ service }) => service === name);
      return { service: name, kind: visible ? 'web' as const : 'worker' as const, change: 'create' as const, public: visible, imageDigest: digest };
    }),
    ...target.databases.map(({ name }) => ({ service: name, kind: 'storage' as const, change: 'create' as const })),
  ];
}

export function deploymentReviews(store: ReviewStore, siteOrigin: string, installationId: string, readConnection: ReadConnection,
  checkRedeploy?: (review: DeploymentReview, personId: string) => Promise<Plan['blockers'][number] | undefined>) {
  const response = (review: DeploymentReview) =>
    ({ status: 201, body: review.plan, location: review.plan.review!.href } as const);

  async function reserve(review: DeploymentReview, address: Address, requestKey: string, intentDigest: string) {
    const { id, digest, expiresAt } = review.plan;
    const { teamId, personId: actorId } = address;
    const saved = await store.reserveWorkspaceReview({ id, teamId, actorId, requestKey, intentDigest, digest, expiresAt, document: review });
    return saved ? response(saved.document as DeploymentReview) : { status: 409, reason: 'Request a fresh deployment review.' } as const;
  }

  async function redeploy(address: Address, input: Intent, requestKey: string, mappingRevision: string) {
    const current = await store.latestAppDeployment(address);
    const found = current && await store.readAppDeploymentEvidence({ ...address, id: current.id });
    const applied = found?.review as DeploymentReview | undefined;
    const pin = applied?.plan.proposed;
    const plan = applied?.providerPlan;
    if (!current?.observed || applied?.kind !== 'deployment' || !pin || !plan) {
      return { status: 422, reason: 'Deploy this environment and verify it before requesting a cold redeploy.' } as const;
    }
    if (input.expectedAppliedDigest && input.expectedAppliedDigest !== pin.digest) {
      return { status: 412, reason: 'The applied pin changed. Open the current deployment and review it again.' } as const;
    }
    const selected = projection(plan).filter(({ service, kind }) => kind !== 'storage' && (!input.service || input.service === service));
    if (!selected.length) return { status: 422, reason: 'Choose a deployed container in this environment.' } as const;
    const { teamId, personId } = address;
    const intentDigest = hash(['redeploy', address, mappingRevision, current.id, input.service, input.hostingConnectionId]);
    const previous = await store.findWorkspaceReviewByRequest(teamId, personId, requestKey);
    if (previous) return previous.intentDigest === intentDigest ? response(previous.document as DeploymentReview)
      : { status: 409, reason: 'The applied deployment changed. Start a fresh review.' } as const;
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    const connection = await readConnection(address);
    const target = applied.providerTarget;
    const sameConnection = target && connection && connection.id === applied.plan.targetConnection && connection.status === 'verified' &&
      connection.allowedResources?.includes(target) && (!input.hostingConnectionId || input.hostingConnectionId === connection.id);
    const { redeployService: _previousService, ...appliedReview } = applied;
    const review: DeploymentReview = { ...appliedReview, mappingRevision, previousDeploymentId: current.id, ...(input.service ? { redeployService: input.service } : {}),
      plan: { ...applied.plan, id, action: 'redeploy', expiresAt, digest: 'sha256:' + hash([id, intentDigest, expiresAt, pin.digest, plan.planHash]),
        review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href },
        expected: pin, proposed: pin, services: selected.map((service) => ({ ...service, change: 'reuse' })),
        evidence: [{ source: 'provider', freshness: 'current', observedAt: current.updatedAt, result: 'verified', reference: current.id }],
        changes: ['Pull the applied images again for ' + selected.map(({ service }) => service).join(', ') + '.',
          'Keep the environment configuration, domains, bindings, and attached storage.'],
        blockers: sameConnection ? [] : [{ code: 'provider_authorization_required', message: 'Reconnect the Railway workspace used by this deployment.' }],
      },
    };
    if (sameConnection && checkRedeploy) {
      const blocker = await checkRedeploy(review, personId);
      if (blocker) review.plan.blockers.push(blocker);
    }
    return reserve(review, address, requestKey, intentDigest);
  }

  return async function preview(address: Address, input: Intent, key: string) {
    const { teamId, personId, appId, environment } = address;
    const member = await store.getTeamMember(teamId, personId);
    if (!member.ok) return { status: 404 } as const;
    if (member.value.role !== 'owner') return { status: 403 } as const;
    const app = await store.findAppDraft(teamId, { id: appId });
    const settings = (await store.listAppEnvironments(teamId, appId)).find(({ name }) => name === environment);
    if (!app || !settings) return { status: 404 } as const;
    if (input.action === 'redeploy' && !input.candidateReleaseId && !input.stagingDeploymentId &&
      !input.previousDeploymentId && !input.restorePointId && !input.destination) {
      return redeploy(address, input, hash(key), settings.revision);
    }
    if (input.action !== 'deploy' || input.candidateReleaseId || input.expectedAppliedDigest || input.stagingDeploymentId ||
      input.previousDeploymentId || input.restorePointId || input.service || input.destination) {
      return { status: 422, reason: 'Choose the first deployment of the saved app and environment.' } as const;
    }
    const connection = input.hostingConnectionId ?? settings.mappings.connectionId;
    const source = appSourcePin(app.compose);
    const build = source && await store.findVerifiedAppBuild({ teamId, appId, environment, pinDigest: source.digest });
    const verified = verifiedBuildPin(build);
    const intentDigest = hash(['deployment', address, settings.revision, connection, verified?.digest]);
    const requestKey = hash(key);
    const previous = await store.findWorkspaceReviewByRequest(teamId, personId, requestKey);
    if (previous) return previous.intentDigest === intentDigest ? response(previous.document as DeploymentReview)
      : { status: 409, reason: 'The saved hosting settings changed. Start a fresh review.' } as const;

    const observed = connection === 'railway' ? await readConnection(address) : undefined;
    const target = observed?.status === 'verified' ? observed.allowedResources?.[0] : undefined;
    const packageRecord = app.acquisition && await store.readSpokeAcquisition(teamId, app.acquisition.receiptId);
    let release: ReturnType<typeof acquiredDeployment>;
    try { release = packageRecord ? acquiredDeployment(packageRecord) : undefined; }
    catch { return { status: 422, reason: 'The saved release recipe could not be verified.' } as const; }
    const images = new Map(verified?.images.map((image) => [image.service, buildImageName(image) + '@' + image.digest]));
    const compiled = app.acquisition ? compileAcquiredPlan(app, settings, release) : compileHostingPlan(app, settings, (name) => images?.get(name));
    const blockers = [...compiled.issues];
    if (verified && compiled.plan && !buildImagesMatchPlan(compiled.plan, environment, verified.images)) {
      blockers.push({ code: 'artifact_verification_failed', message: 'Match each verified build image to a container in this environment.' });
    }
    if (!target || settings.mappings.connectionId && connection !== settings.mappings.connectionId) {
      blockers.unshift({ code: 'provider_authorization_required', message: 'Verify the selected Railway connection and save it in the environment settings.' });
    }
    if (app.starterReviewId && !await store.workspaceReviewCompleted(teamId, app.starterReviewId)) {
      blockers.push({ code: 'precondition_failed', message: 'Complete the starter repository handoff before deploying.' });
    }
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    const href = new URL('/dashboard/changes/' + id, siteOrigin).href;
    const changes = [`Review the exact saved definition ${settings.mappings.definitionDigest} for ${environment}.`];
    if (target && observed?.label) changes.unshift(`Use the verified Railway connection ${observed.label}.`);
    const proposed = release?.source ?? verified ?? source;
    const providerPlan = compiled.plan;
    if (providerPlan) {
      for (const service of providerPlan.environments[0]!.services) {
        changes.push(`${service.name} uses container port ${service.port}.`);
      }
      for (const volume of providerPlan.environments[0]!.volumes ?? []) changes.push(`Create ${volume.name} for ${volume.service} at ${volume.mountPath}.`);
    }
    const plan: Plan = {
      id, digest: 'sha256:' + hash([id, intentDigest, expiresAt, target, providerPlan?.planHash]), expiresAt, action: 'deploy',
      scope: { installationId, teamId, appId, environment }, approval: 'human', blockers: blockers.slice(0, 100), changes: changes.slice(0, 100),
      ...(connection ? { targetConnection: connection } : {}), ...(providerPlan ? { services: projection(providerPlan).slice(0, 100) } : {}),
      ...(proposed ? { proposed } : {}), review: { rel: 'review', href },
    };
    const review: DeploymentReview = { kind: 'deployment', plan, mappingRevision: settings.revision,
      ...(build && verified ? { buildId: build.id } : {}),
      ...(providerPlan ? { providerPlan } : {}), ...(target ? { providerTarget: target } : {}) };
    return reserve(review, address, requestKey, intentDigest);
  };
}
