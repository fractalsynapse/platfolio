import { expect, type Page, type TestInfo } from '@playwright/test';
import { captureLayout } from './capture-layout.ts';

export async function verifyRetainedLifecycle(page: Page, info: TestInfo, lifecycle: string) {
  const pin = await page.getByText(/^Applied sha256:[a-f0-9]{64}$/).textContent();
  expect(pin).toMatch(/^Applied sha256:[a-f0-9]{64}$/);
  const wait = (heading: string) => expect.poll(async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    return page.getByRole('heading', { level: 1 }).textContent();
  }, { timeout: 45_000 }).toBe(heading);
  await page.goto(lifecycle);
  await page.getByRole('button', { name: 'Review stop with data retained' }).click();
  await expect(page.getByRole('heading', { name: 'Review stop with data retained' })).toBeVisible();
  await expect(page.getByText('/var/lib/postgresql/data', { exact: false })).toBeVisible();
  await captureLayout(page, info, 'stop-with-retained-storage');
  await page.getByRole('button', { name: 'Stop workloads and keep data' }).click();
  await wait('Stopped with storage retained');
  await page.getByRole('link', { name: 'Back to Lifecycle', exact: true }).last().click();
  await expect(page.getByText('Staging is stopped. Storage is retained.')).toBeVisible();
  await expect(page.getByText('app-db · /var/lib/postgresql/data')).toBeVisible();
  await captureLayout(page, info, 'workloads-stopped-storage-retained');

  await page.getByRole('button', { name: 'Review resume' }).click();
  await expect(page.getByRole('heading', { name: 'Review resume' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Deployment blockers' })).toHaveCount(0);
  await captureLayout(page, info, 'resume-review');
  await page.getByRole('button', { name: 'Resume saved deployment' }).click();
  await wait('Resume verified');
  await captureLayout(page, info, 'resume-verified-operation');
  await page.getByRole('link', { name: 'View deployment evidence' }).click();
  const evidence = page.url();
  await page.getByText('Show exact pins').click();
  await expect(page.getByText(pin!, { exact: true })).toBeVisible();
  await page.goto(lifecycle);
  await expect(page.getByText('Staging resumed on the saved release.')).toBeVisible();
  await captureLayout(page, info, 'resumed-retained-lifecycle');
  await page.goto(evidence);
  await page.getByText('Show exact pins').click();
}
