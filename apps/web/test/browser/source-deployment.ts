import { expect, type Page } from '@playwright/test';
import { githubFixtureCommit, githubFixtureNextCommit, githubFixtureRepo } from '../../../control-plane/test/fixtures-github-connection.ts';
import { verifyProductionPromotion } from './acquired-staging.ts';
import { verifyColdRedeployFromEvidence } from './cold-redeploy.ts';

export async function verifySourceDeploymentAndPromotion(page: Page, draft: string) {
  const production = await buildAndDeploy(page, draft, 'production');
  await page.getByText('Show exact pins').click();
  await verifyColdRedeployFromEvidence(page);
  const oldEvidence = page.url();
  const original = (await page.getByText(/^Applied sha256:[a-f0-9]{64}$/).textContent())!;
  const stage = await buildAndDeploy(page, draft, 'staging');
  expect(stage).not.toBe(production);
  await verifyProductionPromotion(page, original);
  await expect(page.getByRole('list', { name: 'Service checks' })).toContainText(stage);
  await verifyColdRedeployFromEvidence(page);
  await expect(page.getByRole('list', { name: 'Service checks' })).toContainText(stage);
  await page.goto(oldEvidence);
  await expect(page.getByRole('list', { name: 'Service checks' })).toContainText(production);
}

async function buildAndDeploy(page: Page, draft: string, environment: 'staging' | 'production') {
  const staging = environment === 'staging';
  await page.goto(draft);
  if (staging) await page.getByLabel('Environment name').fill(environment);
  await page.getByRole('button', { name: 'Configure environment' }).click();
  await expect(page.getByLabel('Source commit')).toHaveValue(githubFixtureCommit);
  if (staging) await page.getByLabel('Source commit').fill(githubFixtureNextCommit);
  await page.getByRole('button', { name: 'Request build' }).click();
  await expect(page).toHaveURL(/\/dashboard\/operations\//);
  const operation = page.url();
  const waitForHeading = (title: string, timeout = 15_000) => expect.poll(async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    return page.getByRole('heading', { level: 1 }).textContent();
  }, { timeout }).toBe(title);
  const githubRun = (number: number) => 'https://github.com/' + githubFixtureRepo + '/actions/runs/' + number;
  if (!staging) {
    await waitForHeading('Source build failed');
    await expect(page.getByRole('link', { name: 'Open GitHub run' })).toHaveAttribute('href', githubRun(1));
    await page.getByRole('button', { name: 'Retry build' }).click();
    await expect(page).toHaveURL(operation);
  }
  await waitForHeading('Waiting for verified images');
  const report = await page.request.post(process.env.PLAYWRIGHT_MARKETPLACE_HUB + '/fixture/build-report/' +
    new URL(operation).pathname.split('/').at(-1) + (staging ? '/staging' : ''));
  expect(report.status()).toBe(200);
  const { digest } = await report.json() as { digest: string };
  await waitForHeading('Build images verified');
  await page.getByRole('link', { name: 'View deployment evidence' }).click();
  await expect(page.getByRole('heading', { name: 'Build evidence' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open GitHub run' })).toHaveAttribute('href', githubRun(staging ? 3 : 2));
  await page.getByText('Show exact pins', { exact: true }).click();
  await expect(page.getByText(new RegExp(digest))).toBeVisible();
  await expect(page.getByRole('list', { name: 'Build checks' }).getByText(staging ? githubFixtureNextCommit : githubFixtureCommit, { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Open configuration' }).click();
  await page.getByLabel('Hosting connection').selectOption('railway');
  await page.getByLabel('Public access').selectOption('https');
  await page.getByLabel('Container port').selectOption('8080');
  await page.getByRole('button', { name: 'Save and review deployment' }).click();
  await expect(page.getByRole('heading', { name: 'Review ' + environment + ' deployment' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Deployment blockers' })).toHaveCount(0);
  await expect(page.getByText(digest, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Approve and deploy' }).click();
  await waitForHeading('Deployment verified', 45_000);
  await expect(page.getByRole('list', { name: 'Deployment verification' })).toContainText(digest);
  await page.getByRole('link', { name: 'View deployment evidence' }).click();
  return digest;
}
