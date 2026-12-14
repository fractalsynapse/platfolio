import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reconcileInstallation, type InstallationDeploymentPlan } from '../src/installation-deployment.ts';

const image = 'ghcr.io/platfolio-fixtures/site:candidate@sha256:' + 'f'.repeat(64);
const plan = {
  environment: 'staging', projectId: 'bound-project', revision: 'a'.repeat(40), recipeDigest: 'b'.repeat(64),
  workloads: [{ name: 'site-staging', id: 'site-id', image }],
} satisfies InstallationDeploymentPlan;

test('reconciliation applies once and waits for the exact workload and its runtime evidence', async () => {
  let writes = 0;
  let reads = 0;
  let verifications = 0;
  const result = await reconcileInstallation.run(plan, {
    async apply() { writes++; },
    retry: { attempts: 3, async wait() {} },
    async read() {
      reads++;
      const id = reads === 1 ? 'other-site' : 'site-id';
      return { state: reads, projectId: 'bound-project', workloads: [{ name: 'site-staging', image, id, ready: true }] };
    },
    async verify(state, checked) {
      assert.deepEqual(checked, plan);
      verifications++;
      return state === 3 ? 'verified' : undefined;
    },
  });
  assert.equal(result, 'verified');
  assert.equal(writes, 1);
  assert.equal(verifications, 2);
});

test('reconciliation rejects a different project and validates the plan before any write', async () => {
  let writes = 0;
  const operation = {
    async apply() { writes++; },
    async read() { return { state: undefined, projectId: 'other-project', workloads: [] }; },
    async verify() { assert.fail('unverified placement'); },
  };
  await assert.rejects(reconcileInstallation.run({ ...plan, workloads: [...plan.workloads, ...plan.workloads] }, operation));
  assert.equal(writes, 0);
  await assert.rejects(reconcileInstallation.run(plan, operation), /different installation project/);
  assert.equal(writes, 1);
});
