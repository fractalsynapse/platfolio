import { createHash, randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { InfraPlan, Store } from '@platfolio/contracts';
import { appDraftDefinitionDigest } from '../../contracts/src/app-draft.ts';
import type { AppEnvironmentDraft } from '../../contracts/src/app-environment.ts';
import { acquiredDeployment } from './acquired-release.ts';
import { checkpointSubject } from './checkpoint-subject.ts';
import { configurationInputs, safeConfigurationValue, withDiscoveredInputs } from './configuration-inputs.ts';
import type { DeploymentAddress, DeploymentReview, ReadConnection } from './deployment-reviews.ts';

type Intent = components['schemas']['LifecyclePlanInput'];
type Subject = Exclude<Awaited<ReturnType<typeof checkpointSubject>>, { reason: string }>;
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** Render exactly one named literal over the applied recipe, without recompiling its placement. */
export function configurationChange(subject: Subject, draft: AppEnvironmentDraft, name: string, service: string) {
  const { app, plan, matched } = subject;
  const old = plan.environments[0];
  const container = old?.services.find((item) => item.name === service);
  const value = draft.nonsecretValues?.find((item) => item.name === name)?.value;
  if (app.teamId !== draft.teamId || app.id !== draft.appId || !old || old.name !== draft.name || !container ||
      value === undefined || !safeConfigurationValue(name, value)) return;
  const release = subject.acquired && acquiredDeployment(subject.acquired);
  if (subject.acquired && !release) return;
  const effective = withDiscoveredInputs(draft, app);
  if (!configurationInputs(effective, release).variables.get(name)?.has(service)) return;
  const mapping = effective.mappings.services.find((item) => item.service === service);
  const targets = mapping?.inputs.flatMap((input) => input.source === 'variable' && input.name === name ? [input.input] : []) ?? [];
  if (!release && (matched.pin.composeDigest !== app.compose?.digest ||
    draft.mappings.definitionDigest !== appDraftDefinitionDigest(app) || targets.length !== 1)) return;
  const variable = release ? name : targets[0]!;
  if (!safeConfigurationValue(variable, value) || container.secrets.some(({ name }) => name === variable) ||
      container.references?.some(({ variable: name }) => name === variable)) return;
  const previous = container.env.filter(({ name }) => name === variable);
  const appAccountMapping = variable === 'OIDC_APP_ACCOUNTS' && container.sharedIdentity === true && mapping?.sharedIdentity === true;
  if (previous.length > 1 || (!release && !appAccountMapping && !previous.length) || previous[0]?.literal === value) return;
  const previousValue = previous[0]?.literal;
  if (previousValue !== undefined && !safeConfigurationValue(variable, previousValue)) return;
  const literal = { name: variable, literal: value };
  const env = previous.length ? container.env.map((entry) => entry.name === variable ? literal : entry) : [...container.env, literal];
  const environments = [{ ...old, services: old.services.map((item) => item === container ? { ...container, env } : item) }];
  const { template: platform, version } = plan.manifestRef;
  const providerPlan: InfraPlan = { ...plan, environments, planHash: hash({ platform, version, environments }) };
  return { providerPlan, configurationWrite: { projectId: subject.pin.projectId, name: variable, value },
    planned: { name, value, ...(previousValue !== undefined ? { previousValue } : {}) }, container };
}

type ReviewStore = Parameters<typeof checkpointSubject>[0] & Pick<Store, 'findWorkspaceReviewByRequest' | 'reserveWorkspaceReview'>;
type Check = (review: DeploymentReview, personId: string) => Promise<components['schemas']['Issue'] | undefined>;

export async function reviewAppConfiguration(store: ReviewStore, siteOrigin: string, installationId: string, readConnection: ReadConnection,
  address: DeploymentAddress, input: Intent, draft: AppEnvironmentDraft, requestKey: string, check?: Check) {
  const { personId, environment, ...app } = address;
  if (environment !== 'staging' && environment !== 'production') return { status: 422, reason: 'Choose staging or production.' } as const;
  const scope = { ...app, environment } as const;
  if (!input.service || !input.configurationName || !input.expectedAppliedDigest || !input.previousDeploymentId) {
    return { status: 422, reason: 'Select the applied deployment, service, and saved setting to review.' } as const;
  }
  const subject = await checkpointSubject(store, readConnection, scope, personId, input.previousDeploymentId);
  if ('reason' in subject || subject.matched.pin.digest !== input.expectedAppliedDigest ||
      input.hostingConnectionId && input.hostingConnectionId !== subject.matched.review.plan.targetConnection) {
    return { status: 412, reason: 'Verify the current deployment, retained image, and Railway connection before reviewing this setting.' } as const;
  }
  const selected = configurationChange(subject, draft, input.configurationName, input.service);
  if (!selected) return { status: 422, reason: 'Save a changed nonsensitive value declared for this service before reviewing it.' } as const;
  const { providerPlan, configurationWrite, planned, container } = selected;
  const intentDigest = hash(['apply_configuration', scope, draft.revision, input.previousDeploymentId,
    subject.matched.pin.digest, input.service, planned]);
  const send = ({ plan }: DeploymentReview) => ({ status: 201, body: plan, location: plan.review!.href } as const);
  const prior = await store.findWorkspaceReviewByRequest(scope.teamId, personId, requestKey);
  if (prior) return prior.intentDigest === intentDigest ? send(prior.document as DeploymentReview)
    : { status: 409, reason: 'The deployment or configuration changed. Start a fresh review.' } as const;
  const id = randomUUID();
  const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
  const { review: applied, pin, record } = subject.matched;
  const publicService = providerPlan.environments[0]!.domains.some(({ service }) => service === container.name);
  const review: DeploymentReview = { kind: 'deployment', providerPlan, configurationWrite, mappingRevision: draft.revision,
    redeployService: container.name, previousDeploymentId: record.id,
    ...(applied.providerTarget ? { providerTarget: applied.providerTarget } : {}),
    ...(applied.buildId ? { buildId: applied.buildId } : {}),
    ...(applied.artifactReceiptId ? { artifactReceiptId: applied.artifactReceiptId } : {}),
    plan: { id, expiresAt, action: 'apply_configuration', scope: { installationId, ...scope }, approval: 'human', blockers: [],
      digest: 'sha256:' + hash([id, intentDigest, expiresAt, configurationWrite, providerPlan.planHash]),
      ...(applied.plan.targetConnection ? { targetConnection: applied.plan.targetConnection } : {}),
      expected: pin, proposed: pin, configurationChange: planned,
      services: [{ service: container.name, kind: publicService ? 'web' : 'worker', change: 'update', public: publicService, imageDigest: container.digest }],
      changes: ['Apply the reviewed setting to ' + container.name + ' using its current image.'],
      review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href },
    },
  };
  const blocker = check ? await check(review, personId)
    : { code: 'provider_unavailable' as const, message: 'Reconnect the workspace worker before applying configuration.' };
  if (blocker) review.plan.blockers.push(blocker);
  const saved = await store.reserveWorkspaceReview({ id, teamId: scope.teamId, actorId: personId, requestKey,
    intentDigest, digest: review.plan.digest, expiresAt, document: review });
  return saved ? send(saved.document as DeploymentReview) : { status: 409, reason: 'Request a fresh configuration review.' } as const;
}
