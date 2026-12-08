import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { expect, type Page, type TestInfo } from '@playwright/test';
import type { PostgresStore } from '../../../../packages/contracts/src/postgres-store.ts';
import { sameServiceEnvironment, type ServiceEnvironment } from '../../../../packages/contracts/src/service-drafts.ts';
import { captureLayout } from './capture-layout.ts';

export async function verifyServiceRetirement(page: Page, info: TestInfo, store: PostgresStore, scope: ServiceEnvironment, deploymentId: string) {
  const deps = page.url();
  await page.getByRole('link', { name: 'Draft a service', exact: true }).click();
  await page.getByLabel('Service name (required)', { exact: true }).fill('Workspace Identity');
  await page.getByLabel('Capability (required)', { exact: true }).fill('oidc');
  await page.getByLabel('Contract version (required)', { exact: true }).fill('1.0');
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await page.getByRole('button', { name: 'Review publication', exact: true }).click();
  await page.getByRole('button', { name: 'Publish service contract', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Service contract published', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Open provided service', exact: true }).click();
  const published = (await store.serviceDrafts.discover(scope.installationId))
    .find((draft) => sameServiceEnvironment(draft, scope) && draft.input.name === 'Workspace Identity');
  assert.ok(published);
  const id = randomUUID();
  assert.ok(await store.serviceRequests.reserve({ id, requestId: id, key: id, direction: 'incoming', scope,
    consumer: { ...scope, appId: randomUUID(), environment: 'staging' }, serviceId: published.id, contractVersion: '1.0',
    peerId: scope.installationId, appName: 'Starter Web', teamName: 'Workspace', startedAt: new Date().toISOString(), placement: 'placed' }));
  const incoming = await store.serviceRequests.list({ ...scope, direction: 'incoming', serviceId: published.id });
  assert.equal(incoming.find((record) => record.id === id)?.placement, 'placed');
  await page.getByRole('button', { name: 'Review retirement', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Review service retirement', exact: true })).toBeVisible();
  await expect(page.getByText('Starter Web · staging', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retire Workspace Identity', exact: true })).toHaveCount(0);
  await captureLayout(page, info, 'service-retirement-blocked');
  assert.ok(await store.serviceRequests.update({ installationId: scope.installationId, id }, undefined, (row) => ({ ...row, placement: 'revoked' })));
  await page.getByRole('link', { name: 'Back to provided service', exact: true }).click();
  await page.getByRole('button', { name: 'Review retirement', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Retire Workspace Identity', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Retire Workspace Identity', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Service retirement verified', exact: true })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Starter Web · staging' })).toContainText('Revoked');
  await captureLayout(page, info, 'service-retirement-verified');
  await page.getByRole('link', { name: 'View retired service', exact: true }).click();
  await expect(page).toHaveURL(deps);
  await expect(page.getByText('Service contract retired', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review retirement', exact: true })).toHaveCount(0);
  assert.equal((await store.latestAppDeployment(scope))?.id, deploymentId);
}
