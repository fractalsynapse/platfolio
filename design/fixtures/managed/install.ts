import type { Model } from '../../nav/src/server/contracts.ts';
import type { World } from '../entities/world.ts';
import { appConfiguration, appOperation } from '../operations/apps.ts';
import { recordDecision, submittedDecision } from '../operations/decisions.ts';
import { date, platformDetails, publisher, releaseRecord } from './platform-data.ts';
import { platforms, researchDeployment, treeDxDeployment, teamSlug as teamId } from './states.ts';

const target = 'production';
const deployment = researchDeployment.id;
const digest = 'sha256:' + 'c'.repeat(64);

// One graph per review session. Direct entry seeds the same SDK records that
// subsequent configuration, plan, approval and progress requests will mutate.
export function startManaged(w: World, screen: string) {
  const state = screen.replace(/^managed-app-/, '');
  for (const slug of ['treedx', 'treeseed'] as const) {
    const product = platforms[slug];
    const info = platformDetails[slug];
    const latest = releaseRecord(slug);
    w.listings.unshift({
      id: slug,
      slug,
      title: product.title,
      kind: product.kind,
      status: 'published',
      summary: product.summary,
      publisher,
      publishedAt: date,
      latestReleaseId: latest.id,
      presentation: {
        readmeMarkdown: info.readme,
        topics: [...info.topics],
        technologies: [...info.technologies],
      },
      requirements: info.requirements.map(([name, text]) => name + ' · ' + text),
    });
    w.releases.unshift(latest, releaseRecord(slug, true));
    w.editions.receipts.push({
      id: slug,
      teamId,
      releaseId: latest.id,
      version: product.version,
      platformTitle: product.title,
      acquiredAt: date,
      pin: latest.pin,
    });
  }
  if (w.scenario === 'managed-public') return;
  w.editions.receipts.push({
    id: 'starter-web',
    teamId,
    releaseId: '0.1.0',
    version: '0.1.0',
    platformTitle: 'Starter Web',
    acquiredAt: date,
    pin: { kind: 'source', digest, sourceCommit: 'a'.repeat(40), sourceTag: 'v0.1.0', composeDigest: digest },
  });
  const connections = w.access.byTeam.get(teamId)!;
  connections.find((c) => c.id === 'github')!.allowedResources = [
    'platfolio-fixtures/research-web',
    'platfolio-fixtures/studio-web',
  ];
  if (state === 'hosting-repair' || state === 'hosting-blocked')
    connections.find((c) => c.id === 'railway')!.status = 'expired';
  const provider = state.startsWith('provider-');
  const memory = state.startsWith('resize-');
  const renewal = state.startsWith('rotation-');
  const recovering = state.startsWith('reset-');
  const removal = state === 'remove-review' || state === 'removed';
  const pending = state === 'storage-wait';
  function application(slug: string, displayName: string, kind: Model['App']['kind'], listing: string) {
    const app: Model['App'] = {
      id: teamId + '-' + slug,
      teamId,
      slug,
      kind,
      displayName,
      state: 'running',
      environments: [target],
    };
    w.apps.push(app);
    const version = listing === 'treedx' ? '0.3.0' : '0.1.0';
    const source: Model['AppSource'] = {
      kind: 'acquisition',
      releaseId: listing + '-' + version,
      receiptId: listing,
    };
    w.appRecords.sources.set(app.id, source);
    const data = appConfiguration('managed', app, target, source);
    data.definition.listingId = listing;
    data.definition.deploymentEnvironments = ['production'];
    const env: Model['Environment'] = {
      name: target,
      state: 'healthy',
      applied: { kind: 'release', releaseId: source.releaseId, digest, recipeDigest: digest },
      evidence: [
        {
          source: 'provider',
          reference: deployment,
          result: 'verified',
          observedAt: date,
          freshness: 'current',
        },
      ],
    };
    w.appRecords.settings.set(app.id + '/' + target, data);
    w.deployments.environments.set(app.id, [env]);
    return { app, data, env };
  }
  const library = application('research-library', 'Research Library', 'hosted_application', 'treeseed');
  const storage = application('treedx', 'TreeDX', 'shared_service', 'treedx');
  const identity = application(
    'team-keycloak',
    memory ? 'Shared Identity Smoke' : 'Team Keycloak',
    'shared_service',
    'shared-identity',
  );
  const { data, env } = library;
  data.access.callback = 'https://library.studio.example/auth/callback';
  data.grants.push(
    { id: 'alex', address: 'alex@example.test', role: 'member', status: 'active' },
    { id: 'owner', address: 'owner@example.test', role: 'admin', status: 'active' },
  );
  if (state === 'invited')
    data.grants.unshift({
      id: 'jordan',
      address: 'jordan@example.test',
      role: 'member',
      status: 'pending',
      delivery: 'sent',
    });
  env.webUrl = 'https://library.studio.example';
  env.renewableDependencies = ['storage'];
  const shared = identity.data.hosting.mappings!.services[0]!;
  shared.service = 'keycloak';
  identity.data.definition.services[0]!.name = 'keycloak';
  const serviceId = state === 'storage-choice' || pending ? 'archives' : 'treedx';
  data.definition.dependencies = [
    {
      id: 'storage',
      capability: 'git@1',
      modes: ['shared'],
      inputs: [{ service: 'web', input: 'STORAGE_URL', output: 'origin' }],
    },
    {
      id: 'identity',
      capability: 'oidc@1',
      modes: ['shared'],
      inputs: [{ service: 'web', input: 'APP_ACCESS_KEY', output: 'app-access-key' }],
    },
  ];
  w.services.catalog.length = 0;
  if (state !== 'storage-missing')
    w.services.catalog.push({
      id: serviceId,
      name: serviceId === 'archives' ? 'Archives' : 'TreeDX',
      capability: 'git',
      version: '1.0.0',
      audience: 'workspace',
      availability: 'connect_running',
      publicationState: 'published',
    });
  const identityOffer: Model['ServiceContract'] = {
      id: 'team-keycloak',
      name: 'Team Keycloak',
      capability: 'identity',
      version: '1.0.0',
      audience: 'workspace',
      availability: 'connect_running',
      publicationState: 'published',
  };
  if (state === 'identity-blocked' || state === 'identity-setup')
    w.services.unavailableIdentity = identityOffer;
  else w.services.catalog.push(identityOffer);
  if (!['storage-choice', 'storage-missing'].includes(state))
    w.services.bindings.push({
      id: serviceId,
      consumer: data.scope,
      serviceId,
      contractVersion: '1.0.0',
      state: pending ? 'requested' : 'ready',
    });
  if (
    [
      'install',
      'configure-services',
      'review',
      'hosting-blocked',
      'hosting-repair',
      'hosting-restored',
      'identity-setup',
      'provider-ready',
      'storage-missing',
      'storage-choice',
      'storage-wait',
      'identity-blocked',
    ].includes(state)
  ) {
    delete env.applied;
    delete env.webUrl;
    env.state = 'unconfigured';
    data.grants.length = 0;
  }
  if (state === 'starter-review') {
    const result = appOperation(w, 'prepareApp', {teamId}, {
      slug: 'starter-web', displayName: 'Starter Web',
      source: {kind:'starter',connectionId:'github',repository:'platfolio-fixtures/research-web',releaseId:'0.1.0'},
    } as unknown as Record<string,string>, new URLSearchParams(), new Request(w.installation.origin,{method:'POST'}));
    if (result?.status !== 202) throw Error('Missing prepared Starter Web import');
    return;
  }
  const steps: Record<string, string[]> = {
    provide: ['provider-review', 'provider-ready'],
    install: ['review', 'progress', 'ready'],
    recover: ['reset-review', 'reset-sent'],
    remove: ['remove-review', 'removed'],
    resize: ['resize-review', 'resize-verified'],
    renew: ['rotation-review', 'rotation-retry', 'rotation-verified'],
  };
  const key = Object.keys(steps).find((k) => steps[k]!.includes(state));
  if (!key) return;
  const selected = provider ? storage : memory ? identity : library;
  if (recovering) w.appRecords.reviewRecipient = 'alex@example.test';
  if (key === 'install') w.appRecords.reviewRecipient = researchDeployment.administrator;
  const scope = selected.data.scope;
  const action = recovering
    ? 'recover_app_account'
    : removal
      ? 'revoke_app_grant'
      : memory || renewal
        ? 'redeploy'
        : 'deploy';
  const changeLabel = memory
    ? 'Keycloak memory · 1024 MiB → 1536 MiB'
    : renewal
      ? 'Renew TreeDX storage credentials'
      : recovering
        ? 'Request sign-in recovery for alex@example.test'
        : removal
          ? 'Remove app access for alex@example.test'
          : provider
            ? treeDxDeployment.change
            : researchDeployment.change;
  const subject = selected.app.displayName + ' · Production';
  const proof = renewal
    ? 'TreeDX credential verified by Research Library'
    : memory
      ? 'Keycloak · 1536 MiB · Retained image verified'
      : recovering
        ? 'Recovery message requested'
        : removal
          ? 'App grant revoked'
          : subject + ' verified';
  const change = submittedDecision(w.installation, date, {
    id: key === 'install' ? deployment : provider ? treeDxDeployment.id : 'managed-' + key,
    scope,
    action,
    back:
      '/dashboard/teams/' + teamId + '/apps/' + selected.app.slug + '/environments/production/configuration',
    record: {
      target: subject,
      submit: changeLabel,
      proof,
      changes: [changeLabel, 'Railway · Internal Platfolio · ' + subject],
    },
    complete: () => {
      if (removal) data.grants.find((row) => row.id === 'alex')!.status = 'revoked';
      if (key === 'install')
        data.grants.unshift({
          id: 'first-admin',
          address: 'jordan@example.test',
          role: 'admin',
          status: 'pending',
          delivery: 'sent',
        });
    },
  });
  if (key === 'install') change.plan.firstAdministratorRequested = true;
  change.environment = selected.env;
  if (memory)
    change.plan.serviceMemoryChange = { service: 'keycloak', previousMemoryMiB: 1024, memoryMiB: 1536 };
  if (action === 'redeploy') change.plan.expected = selected.env.applied!;
  w.change = change;
  if (state === 'review' || state.endsWith('-review')) return;
  // Observe only deployments that already have a matching approval.
  if (state==='rotation-retry' || state==='progress' || state==='resize-verified') {
    const {id,digest,expiresAt}=change.plan;
    change.approval={id:'approval-'+id,digest,planId:id,expiresAt};
  }
  recordDecision(
    change,
    change.decision!,
    state === 'progress' ? 'applying' : state === 'rotation-retry' ? 'failed' : 'succeeded',
    state === 'rotation-retry' ? 'Research Library could not verify the replacement TreeDX credential.' : '',
  );
}
