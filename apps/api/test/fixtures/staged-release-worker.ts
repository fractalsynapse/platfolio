import assert from 'node:assert/strict';
import { physicalServiceName, type CustomerHostingCommand, type StateSnapshot } from '@platfolio/contracts';
import type { coldDeploymentFixture } from './cold-deployment-acceptance.ts';
import { fixtureOciAcquisition } from './oci-acquisition.ts';
import { domainWorker } from './app-domain-acceptance.ts';
import { retainedLifecycleFixture } from './retained-lifecycle-worker.ts';
import { appRemovalWorker } from './app-removal-worker.ts';

const webIn = (row: StateSnapshot['services'][number], environment: string) =>
  row.environment === environment && row.name === physicalServiceName('web', environment);

export function stagedReleaseWorker(original: ReturnType<typeof fixtureOciAcquisition>, cold: ReturnType<typeof coldDeploymentFixture>,
  requireSecret = false) {
  const recipe = { staging: true, requireSecret, recovery: true };
  const candidate = fixtureOciAcquisition({ ...recipe, version: '0.1.1' });
  const incompatible = fixtureOciAcquisition({ ...recipe, version: '0.1.2', port: 8000 });
  const foreign = fixtureOciAcquisition({ ...recipe, version: '0.1.3', platformId: 'other-fixture-platform' });
  const upgrade = fixtureOciAcquisition({ ...recipe, version: '0.1.4', recovery: { schema: 'starter-v2', previousSchema: 'starter-v1' } });
  const upgradeImage = upgrade.acquisition.release.images[0]!;
  let upgradeWrites = 0;
  let upgradeReads = 0;
  let upgradeHasEvidence = false;
  let restoredAfterUpgrade = false;
  let installed: StateSnapshot | undefined;
  let stagingAccepted: StateSnapshot | undefined;
  let retained = false;
  let applies = 0;
  let switches = 0;
  let promotions = 0;
  let promotionBlocked: string | undefined;
  let visibleProduction = false;
  let rollbacks = 0;
  let rollbackBlocked: string | undefined;
  let visibleRollback = false;
  let configurationWrites = 0;
  let visibleConfiguration = false;
  const restored = new Set<string>();
  const swapped = new Set<string>();
  const volume = { scope: 'app-db', serviceId: 'fixture-postgres', volumeId: 'original-storage',
    volumeInstanceId: 'original-attachment', mountPath: '/var/lib/postgresql/data' };
  const data = { schema: 'starter-v1', recordDigest: 'ab'.repeat(32) };
  const image = original.acquisition.release.images[0]!;
  const candidateImage = candidate.acquisition.release.images[0]!;
  const domains = domainWorker();
  const lifecycle = retainedLifecycleFixture();
  const removal = appRemovalWorker();
  return {
    candidate, incompatible, foreign, upgrade,
    upgradeWrites: () => upgradeWrites,
    upgradeReads: () => upgradeReads,
    verifyUpgrade() { upgradeHasEvidence = true; },
    deploymentAttempts: () => applies,
    configurationWrites: () => configurationWrites,
    revealConfiguration() { visibleConfiguration = true; },
    health: domains,
    lifecycle, removal,
    stagingAttempts: () => switches,
    promotionAttempts: () => promotions,
    rollbackAttempts: () => rollbacks,
    restoreWrites: (environment = 'staging') => Number(restored.has(environment)),
    confirmSwap(environment = 'staging') { swapped.add(environment); },
    blockRollback(reason?: string) { rollbackBlocked = reason; },
    revealRollback() { visibleRollback = true; },
    blockPromotion(reason?: string) { promotionBlocked = reason; },
    revealProduction() { visibleProduction = true; },
    setRetained(available = true) { retained = available; },
    reveal() { installed = stagingAccepted; },
    reply(command: CustomerHostingCommand, teamId: string) {
      if (command.action === 'hosting-app-domains') return domains.reply(command, teamId);
      if (command.action === 'hosting-observe' && visibleConfiguration && installed) {
        return Response.json({ ...installed, services: installed.services.map((row) => webIn(row, 'production')
          ? { ...row, deploymentId: 'fixture-configuration' } : row) });
      }
      if (command.action === 'hosting-observe') return cold.observe(installed);
      if (command.action === 'hosting-redeploy-reviewed' && command.body.configuration) {
        const { environment, service, configuration, checkOnly } = command.body;
        assert.equal(environment, 'production');
        assert.equal(service, 'web');
        assert.deepEqual(configuration, { projectId: 'fixture-project', name: 'UI_BRAND', value: 'Updated workspace' });
        if (checkOnly) return Response.json('ready');
        configurationWrites++;
        return Response.json({ configurationDeploymentId: 'fixture-configuration' });
      }
      if (command.action === 'hosting-redeploy-reviewed') return cold.dispatch(command.body);
      if (command.action === 'hosting-retained-lifecycle') {
        assert.ok(installed);
        return lifecycle.reply(command.body, installed, (next) => { installed = next; });
      }
      if (command.action === 'hosting-environment-removal') {
        assert.ok(installed);
        return removal.reply(command.body, installed, (next) => { installed = next; });
      }
      if (command.action === 'hosting-app-backups' && command.body.target.artifact) {
        const { mode, pin } = command.body;
        const scope = { projectId: 'fixture-project', environmentId: 'fixture-' + pin.environment + '-env' };
        const placement = pin.environment === 'staging' ? volume : { ...volume, volumeId: 'production-storage', volumeInstanceId: 'production-attachment' };
        if (mode === 'prepare') return Response.json({ ...scope, volumes: [{ ...placement, schedules: [] }], uncovered: [], data });
        assert.equal(mode, 'checkpoint');
        const id = pin.environment === 'staging' ? 'saved-backup' : command.body.checkpoint.id;
        return Response.json({ ...scope, volumes: [{ ...placement, backup: { id, createdAt: new Date().toISOString() } }], data });
      }
      if (command.action === 'hosting-recovery-apply') {
        const { target, plan, previous, reviewStep, checkpoint, sourceVolumeInstanceId, replacementVolumeId, fallback } = command.body;
        const environment = checkpoint.pin.environment;
        assert.equal(target.artifact?.receiptId, original.receipt.id);
        assert.equal(checkpoint.backup.id, environment === 'staging' ? 'saved-backup' : checkpoint.id);
        if (environment === 'production') {
          assert.ok(fallback);
          assert.equal(fallback.id, fallback.backup.id);
          assert.notEqual(fallback.id, checkpoint.id);
          assert.equal(previous.receiptId, candidate.receipt.id);
          assert.equal(fallback.artifact.receiptId, candidate.receipt.id);
          assert.deepEqual(fallback.artifact.images, [candidateImage]);
        } else assert.equal(fallback, undefined);
        assert.deepEqual(checkpoint.data, data);
        assert.deepEqual(plan.environments.map(({ name }) => name), [environment]);
        const repeat = environment === 'staging' && upgradeWrites > 0;
        if (repeat) assert.deepEqual(previous.recovery, { checkpointId: checkpoint.id, volumeInstanceId: 'replacement-attachment' });
        const source = repeat ? 'replacement-attachment' : checkpoint.target.volumeInstanceId;
        if (reviewStep === 'prepare') return Response.json({ volumeInstanceId: source });
        assert.equal(sourceVolumeInstanceId, source);
        if (!swapped.has(environment)) return Response.json({ code: 'recovery-approval-required' }, { status: 409 });
        const nextVolume = repeat ? 'second-replacement-attachment' : 'replacement-attachment';
        if (reviewStep === 'inspect') return Response.json({ volumeInstanceId: nextVolume });
        assert.equal(replacementVolumeId, nextVolume);
        if (repeat) {
          if (restoredAfterUpgrade) return Response.json({ volumeInstanceId: replacementVolumeId, snapshot: installed });
          restoredAfterUpgrade = true;
        } else if (restored.has(environment)) {
          return Response.json({ volumeInstanceId: replacementVolumeId, snapshot: installed });
        }
        restored.add(environment);
        installed = { ...installed!, services: installed!.services.map((row) => webIn(row, environment)
          ? { ...row, image, deployedDigest: image.split('@')[1]!, deploymentId: restoredAfterUpgrade ? 'fixture-post-upgrade-restore' : 'fixture-data-restored-' + environment } : row) };
        return new Response(null, { status: 503 });
      }
      if (command.action === 'hosting-apply') {
        const { target, plan } = command.body;
        applies++;
        assert.equal(target.workspaceId, 'fixture-hosting-target');
        assert.equal(target.artifact?.receiptId, original.receipt.id);
        assert.equal(plan.instanceId, target.id);
        assert.equal(plan.teamId, teamId);
        const { name: environment, services: [service], databases } = plan.environments[0]!;
        assert.equal(service!.image + '@' + service!.digest, image);
        const observed = { name: physicalServiceName('web', environment), environment,
          externalId: 'fixture-web-' + environment, status: 'live' as const, numReplicas: 1, image,
          deploymentId: environment === 'production' ? 'fixture-deployment' : 'fixture-staging' };
        installed = { instanceId: target.id, projectExternalId: 'fixture-project', capturedAt: new Date().toISOString(), ceilings: [],
          placement: { workspaceId: target.workspaceId!, workspaceName: 'Fixture Workspace', projectName: 'Observed Starter Project' },
          domains: [...(installed?.domains.filter((domain) => domain.targetService !== observed.name) ?? []),
            { host: `starter-web-${environment}.up.railway.app`, dnsStatus: 'verified', certificateStatus: 'issued',
              targetService: observed.name, environment }],
          services: [...(installed?.services.filter((row) => row.environment !== environment) ?? []),
            { ...observed, deployedDigest: applies === 1 ? 'sha256:' + 'dead'.repeat(16) : service!.digest },
            ...databases.map(({ name }) => ({ name: physicalServiceName(name, environment), environment, externalId: 'fixture-db-' + environment,
              status: 'live' as const, numReplicas: 1, image: 'postgres:17' }))] };
        return Response.json({ instanceId: target.id, planHash: plan.planHash, verified: true, failures: [], domains: [], noop: false, services: [observed] });
      }
      if (command.action === 'hosting-staging-release') {
        if (!retained) return Response.json({ code: 'recovery-image-unavailable' }, { status: 409 });
        const { target, plan, previous, recovery, readOnly } = command.body;
        assert.equal(target.workspaceId, 'fixture-hosting-target');
        if (target.artifact?.receiptId === upgrade.receipt.id) {
          assert.equal(plan.environments[0]?.name, 'staging');
          assert.equal(previous.receiptId, original.receipt.id);
          assert.equal(previous.services[0]?.deploymentId, 'fixture-data-restored-staging');
          assert.equal(previous.recovery?.checkpointId, recovery?.checkpoint.id);
          assert.equal(previous.recovery?.volumeInstanceId, 'replacement-attachment');
          assert.deepEqual(recovery?.checkpoint.data, data);
          assert.deepEqual(recovery?.probe, { service: 'web', path: '/recoveryz', schema: 'starter-v2', previousSchema: 'starter-v1' });
          if (readOnly) {
            upgradeReads++;
            if (upgradeHasEvidence) return Response.json(installed);
            return Response.json({ code: 'recovery-data-mismatch' }, { status: 409 });
          }
          assert.equal(upgradeWrites++, 0);
          installed = { ...installed!, services: installed!.services.map((row) => webIn(row, 'staging')
            ? { ...row, image: upgradeImage, deployedDigest: upgradeImage.split('@')[1]!, deploymentId: 'fixture-schema-upgrade' } : row) };
          return new Response(null, { status: 503 });
        }
        assert.equal(target.artifact?.receiptId, candidate.receipt.id);
        assert.equal(plan.instanceId, target.id);
        assert.equal(plan.teamId, teamId);
        assert.deepEqual(plan.environments.map(({ name }) => name), ['staging']);
        assert.equal(previous.projectId, installed?.projectExternalId);
        assert.equal(previous.receiptId, original.receipt.id);
        assert.deepEqual(previous.services, [{ name: 'web', digest: image.split('@')[1], deploymentId: 'fixture-staging' }]);
        const [reference, digest] = candidateImage.split('@');
        assert.equal(plan.environments[0]?.services[0]?.image, reference);
        assert.equal(plan.environments[0]?.services[0]?.digest, digest);
        switches++;
        stagingAccepted = { ...installed!, services: installed!.services.map((row) => webIn(row, 'staging')
          ? { ...row, image: candidateImage, deployedDigest: digest!, deploymentId: 'fixture-new-staging' } : row) };
        return new Response(null, { status: 503 });
      }
      if (command.action === 'hosting-promote-release') {
        const { target, plan, previous, staged, reviewedStagingPlan, readOnly } = command.body;
        assert.equal(target.workspaceId, 'fixture-hosting-target');
        assert.equal(target.artifact?.receiptId, candidate.receipt.id);
        assert.deepEqual(plan.environments.map(({ name }) => name), ['production']);
        assert.equal(plan.teamId, teamId);
        assert.equal(plan.instanceId, target.id);
        assert.equal(previous.receiptId, original.receipt.id);
        assert.equal(previous.services[0]?.deploymentId, restored.has('production') ? 'fixture-data-restored-production' : 'fixture-redeploy');
        assert.equal(previous.projectId, staged.projectId);
        assert.equal(previous.projectId, installed?.projectExternalId);
        assert.equal(staged.planHash, reviewedStagingPlan?.planHash);
        assert.deepEqual(reviewedStagingPlan?.environments.map(({ name }) => name), ['staging']);
        const [reference, digest] = candidateImage.split('@');
        assert.deepEqual(staged.services, [{ name: 'web', digest, deploymentId: 'fixture-new-staging' }]);
        assert.equal(plan.environments[0]?.services[0]?.image, reference);
        assert.equal(plan.environments[0]?.services[0]?.digest, digest);
        if (promotionBlocked) return Response.json({ code: promotionBlocked }, { status: 409 });
        if (readOnly === 'check') return cold.observe(installed);
        if (readOnly === 'verify') {
          if (!visibleProduction) return Response.json({ code: 'production-unhealthy' }, { status: 409 });
          return Response.json(installed);
        }
        promotions++;
        visibleProduction = false;
        installed = { ...installed!, placement: { ...installed!.placement!, workspaceName: 'Renamed Fixture Workspace' },
          services: installed!.services.map((row) => webIn(row, 'production')
          ? { ...row, image: candidateImage, deployedDigest: digest!, deploymentId: 'fixture-promoted-production-' + promotions } : row) };
        return new Response(null, { status: 503 });
      }
      if (command.action === 'hosting-rollback-images') {
        const { target, plan, previous, witness, readOnly } = command.body;
        const expected = { volumes: ['fixture-production-volume'], recordDigest: data.recordDigest };
        const [reference, digest] = image.split('@');
        assert.equal(target.artifact?.receiptId, original.receipt.id);
        assert.deepEqual(plan.environments.map(({ name }) => name), ['production']);
        assert.equal(previous.projectId, installed?.projectExternalId);
        assert.equal(previous.services[0]?.deploymentId, 'fixture-promoted-production-' + promotions);
        assert.equal(plan.environments[0]?.services[0]?.image, reference);
        if (rollbackBlocked) return Response.json({ code: rollbackBlocked }, { status: 409 });
        if (readOnly === 'check') return Response.json({ snapshot: installed, witness: expected });
        assert.deepEqual(witness, expected);
        if (readOnly === 'verify') {
          return visibleRollback ? Response.json({ snapshot: installed, witness: expected })
            : Response.json({ code: 'rollback-unhealthy' }, { status: 409 });
        }
        rollbacks++;
        installed = { ...installed!, services: installed!.services.map((row) => webIn(row, 'production')
          ? { ...row, image, deployedDigest: digest!, deploymentId: 'fixture-restored-production' } : row) };
        return new Response(null, { status: 503 });
      }
      if (command.action === 'marketplace-product-acquire') {
        const receipt = [candidate, incompatible, foreign, upgrade].find((release) => release.receipt.releaseId === command.body.releaseId);
        if (receipt) return Response.json(receipt);
      }
      if (command.action === 'registry-release-status') {
        const acquired = [candidate, upgrade].find(({ receipt }) => receipt.id === command.body.id);
        if (!acquired) return;
        assert.deepEqual(command.body, acquired.acquisition);
        const published = acquired.acquisition.release.images[0]!;
        return Response.json(retained ? { state: 'ready', registry: 'https://registry.fixture.test', verifiedAt: new Date().toISOString(),
          images: [{ published, retained: published.replace('ghcr.io', 'registry.fixture.test') }] } : { state: 'available' });
      }
    },
  };
}
