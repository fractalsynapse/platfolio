import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';
import { PostgresStore } from '../../../../packages/contracts/src/postgres-store.ts';
import { openDeploymentOptions } from './deployment-evidence.ts';

export async function verifySavedDisk(page: Page) {
  const { database, teamId, volumesFile } = JSON.parse(process.env.PLAYWRIGHT_SAVED_DISK_FIXTURE!);
  const store = new PostgresStore({ connectionString: database });
  try {
    const app = await store.findAppDraft(teamId, { slug: 'compose-from-github' });
    assert.ok(app);
    const scope = { teamId, appId: app.id, environment: 'production' };
    const read = async () => (await store.listAppEnvironments(teamId, app.id)).find(({ name }) => name === 'production');
    const [current, deployment] = await Promise.all([read(), store.latestAppDeployment(scope)]);
    assert.ok(current && deployment?.projectId);
    const volumes = JSON.parse(await readFile(volumesFile, 'utf8')) as Array<{
      id: string; projectId: string; name: string; mountPath: string;
    }>;
    const disk = volumes.find(({ projectId, name, mountPath }) => projectId === deployment.projectId &&
      name === 'web-production-volume' && mountPath === '/srv/assets');
    assert.ok(disk);
    const selected = { volume: 'assets', storage: 'existing' as const, resourceId: disk.id };
    await openDeploymentOptions(page);
    await page.getByRole('link', { name: 'Open configuration' }).click();
    const storage = page.getByLabel('Storage for assets');
    await expect(storage.getByRole('option', { name: 'Use web-production-volume · /srv/assets' })).toHaveAttribute('value', 'disk:' + disk.id);
    await storage.selectOption('disk:' + disk.id);
    const sharedIdentity = page.getByRole('checkbox', { name: 'Use Shared Identity', exact: true });
    await sharedIdentity.check();
    await page.getByRole('button', { name: 'Save hosting settings' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Hosting settings saved for production.' })).toBeVisible();
    await expect(storage).toHaveValue('existing');
    await expect(storage.locator('option:checked')).toHaveText('Keep web-production-volume');
    const viewport = page.viewportSize();
    const theme = await page.evaluate(() => localStorage.getItem('platfolio.theme'));
    await page.setViewportSize({ width: 360, height: 800 });
    await page.evaluate(() => localStorage.setItem('platfolio.theme', 'dark'));
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(storage).toHaveValue('existing');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByLabel('Public access').selectOption('private');
    await page.getByRole('button', { name: 'Save hosting settings' }).click();
    await expect(page.getByRole('alert')).toContainText('Choose one public HTTPS container for Shared Identity');
    await sharedIdentity.uncheck();
    await page.getByRole('button', { name: 'Save hosting settings' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Hosting settings saved for production.' })).toBeVisible();
    await expect(storage).toHaveValue('existing');
    const updated = (await read())?.mappings.services.find(({ service }) => service === 'web');
    assert.equal(updated?.exposure, 'private');
    assert.deepEqual(updated?.volumes, [selected]);
    if (viewport) await page.setViewportSize(viewport);
    await page.evaluate((previous) => {
      if (previous === null) localStorage.removeItem('platfolio.theme');
      else localStorage.setItem('platfolio.theme', previous);
    }, theme);
    await page.reload();
  } finally { await store.close(); }
}
