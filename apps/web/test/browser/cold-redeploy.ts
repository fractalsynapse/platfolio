import { expect, type Page, type TestInfo } from '@playwright/test';
import { captureLayout } from './capture-layout.ts';
import { openDeploymentOptions } from './deployment-evidence.ts';

export async function verifyColdRedeployFromEvidence(page: Page, info?: TestInfo) {
  const previous = page.url();
  const { pathname, searchParams } = new URL(previous);
  const from = searchParams.get('from');
  const appliedPin = await page.getByText(/^Applied sha256:[a-f0-9]{64}$/).textContent();
  await openDeploymentOptions(page);
  await page.getByRole('button', { name: 'Review cold redeploy' }).click();
  await expect(page.getByRole('heading', { name: 'Review cold redeploy' })).toBeVisible();
  const review = new URL(page.url());
  expect(review.searchParams.get('from')).toBe(from);
  await expect(page.getByRole('link', { name: 'Back to deployment' })).toHaveAttribute('href', from ? pathname + '?' + searchParams : pathname);
  await expect(page.getByRole('region', { name: 'Deployment blockers' })).toHaveCount(0);
  await expect(page.getByText(appliedPin!.replace(/^Applied /, ''), { exact: true })).toBeVisible();
  const history = info ? await verifyPendingHistory(page, info, review, pathname) : undefined;
  await page.getByRole('button', { name: 'Redeploy the current pin' }).click();
  await expect(page).toHaveURL(/\/dashboard\/operations\//);
  await expect(page.getByRole('heading', { level: 1, name: 'Cold redeploy verified' })).toBeVisible({ timeout: 45_000 });
  expect(new URL(page.url()).searchParams.get('from')).toBe(from);
  await expect(page.getByRole('link', { name: 'View deployment review' })).toHaveAttribute('href', review.pathname + review.search);
  const evidence = page.getByRole('link', { name: 'View deployment evidence' });
  const destination = new URL((await evidence.getAttribute('href'))!, previous);
  await evidence.click();
  expect(destination.pathname).not.toBe(pathname);
  if (from) {
    await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Deployments' }).click();
    await expect(page).toHaveURL(new URL(from, previous).href);
    await expect(page.getByRole('combobox', { name: 'Environment', exact: true })).toHaveValue('production');
    await expect(page.getByRole('combobox', { name: 'App', exact: true })).toHaveValue(new URL(from, previous).searchParams.get('appId')!);
    await page.getByRole('link', { name: 'View evidence', exact: true }).and(page.locator(`a[href^="${destination.pathname}?"]`)).click();
    await expect(page).toHaveURL(destination.href);
  }
  if (history) {
    const verified = page.url();
    await page.goto(history.needsAttention);
    await expect(history.ownRow).toHaveCount(0);
    await page.goto(verified);
  }
  await page.getByText('Show exact pins').click();
  await expect(page.getByText(appliedPin!, { exact: true })).toBeVisible();
}

async function verifyPendingHistory(page: Page, info: TestInfo, review: URL, pathname: string) {
  const teamHistory = pathname.split('/apps/')[0] + '/deployments';
  const response = await page.goto(teamHistory);
  expect(response?.status(), 'team deployment history renders after creating a review').toBe(200);
  await page.getByRole('combobox', { name: 'Environment', exact: true }).selectOption('production');
  await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption('needs_attention');
  await expect(page).toHaveURL(/[?&]state=needs_attention/);
  const needsAttention = page.url();
  const ownRow = page.getByRole('row').filter({ has: page.locator(`a[href^="${review.pathname}?"]`) });
  await expect(ownRow).toContainText('Awaiting approval');
  await expect(ownRow).toContainText('Team owner approval required');
  await expect(page.getByRole('table', { name: 'Team deployments' })).not.toContainText('Verified');
  await captureLayout(page, info, 'team-deployments-needs-attention');
  await ownRow.getByRole('link', { name: 'Review plan' }).click();
  await expect(page.getByRole('heading', { name: 'Review cold redeploy' })).toBeVisible();
  await page.getByRole('link', { name: 'Return to deployments', exact: true }).click();
  await expect(page).toHaveURL(needsAttention);
  await page.goto(review.href);
  return { needsAttention, ownRow };
}
