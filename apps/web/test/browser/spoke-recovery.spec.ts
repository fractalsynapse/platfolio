import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { captureLayout } from './capture-layout.ts';

test.skip(process.env.PLAYWRIGHT_SPOKE_RECOVERY_FIXTURE !== '1', 'Requires the recovered Compose workspace');

test('the existing local owner signs in to the restored workspace at its rehearsal address', async ({ page }, info) => {
  const site = process.env.PLAYWRIGHT_BASE_URL!;
  const path = '/dashboard/teams/workspace/apps/starter-web-oci/environments/staging';
  await page.goto(site + path);
  await page.locator('#username').fill('owner@fixture.test');
  await page.locator('#password').fill('fixture-permanent-owner-password-9876543210');
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(site + path);
  await expect(page.getByRole('heading', { name: 'Starter Web OCI · Staging', exact: true })).toBeVisible();
  await captureLayout(page, info, 'recovered-workspace');
  const pin = await readFile(process.env.PLAYWRIGHT_RECOVERY_PIN_FILE!, 'utf8');
  expect(pin).toMatch(/^sha256:[a-f0-9]{64}$/);
  const evidence = page.getByRole('region', { name: 'Hosting and evidence' });
  await evidence.locator('summary').click();
  await expect(evidence.locator('code')).toHaveText(pin);
});
