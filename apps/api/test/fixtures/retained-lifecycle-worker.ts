import assert from 'node:assert/strict';
import type { RailwayRetainedPlacement, RetainedLifecycleCommand, StateSnapshot } from '@platfolio/contracts';

export function retainedLifecycleFixture() {
  let placement: RailwayRetainedPlacement | undefined;
  let stopped = false;
  let stopWrites = 0;
  let resumeWrites = 0;
  let imageAvailable = true;
  return {
    counts: () => ({ stopWrites, resumeWrites }),
    allowImage(ready: boolean) { imageAvailable = ready; },
    reply(input: RetainedLifecycleCommand, snapshot: StateSnapshot, save: (next: StateSnapshot) => void) {
      const { target, plan, pin } = input;
      assert.equal(target.id, snapshot.instanceId);
      assert.equal(pin.projectId, snapshot.projectExternalId);
      assert.equal(pin.environment, 'staging');
      assert.equal(plan.environments[0]?.name, pin.environment);
      const update = (state: StateSnapshot['services'][number]['status']) => {
        const next = { ...snapshot, capturedAt: new Date().toISOString(),
          services: snapshot.services.map((row) => row.environment === pin.environment
            ? { ...row, status: state, ...(state === 'live' ? { deploymentId: 'fixture-resumed-staging' } : {}) } : row),
        };
        save(next);
        return next;
      };
      if (input.mode === 'review_stop') {
        const service = snapshot.services.find((row) => row.environment === pin.environment);
        assert.equal(service?.status, 'live');
        assert.equal(service?.deploymentId, pin.services[0]?.deploymentId);
        assert.ok(service?.deploymentId);
        placement = { projectId: pin.projectId, environmentId: 'fixture-staging-environment',
          workloads: [{ name: 'web', serviceId: 'fixture-web-service', instanceId: service.externalId, sourceImage: service.image,
            image: service.image, deploymentId: service.deploymentId }],
          volumes: [{ id: 'fixture-volume-placement', serviceId: 'fixture-web-service', volumeId: 'fixture-volume', mountPath: '/data' }],
        };
        return Response.json(placement);
      }
      assert.deepEqual(input.saved, placement);
      if (input.mode === 'stop') {
        if (stopped) return Response.json(placement);
        stopped = true;
        stopWrites += 1;
        update('removed');
        return new Response(null, { status: 503 });
      }
      if (!imageAvailable) return Response.json({ code: 'recovery-image-unavailable' }, { status: 409 });
      if (input.mode === 'review_resume') {
        assert.equal(stopped, true);
        return Response.json(placement);
      }
      if (!stopped) return Response.json(snapshot);
      stopped = false;
      resumeWrites += 1;
      return Response.json(update('live'));
    },
  };
}
