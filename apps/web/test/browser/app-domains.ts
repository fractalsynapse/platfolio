import { expect, type Page, type TestInfo } from '@playwright/test';
import { captureLayout } from './capture-layout.ts';

export async function verifyAppDomains(page: Page, info: TestInfo) {
  const evidence = page.url();
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Production' }).click();
  await page.getByRole('navigation', { name: 'Environment navigation' }).getByRole('link', { name: 'Domains' }).click();
  await expect(page.getByRole('heading', { name: 'Domains', exact: true })).toBeVisible();
  const domainPage = page.url();
  await page.getByRole('link', { name: 'Add custom domain' }).click();
  await expect(page.getByLabel('Service', { exact: true })).toHaveValue('web');
  await page.getByLabel('Hostname').fill('starter-web.example.test');
  await page.getByRole('button', { name: 'Review domain' }).click();
  await expect(page.getByRole('heading', { name: 'Review domain change' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to domains' })).toHaveAttribute('href', new URL(domainPage).pathname);
  await page.getByRole('button', { name: 'Approve domain change' }).click();
  await expect(page.getByRole('heading', { name: 'Domain check complete' })).toBeVisible();
  await page.getByRole('link', { name: 'View domains' }).click();
  await expect(page).toHaveURL(domainPage);
  const records = page.getByRole('list', { name: 'Required DNS records' });
  await expect(records).toContainText('verify-target.up.railway.app');
  await expect(records).toContainText('TXT · _railway-verify.starter-web');
  await expect(page.getByText('Waiting for DNS')).toBeVisible();
  await expect(page.getByText('Waiting for HTTPS')).toBeVisible();
  await captureLayout(page, info, 'app-domain-dns-pending');
  await page.getByRole('button', { name: 'Check again', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Domain check complete' })).toBeVisible();
  await page.getByRole('link', { name: 'View domains' }).click();
  await page.getByRole('button', { name: 'Review removal' }).click();
  await expect(page.getByRole('heading', { name: 'Review domain change' })).toBeVisible();
  await page.getByRole('button', { name: 'Approve domain change' }).click();
  await expect(page.getByRole('heading', { name: 'Domain check complete' })).toBeVisible();
  await page.getByRole('link', { name: 'View domains' }).click();
  await expect(page.getByRole('link', { name: 'Add custom domain' })).toBeVisible();
  await expect(records).toHaveCount(0);
  await page.goto(evidence);
}
