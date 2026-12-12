import { expect, type Page, type TestInfo } from '@playwright/test';
import { githubFixtureTag, githubFixtureNextTag, githubFixtureRepo, githubFixtureUpdateTag } from '../../../control-plane/test/fixtures-github-connection.ts';
import { verifyProductionPromotion } from './acquired-staging.ts';
import { verifyColdRedeployFromEvidence } from './cold-redeploy.ts';
import { verifySavedDisk } from './saved-disk.ts';
import { verifyAppCheckpoint } from './app-checkpoint.ts';
import { captureLayout } from './capture-layout.ts';
import { openSection } from './section-link.ts';
import { expectServiceImageDigest, openDeploymentOptions } from './deployment-evidence.ts';
import { verifyRetainedCopy } from './private-registry.ts';

export async function verifySourceDeploymentAndPromotion(page: Page, draft: string, info: TestInfo) {
  const production = await buildAndDeploy(page, draft, 'production', info);
  await verifyRetainedPublicationDelivery(page, info, production);
  await page.getByText('Show exact pins').click();
  await verifyColdRedeployFromEvidence(page);
  const oldEvidence = page.url();
  const original = (await page.getByText(/^Applied sha256:[a-f0-9]{64}$/).textContent())!;
  const initialStage = await buildAndDeploy(page, draft, 'staging', info);
  const firstStageEvidence = page.url();
  const stage = await buildAndDeploy(page, draft, 'update', info);
  expect(stage).not.toBe(initialStage);
  expect(stage).not.toBe(production);
  await verifyProductionPromotion(page, original);
  await expectServiceImageDigest(page, stage);
  await verifyColdRedeployFromEvidence(page);
  await expectServiceImageDigest(page, stage);
  await verifyAppCheckpoint(page, info);
  await page.goto(firstStageEvidence);
  await expectServiceImageDigest(page, initialStage);
  await page.goto(oldEvidence);
  await expectServiceImageDigest(page, production);
  await expect(page.getByRole('link', { name: 'View acquisition', exact: true })).toHaveCount(0);
  await verifySavedDisk(page);
}

async function verifyRetainedPublicationDelivery(page: Page, info: TestInfo, digest: string) {
  const deployment = page.url();
  await openDeploymentOptions(page);
  await page.getByRole('link', { name: 'Create release', exact: true }).click();
  await page.getByLabel('Summary').fill('A release from the verified Starter Web build.');
  await page.getByRole('button', { name: 'Save listing', exact: true }).click();
  const delivery = page.getByLabel('Image delivery');
  await delivery.selectOption('mixed');
  await delivery.selectOption('hub_registry');
  await page.getByRole('button', { name: 'Review exact release' }).click();
  await expect(page.getByRole('heading', { name: 'Review publication', exact: true })).toBeVisible();
  const bundle = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Release package', exact: true }) });
  await expect(bundle.getByText('Verified image · Platfolio registry')).toBeVisible();
  await expect(bundle.locator('pre')).toContainText(new RegExp('/approved/[a-f0-9]{64}/web@' + digest));
  await expect(page.getByText('Public after hub verification')).toBeVisible();
  await captureLayout(page, info, 'publisher-retained-release-review');
  const reference = await bundle.locator('.review-image code').textContent();
  const [repository, reviewedDigest] = new URL('http://' + reference).pathname.split('@');
  expect(reviewedDigest).toBe(digest);
  const reviewedRecipe = await bundle.locator('p').filter({ hasText: /^Recipe sha256:/ }).locator('code').textContent();
  expect(reviewedRecipe).toMatch(/^sha256:[a-f0-9]{64}$/);
  const manifest = (backend: string, repo: string) => new URL(`/v2${repo}/manifests/${digest}`, backend).href;
  const headers = { Accept: 'application/vnd.oci.image.manifest.v1+json' };
  const hubImage = manifest(process.env.PLAYWRIGHT_HUB_REGISTRY_BACKEND!, repository!);
  expect((await page.request.head(hubImage, { headers })).status()).toBe(404);
  const hubCatalog = await page.request.get(process.env.PLAYWRIGHT_MARKETPLACE_HUB + '/api/v2/platforms', {
    params: { q: 'Compose from GitHub' },
  });
  expect(hubCatalog.ok()).toBe(true);
  expect((await hubCatalog.json()).items).toEqual([]);
  const teamPath = new URL(deployment).pathname.split('/apps/')[0]!;
  const catalog = new URL(teamPath + '/marketplace', deployment);

  await page.getByRole('button', { name: 'Approve and publish' }).click();
  await expect(page).toHaveURL(/\/publishing\/listing-/, { timeout: 45_000 });
  await expect(page.getByText('Published', { exact: true })).toBeVisible();
  const published = await page.request.head(hubImage, { headers });
  expect(published.status()).toBe(200);
  expect(published.headers()['docker-content-digest']).toBe(digest);

  await page.goto(catalog.href);
  await page.getByRole('link', { name: 'Compose from GitHub', exact: true }).click();
  await page.getByRole('link', { name: 'Select release ' + githubFixtureTag, exact: true }).click();
  await page.getByRole('button', { name: 'Acquire release', exact: true }).click();
  await expect(page).toHaveURL((url) => url.origin === catalog.origin && url.pathname.startsWith(teamPath + '/marketplace/acquisitions/'));
  await page.getByText('Show recipe digest', { exact: true }).click();
  await expect(page.getByText(reviewedRecipe!, { exact: true })).toBeVisible();
  await verifyRetainedCopy(page, 'Sync to spoke registry');
  await expect(page.getByText('Available offline', { exact: true })).toBeVisible();
  await page.getByText('Show retained image references', { exact: true }).click();
  const retained = (await page.getByRole('list', { name: 'Retained image references' }).locator('code').textContent())!;
  const [retainedRepository, retainedDigest] = new URL('http://' + retained).pathname.split('@');
  expect(retainedRepository).toMatch(/\/upstream\//);
  expect(retainedDigest).toBe(reviewedDigest);
  const local = await page.request.head(manifest(process.env.PLAYWRIGHT_RETAINED_REGISTRY_BACKEND!, retainedRepository!), { headers });
  expect(local.status()).toBe(200);
  expect(local.headers()['docker-content-digest']).toBe(digest);
  await page.goto(deployment);
}

async function buildAndDeploy(page: Page, draft: string, run: 'staging' | 'production' | 'update', info: TestInfo) {
  const staging = run !== 'production';
  const environment = staging ? 'staging' : 'production';
  if (run === 'update') {
    await openDeploymentOptions(page);
    await page.getByRole('link', { name: 'Open configuration' }).click();
  }
  else {
    await page.goto(draft);
    if (staging) await page.getByLabel('Environment name').fill(environment);
    await page.getByRole('button', { name: 'Configure environment' }).click();
  }
  const tag = { production: githubFixtureTag, staging: githubFixtureNextTag, update: githubFixtureUpdateTag }[run];
  await expect(page.getByLabel('Git tag')).toHaveValue(githubFixtureTag);
  if (staging) await page.getByLabel('Git tag').selectOption(tag);
  await page.getByRole('button', { name: 'Request build' }).click();
  await expect(page).toHaveURL(/\/dashboard\/operations\//);
  const operation = page.url();
  let filteredHistory: URL | undefined;
  let evidencePath: string | null = null;
  const expectHeading = (name: string, timeout = 15_000) =>
    expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible({ timeout });
  const githubRun = (number: number) => 'https://github.com/' + githubFixtureRepo + '/actions/runs/' + number;
  if (!staging) {
    await expectHeading('Source build failed');
    await expect(page.getByRole('link', { name: 'Open GitHub run' })).toHaveAttribute('href', githubRun(1));
    const evidenceLink = page.getByRole('link', { name: 'View deployment evidence' });
    evidencePath = await evidenceLink.getAttribute('href');
    expect(evidencePath).toBeTruthy();
    const wrongTeam = new URL(operation);
    wrongTeam.searchParams.set('from', '/dashboard/teams/another-team/deployments?environment=production');
    await page.goto(wrongTeam.href);
    await expect(evidenceLink).toHaveAttribute('href', evidencePath!);
    await expect(page.getByRole('link', { name: 'Return to deployments', exact: true })).toHaveCount(0);
    await openSection(page, 'Team', 'Deployments');
    await page.getByRole('combobox', { name: 'App', exact: true }).selectOption({ label: 'Compose from GitHub' });
    await expect(page).toHaveURL(/\/deployments\?appId=[^&]+/);
    await page.getByRole('combobox', { name: 'Environment', exact: true }).selectOption('production');
    await expect(page).toHaveURL(/[?&]environment=production/);
    filteredHistory = new URL(page.url());
    await page.getByRole('link', { name: 'Open blocker', exact: true }).and(page.locator(`a[href^="${evidencePath}?"]`)).click();
    await expectHeading('Build evidence');
    const blocker = page.getByRole('region', { name: 'First blocker' });
    await expect(blocker).toContainText('GitHub reported a failed run.');
    const retryPage = new URL(operation);
    retryPage.searchParams.set('from', filteredHistory.pathname + filteredHistory.search);
    await expect(blocker.getByRole('link', { name: 'Review operation' })).toHaveAttribute('href', retryPage.pathname + retryPage.search);
    await captureLayout(page, info, 'blocked-build-evidence');
    await blocker.getByRole('link', { name: 'Review operation' }).click();
    await expect(page).toHaveURL(retryPage.href);
    await page.getByRole('button', { name: 'Retry build' }).click();
    await expect(page).toHaveURL(retryPage.href);
  }
  await expect(page.getByRole('heading', { name: 'Waiting for verified images', exact: true })).toBeVisible({ timeout: 15_000 });
  const report = await page.request.post(process.env.PLAYWRIGHT_MARKETPLACE_HUB + '/fixture/build-report/' +
    new URL(operation).pathname.split('/').at(-1) + '/' + run);
  expect(report.status()).toBe(200);
  const { digest } = await report.json() as { digest: string };
  await expectHeading('Build images verified');
  if (filteredHistory) {
    await expect(page.getByRole('link', { name: 'View deployment evidence' })).toHaveAttribute('href',
      evidencePath + '?' + new URLSearchParams({ from: filteredHistory.pathname + filteredHistory.search }));
    await page.getByRole('link', { name: 'Return to deployments', exact: true }).click();
    await expect(page).toHaveURL(filteredHistory.href);
    await page.getByRole('link', { name: 'View evidence', exact: true }).and(page.locator(`a[href^="${evidencePath}?"]`)).click();
  } else {
    await page.getByRole('link', { name: 'View deployment evidence' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Build evidence' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open GitHub run' })).toHaveAttribute('href', githubRun({ production: 2, staging: 3, update: 4 }[run]));
  await page.getByText('Show exact pins', { exact: true }).click();
  await expect(page.getByText(new RegExp(digest))).toBeVisible();
  await expect(page.getByRole('list', { name: 'Build checks' }).getByText(tag, { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Open configuration' }).click();
  await page.getByLabel('Hosting connection').selectOption('railway');
  await page.getByLabel('Public access').selectOption('https');
  await page.getByLabel('Container port').selectOption('8080');
  await page.getByLabel('Storage for assets').selectOption('new');
  const sharedIdentity = page.getByRole('checkbox', { name: 'Use Shared Identity', exact: true });
  if (run === 'update') await expect(sharedIdentity).toBeChecked();
  else {
    await expect(sharedIdentity).not.toBeChecked();
    if (staging) await sharedIdentity.check();
  }
  const review = run === 'update' ? 'Save and review staging update' : 'Save and review deployment';
  await page.getByRole('button', { name: review }).click();
  await expect(page.getByRole('heading', { name: 'Review ' + environment + ' deployment' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Deployment blockers' })).toHaveCount(0);
  if (run === 'staging') await expect(page.getByText(/reserves Shared Identity/)).toBeVisible();
  await expect(page.getByText(digest, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Approve and deploy' }).click();
  await expectHeading('Deployment verified', 45_000);
  await expect(page.getByRole('list', { name: 'Deployment verification' })).toContainText(digest);
  await page.getByRole('link', { name: 'View deployment evidence' }).click();
  if (run === 'staging') {
    const evidence = page.url();
    await page.getByRole('link', { name: 'Open environment', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Compose from GitHub · Staging' })).toBeVisible();
    const revision = page.getByRole('region', { name: 'Applied revision' });
    await expect(revision).toContainText(tag);
    await expect(revision.getByRole('link', { name: 'Source repository' })).toHaveAttribute('href', `https://github.com/${githubFixtureRepo}/tree/refs/tags/${tag}`);
    await verifyEnvironmentNavigation(page, info);
    await captureLayout(page, info, 'environment-applied-source');
    await page.getByRole('link', { name: 'View deployment', exact: true }).click();
    await expect(page).toHaveURL(evidence);
  }
  return digest;
}

async function verifyEnvironmentNavigation(page: Page, info: TestInfo) {
  const staging = page.url();
  const picker = page.getByLabel('Environment: Staging', { exact: true });
  const production = page.getByRole('link', { name: 'Production', exact: true });
  await picker.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: 'Staging', exact: true })).toHaveAttribute('aria-current', 'page');
  await production.focus();
  await page.keyboard.press('Escape');
  await expect(picker).toBeFocused();
  await expect(production).toBeHidden();
  await page.keyboard.press('Enter');
  await production.click();
  await expect(page).toHaveURL(staging.replace(/\/staging$/, '/production'));
  await expect(page.getByRole('region', { name: 'Applied revision' })).toContainText(githubFixtureTag);
  await page.goBack();
  await expect(page).toHaveURL(staging);
  const nav = page.getByRole('navigation', { name: 'Environment navigation' });
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(nav.getByRole('link', { name: 'Domains', exact: true })).toBeVisible();
  await page.setViewportSize({ width: 360, height: 900 });
  const more = nav.getByLabel('More environment sections', { exact: true });
  await expect(nav.getByRole('link', { name: 'Deployments', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Domains', exact: true })).toBeHidden();
  await captureLayout(page, info, 'environment-navigation', { widths: [360], prepare: () => more.click() });
  await more.focus();
  await page.keyboard.press('Enter');
  await nav.getByRole('link', { name: 'Domains', exact: true }).click();
  await expect(page).toHaveURL(staging + '/domains');
  await expect(nav.getByRole('link', { name: 'Domains', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('link', { name: 'Domains', exact: true })).toBeVisible();
  await more.click();
  await expect(nav.getByRole('link', { name: 'Domains', exact: true })).toHaveCount(1);
  await nav.getByRole('link', { name: 'Configuration', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await nav.getByRole('link', { name: 'Overview', exact: true }).click();
  await expect(page).toHaveURL(staging);
  await page.setViewportSize(viewport);
}
