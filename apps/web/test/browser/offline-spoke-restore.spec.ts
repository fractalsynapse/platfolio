import { rename } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expect, test, type Page, type TestInfo } from '@playwright/test';

test.skip(process.env.PLAYWRIGHT_OFFLINE_RESTORE_FIXTURE !== '1', 'Requires owner-controlled backup and Compose recovery targets');
const execute = promisify(execFile);

async function capture(page: Page, info: TestInfo, name: string) {
  const viewport = page.viewportSize()!;
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  try {
    for (const width of [1440, 360]) {
      await page.setViewportSize({ width, height: 920 });
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        await page.screenshot({ path: info.outputPath(`${name}-${width}-${colorScheme}.png`), fullPage: true });
      }
    }
  } finally {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ colorScheme: 'light' });
  }
}

test('an independently verified owner reviews and restores the exact Compose target with the source offline', async ({ page, request }, info) => {
  test.setTimeout(120_000);
  const runner = process.env.PLAYWRIGHT_OFFLINE_RUNNER!;
  const project = process.env.PLAYWRIGHT_OFFLINE_TARGET_PROJECT!;
  const member = process.env.PLAYWRIGHT_OFFLINE_BACKUP_MEMBER!;
  await page.goto(runner + '/points');
  await expect(page.getByRole('heading', { name: 'Recover a private workspace' })).toBeVisible();
  await capture(page, info, 'offline-owner-entry');
  await page.getByLabel('Owner recovery code').fill('incorrect-local-recovery-code');
  await page.getByRole('button', { name: 'Verify as workspace owner' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Owner verification required' })).toBeVisible();
  await page.getByLabel('Owner recovery code').fill(process.env.PLAYWRIGHT_OFFLINE_RECOVERY_CODE!);
  await page.getByRole('button', { name: 'Verify as workspace owner' }).click();
  await expect(page.getByRole('heading', { name: 'Choose a workspace restore point' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Owner verified');
  await capture(page, info, 'offline-owner-verified');

  const revisit = () => page.getByRole('link', { name: 'Back to restore points' }).click();
  const review = async () => {
    await page.getByRole('link', { name: 'Review point', exact: true }).click();
    await page.getByRole('button', { name: 'Review workspace restore' }).click();
  };
  await rename(member, member + '.unavailable');
  try {
    await review();
    await expect(page.getByRole('status')).toContainText('This restore point cannot be used');
    await expect(page.getByRole('button', { name: 'Restore workspace storage' })).toHaveCount(0);
    await capture(page, info, 'offline-invalid-copy');
  } finally { await rename(member + '.unavailable', member); }

  await revisit();
  await review();
  await expect(page.getByRole('heading', { name: 'Exact runtime images' })).toBeVisible();
  await expect(page.getByText(project, { exact: true })).toBeVisible();
  await capture(page, info, 'offline-exact-target-review');
  const configure = process.env.PLAYWRIGHT_OFFLINE_TARGET_CONFIG!;
  await execute('docker', ['compose', '--env-file', '/dev/null', '-f', configure, '-p', project,
    'create', '--force-recreate', '--no-build', '--pull', 'never']);
  const approve = async () => {
    await page.getByLabel('Restore this copy to ' + project).check();
    await page.getByRole('button', { name: 'Restore workspace storage' }).click();
  };
  await approve();
  await expect(page.getByRole('status')).toContainText('The recovery copy or target changed after review.', { timeout: 45_000 });
  await revisit();
  await review();
  await approve();
  await expect(page.getByRole('heading', { name: 'Verify the recovered workspace' })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole('link', { name: 'Open recovered workspace' })).toHaveAttribute('href', process.env.PLAYWRIGHT_OFFLINE_RECOVERED_ORIGIN!);
  await capture(page, info, 'offline-recovery-verification');

  const replay = await request.post(runner + '/owner', {
    headers: { Origin: runner }, form: { code: process.env.PLAYWRIGHT_OFFLINE_RECOVERY_CODE! }, maxRedirects: 0,
  });
  expect(replay.status()).toBe(403);
});
