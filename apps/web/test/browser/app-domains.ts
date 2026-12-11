import { expect, type Page, type TestInfo } from '@playwright/test';
import { captureLayout } from './capture-layout.ts';
import { openEnvironmentSection } from './section-link.ts';

export async function verifyAppDomains(page: Page, info: TestInfo) {
  const evidence = page.url();
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Production' }).click();
  await openEnvironmentSection(page, 'Domains');
  await expect(page.getByRole('heading', { name: 'Domains', exact: true })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Current Railway address' }).getByRole('link')).toHaveAttribute('href', /\.up\.railway\.app$/);
  const domainPage = page.url();
  await page.getByRole('link', { name: 'Add custom domain' }).click();
  await expect(page.getByLabel('Service', { exact: true })).toHaveValue('web');
  await page.getByLabel('Hostname').fill('starter-web.example.test');
  await page.getByRole('button', { name: 'Review domain' }).click();
  await expect(page.getByRole('heading', { name: 'Review domain change' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to domains' })).toHaveAttribute('href', new URL(domainPage).pathname);
  await page.getByRole('button', { name: 'Approve domain change' }).click();
  await expect(page).toHaveURL(domainPage);
  const records = page.getByRole('list', { name: 'Required DNS records' });
  const routing = records.getByRole('listitem', { name: 'Route traffic' });
  const ownership = records.getByRole('listitem', { name: 'Verify ownership' });
  await expect(routing).toContainText('verify-target.up.railway.app');
  await expect(routing.getByText('Verified', { exact: true })).toBeVisible();
  await expect(ownership).toContainText('_railway-verify.starter-web.example.test');
  await expect(ownership.getByText('Action needed', { exact: true })).toBeVisible();
  await expect(page.getByText(/The routing CNAME is verified\. Check the TXT ownership record/)).toBeVisible();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await records.getByRole('button', { name: 'Copy CNAME full name for starter-web' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('starter-web.example.test');
  await expect(page.getByText('Waiting for DNS')).toBeVisible();
  await expect(page.getByText('Waiting for HTTPS')).toBeVisible();
  await captureLayout(page, info, 'app-domain-dns-pending');
  const check = page.waitForResponse((response) => response.url() === domainPage &&
    response.request().resourceType() === 'fetch' && response.ok());
  await page.getByRole('button', { name: 'Check DNS now', exact: true }).click();
  await check;
  await expect(page.getByRole('status').filter({ hasText: 'Checking automatically every 10 seconds.' })).toBeVisible();
  await expect(page).toHaveURL(domainPage);
  await page.getByRole('button', { name: 'Review removal' }).click();
  await expect(page.getByRole('heading', { name: 'Review domain change' })).toBeVisible();
  await page.getByRole('button', { name: 'Approve domain change' }).click();
  await expect(page).toHaveURL(domainPage);
  await expect(page.getByRole('link', { name: 'Add custom domain' })).toBeVisible();
  await expect(records).toHaveCount(0);
  await page.goto(evidence);
}
