import { createHash } from 'node:crypto';
import type { Model } from '../../nav/src/server/contracts.ts';
import type { Change } from './lifecycle.ts';
import { denied, missing, ok, problem } from './response.ts';

const digest = (value: string) => 'sha256:' + createHash('sha256').update(value).digest('hex');

export function publication(id: string, changes: readonly string[]): Model['ReleasePublicationProjection'] {
  const source = id === 'publish-starter-web-source';
  const identity = id === 'publish-shared-identity-public-upstream';
  const tree = id === 'publish-treedx-0318';
  const title = source ? 'Starter Web' : identity ? 'Shared Identity' : tree ? 'TreeDX' : 'Field Notes';
  const slug = title.toLowerCase().replaceAll(' ', '-');
  const version = source ? '0.1.0' : identity ? '1.3.0' : tree ? '0.3.18' : id.endsWith('020') ? '0.2.0' : '0.2.3';
  const listing: Model['ListingWrite'] = {
    title,
    slug,
    summary: changes[0]!,
    kind: source ? 'starter_template' : identity ? 'shared_service' : 'hosted_application',
  };
  const common = { listing, version, visibility: 'published' as const, changes: changes.slice(1).join('\n') };
  if (source) {
    const workflow = '.github/workflows/publish.yaml';
    return {
      ...common,
      delivery: 'source',
      sourceMaterials: {
        repository: 'platfolio-fixtures/starter-web',
        repositoryId: 1047,
        commit: 'a'.repeat(40),
        compose: { path: 'compose.yaml', digest: digest('compose') },
        overrides: [],
        profiles: [],
        workflows: [{ path: workflow, digest: digest(workflow) }],
        publicationWorkflow: workflow,
      },
    };
  }
  const delivery = identity ? 'public_upstream' : id.endsWith('-upstream') ? 'private_proxy' : 'hub_registry';
  const repository =
    (identity
      ? 'ghcr.io/platfolio-fixtures/'
      : delivery === 'private_proxy'
        ? 'private.example/'
        : 'registry.example/') + slug;
  const image = digest(slug + version);
  const compose = 'services:\n  web:\n    image: ' + repository + '@' + image + '\n';
  return {
    ...common,
    delivery,
    images: [{ service: 'web', digest: image, repository, delivery }],
    recipe: { digest: digest(compose), compose, inputs: [] },
  };
}

export function handoverDetails(scenario: string, time: string): Model['AppHandoverDetails'] {
  const registry = scenario.endsWith('registry-handover');
  const recipient =
    /-(recipient-view|destination-checklist|destination-checks-complete|cutover-checklist|handover-verified)$/.test(
      scenario,
    );
  const image = digest('workbench-staging');
  return {
    recipientId: recipient ? 'adrian' : 'sam',
    destination: 'Studio recovery workspace',
    source: registry
      ? { kind: 'source', commit: 'b'.repeat(40) }
      : { kind: 'release', platformId: 'workbench', releaseId: 'workbench-021', version: '0.2.1' },
    images: [
      {
        service: 'web',
        digest: image,
        ...(registry && { sourceReference: 'registry.example/workbench@' + image }),
      },
    ],
    restorePointId: 'previous',
    cutoff: time,
  };
}

export function handover(
  change: Change | undefined,
  actor: string,
  path: Record<string, string>,
  input?: Model['AppHandoverVerificationInput'],
) {
  const job = change?.operation;
  const details = change?.plan.handover;
  if (
    !change ||
    !job ||
    !details ||
    job.action !== 'handover_app' ||
    job.id !== path.handoverId ||
    job.scope.teamId !== path.teamId ||
    job.scope.appId !== path.appId ||
    job.scope.environment !== path.environment
  )
    return missing;
  const { recipientId, destination, images } = details;
  const { time, plan } = change;
  const expected = images.map(({ service, digest }) => ({ service, digest }));
  const verified = job.state === 'succeeded' && change.decision?.phase === 'succeeded';
  if (input) {
    if (actor !== recipientId) return denied;
    if (
      verified ||
      change.verification ||
      input.digest !== plan.digest ||
      input.destination !== destination ||
      input.checks.images.length !== expected.length ||
      expected.some(
        ({ service, digest }) =>
          !input.checks.images.some((image) => image.service === service && image.digest === digest),
      ) ||
      input.checks.data !== (details.restorePointId ? 'confirmed' : 'not_applicable')
    )
      return problem(409, 'Check the handover package and destination.');
    change.verification = { ...input, recipientId, recordedAt: time };
    return ok(change.verification);
  }
  const verification: Model['AppHandoverVerification'] | undefined =
    change.verification ??
    (verified
      ? {
          digest: plan.digest,
          destination,
          recipientId,
          recordedAt: time,
          checks: {
            images: expected,
            health: true,
            data: 'confirmed',
            identity: 'confirmed',
            dependencies: 'confirmed',
          },
        }
      : undefined);
  const record: Model['AppHandover'] = {
    id: job.id,
    scope: job.scope,
    digest: plan.digest,
    details,
    publishedAt: time,
    documents: [{ name: 'inputs.json', text: '{}' }],
    canRecordVerification: actor === recipientId && !verification,
    ...(verification && { verification }),
  };
  return ok(record);
}
