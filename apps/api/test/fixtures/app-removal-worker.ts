import assert from 'node:assert/strict';
import type { EnvironmentRemovalCommand, StateSnapshot } from '@platfolio/contracts';

export function appRemovalWorker() {
  let pending = false;
  let requests = 0;
  let confirm = false;
  return {
    requests: () => requests,
    confirm() { confirm = true; },
    reply(input: EnvironmentRemovalCommand, snapshot: StateSnapshot, save: (next: StateSnapshot) => void) {
      const { pin } = input;
      assert.equal(pin.environment, 'staging');
      assert.equal(pin.projectId, snapshot.projectExternalId);
      if (input.mode === 'review_remove') {
        const service = snapshot.services.find(({ environment }) => environment === 'staging');
        assert.ok(service?.deploymentId);
        assert.equal(pin.services[0]?.deploymentId, service.deploymentId);
        return Response.json({ placement: { projectId: pin.projectId, environmentId: 'fixture-staging-environment',
          workloads: [{ name: 'web', serviceId: 'fixture-staging-web', instanceId: service.externalId,
            deploymentId: service.deploymentId, sourceImage: service.image, image: service.image }],
          volumes: [{ id: 'fixture-staging-disk', volumeId: 'fixture-volume', serviceId: 'fixture-staging-web', mountPath: '/data' }],
        }, hostnames: ['fixture-staging.example.test'] });
      }
      assert.deepEqual(input.removal.hostnames, ['fixture-staging.example.test']);
      requests++;
      const { projectId, environmentId } = input.removal.placement;
      if (!pending) { pending = true; return new Response(null, { status: 503 }); }
      if (confirm) save({ ...snapshot, services: snapshot.services.filter(({ environment }) => environment !== 'staging') });
      return Response.json({ projectId, environmentId, volumesRemaining: [],
        workloadsRemaining: confirm ? [] : ['fixture-staging-web'], volumesPendingDeletion: confirm ? [] : ['fixture-volume'] });
    },
  };
}
