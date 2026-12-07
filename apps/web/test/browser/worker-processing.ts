import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { expect, type Page, type TestInfo } from '@playwright/test';
import type { components } from '@platfolio/api-contract/product-types';
import type { InfraPlan } from '../../../../packages/contracts/src/infra.ts';
import { PostgresStore } from '../../../../packages/contracts/src/postgres-store.ts';
import { captureLayout } from './capture-layout.ts';

export async function verifyWorkerProcessingCheck(page: Page, info: TestInfo) {
  const from = page.url();
  const fixture = JSON.parse(process.env.PLAYWRIGHT_SAVED_DISK_FIXTURE!) as { database: string; installationId: string; teamId: string };
  const store = new PostgresStore({ connectionString: fixture.database });
  const team = await store.getTeam(fixture.teamId);
  assert.ok(team.ok);
  try {
    const actorId = (await store.listTeamMembers(fixture.teamId)).find(({ role }) => role === 'owner')?.personId;
    assert.ok(actorId);
    const id = randomUUID();
    const scope = { teamId: fixture.teamId, appId: randomUUID(), environment: 'production' };
    const slug = 'starter-worker';
    const service = 'queue';
    const createdAt = new Date(Date.now() - 300_000).toISOString();
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    const text = 'services:\n  queue:\n    build: .\n';
    const digest = 'sha256:' + createHash('sha256').update(text).digest('hex');
    const imageDigest = 'sha256:' + 'd'.repeat(64);
    const pin: components['schemas']['Pin'] = { kind: 'source', digest, composeDigest: digest,
      sourceCommit: 'b'.repeat(40), images: [{ service, digest: imageDigest }] };
    const providerPlan: InfraPlan = { instanceId: scope.appId, teamId: scope.teamId, provider: 'railway', contract: 'test',
      planHash: '1'.repeat(64), manifestRef: { template: 'starter-worker', version: '0.1.1' },
      environments: [{ name: scope.environment, databases: [], buckets: [], domains: [],
        services: [{ name: service, image: 'registry.example.test/platfolio-fixtures/starter-worker', digest: imageDigest,
          replicas: 1, limits: { cpu: 1, memoryMB: 512 }, env: [], secrets: [] }] }] };
    const mappingRevision = randomUUID();
    assert.ok(await store.reserveAppDraft({ id: scope.appId, teamId: scope.teamId, authorId: actorId, slug, displayName: 'Starter Worker',
      kind: 'starter_template', operationId: randomUUID(), requestDigest: digest, inputDigest: digest, createdAt,
      compose: { filename: 'compose.yaml', text, digest } }));
    const saved = await store.createAppEnvironment({ actorId, key: randomUUID(), requestHash: digest,
      draft: { teamId: scope.teamId, appId: scope.appId, name: scope.environment, revision: mappingRevision,
        mappings: { definitionDigest: digest, connectionId: 'railway', services: [] } } });
    assert.equal(saved.status, 'saved');
    const plan = { id, scope: { ...scope, installationId: fixture.installationId }, action: 'deploy', digest, expiresAt, approval: 'human', blockers: [], changes: [], proposed: pin };
    assert.ok(await store.reserveWorkspaceReview({ id, teamId: scope.teamId, actorId, requestKey: randomUUID(),
      intentDigest: digest, digest, expiresAt, document: { kind: 'deployment', mappingRevision, providerPlan, plan } }));
    const approvalId = randomUUID();
    assert.ok(await store.approveWorkspaceReview(id, actorId, digest, approvalId, new Date().toISOString()));
    assert.ok(await store.withAppDeploymentExecution(scope.appId, async () => {
      const pending = await store.reserveAppDeployment({ ...scope, id, actorId, approvalId, mappingRevision, createdAt, action: 'deploy' });
      assert.ok(pending);
      return store.writeAppDeployment({ ...pending, revision: 1, attempts: 1, state: 'succeeded',
        projectId: 'fixture-starter-worker', observed: [{ service, deploymentId: 'fixture-worker-runtime', digest: imageDigest }] });
    }));

    const environment = new URL('/dashboard/teams/' + team.value.name + '/apps/' + slug + '/environments/' + scope.environment, from).href;
    await page.goto(environment);
    const checks = page.getByRole('region', { name: 'Service health' });
    await expect(checks.getByText('Waiting for a report from the applied worker.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Check health', exact: true })).toHaveCount(0);
    const check = page.getByRole('button', { name: 'Check processing', exact: true });
    await check.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Worker processing unconfirmed' })).toBeVisible();
    await page.getByRole('link', { name: 'Back to environment', exact: true }).click();
    await expect(page).toHaveURL(environment);
    const staleAt = new Date(Date.now() - 210_000).toISOString();
    assert.ok(await store.workerProcessingReports.record(id, service, { ready: false, completedJobs: 5, observedAt: staleAt }));
    await page.reload();
    await expect(checks.getByText('Report overdue', { exact: true })).toBeVisible();
    const observedAt = new Date().toISOString();
    assert.ok(await store.workerProcessingReports.record(id, service, { ready: true, completedJobs: 8, observedAt }));
    await page.reload();
    await expect(checks.getByText(/8 jobs completed/)).toBeVisible();
    await expect(checks.getByText('Ready', { exact: true })).toBeVisible();
    await captureLayout(page, info, 'private-worker-processing');
    await check.click();
    await expect(page.getByRole('heading', { name: 'Worker processing verified' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Worker processing check' }).locator('time')).toHaveAttribute('datetime', observedAt);
    await page.getByRole('link', { name: 'Back to environment', exact: true }).click();
    await expect(page).toHaveURL(environment);
    await expect(page.getByRole('region', { name: 'Applied revision' })).toContainText('b'.repeat(7));
  } finally {
    await store.close();
  }
  await page.goto(from);
}
